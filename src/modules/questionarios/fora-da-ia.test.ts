import { afterAll, describe, expect, inject, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { autorizacaoNoBanco, IA_TESTE, iaPronta, prontuarioCompleto } from '../../../test/ia';
import { ctxPaciente, novoPaciente, novoTenant } from '../../../test/pacientes';
import { envioDireto, MOTIVO, NOME_MARCADOR, REMEDIO, SINTOMAS, SNAPSHOT } from '../../../test/questionarios';
import { closeDb } from '@/db/client';
import { iaTarefas, tenants, type TenantRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { MSG_IA } from '@/modules/ia/constantes';
import type { DepsJobAssistente } from '@/modules/ia/modelos-job';
import { provedorFake } from '@/modules/ia/provedor-fake';
import { montarPedidoDoRascunho, validarMetas } from '@/modules/ia/rascunho-dados';
import { pedirRascunhoIa } from '@/modules/ia/rascunho-ia';
import { pedirResumo } from '@/modules/ia/resumo';
import { montarPedidoDoResumo } from '@/modules/ia/resumo-dados';
import { processarResumo } from '@/modules/ia/resumo-job';
import { preencherAnamneseDoQuestionario } from '@/modules/pacientes/anamnese';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { responderQuestionario } from './paciente';

/**
 * Plano 27, QP-D24 / RN-552 (ajuste de 24/11/2026, decisão da orquestradora, com a autonomia do dono): as respostas
 * brutas do questionário (`questionario_envios.respostas`, `modelo_snapshot`) nunca vão à IA; a anamnese copiada do
 * questionário (RN-531, revisada pela nutricionista, SIC) vai como qualquer anamnese — só com a autorização do paciente
 * (RN-107) vigente para o uso. Este arquivo fica fora de `src/modules/ia/**`: a guarda de fonte de
 * `campos-enviados.test.ts` proíbe que qualquer arquivo dali (testes incluídos) importe o módulo do questionário.
 */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});
const agora = new Date(Math.floor(Date.now() / 1000) * 1000);
const deps = { db: app.db, agora, ia: IA_TESTE, avisarTeto: async () => 0 };
const jobDeps = (provedor: ReturnType<typeof provedorFake>): DepsJobAssistente => ({
  db: app.db,
  modo: 'fake',
  provedor,
  geo: 'us',
  destino: 'teste',
  retencao: 'zero',
  tetoGlobalMicroUsd: IA_TESTE.tetoGlobalMicroUsd,
  appUrl: 'https://x',
  agora: () => agora,
  ultimaTentativa: false,
  alertas: { credencial: async () => 0, teto: async () => 0 },
  modeloAssistente: IA_TESTE.modeloAssistente,
  tetoRascunhoMicroUsd: IA_TESTE.tetoRascunhoMicroUsd,
});

/** O que o paciente escreveu no questionário (resposta bruta): nunca pode sair para a IA. */
const BRUTO = 'QPD24-RESPOSTA-BRUTA';
/** O texto revisado pela nutricionista na cópia para a anamnese (RN-531): sai como anamnese, só com a autorização. */
const COPIA = 'QPD24-ANAMNESE-COPIADA';
const RESPOSTAS = { [MOTIVO]: `${BRUTO} quero emagrecer`, [REMEDIO]: 'nao', [SINTOMAS]: ['Azia'] };
const REVISADO = { [MOTIVO]: `${COPIA} emagrecer com saúde, confirmado na consulta`, [REMEDIO]: 'nao', [SINTOMAS]: ['Azia', 'Cansaço'] };
const METAS = { metaKcal: '1800', proteinaPct: '20', carboidratoPct: '50', lipidioPct: '30', refeicoes: [{ nome: 'Almoço', horario: '12:00' }], restricoes: '', considerarAnamnese: true };
const SEM_NOTAS = { notasPrivadas: false, gerarDeNovo: false };

/** Consultório com a IA pronta, um paciente com prontuário (a anamnese de 01/06/2026) e um envio respondido pelo app. */
async function cenario(o: { autorizado: boolean; copiar: boolean }) {
  const T = await novoTenant(app.db);
  await iaPronta(app.db, T.tenantId);
  const p = await novoPaciente(app.db, T.ctx);
  if (o.autorizado) await autorizacaoNoBanco(app.db, T.tenantId, p.id);
  await prontuarioCompleto(app.db, T.ctx, p.id);
  const envioId = await envioDireto(app.db, T, p.id);
  expect(await responderQuestionario(ctxPaciente(T.tenantId, p.id), envioId, RESPOSTAS, { db: app.db })).toEqual({ ok: true });
  if (o.copiar) await preencherAnamneseDoQuestionario(T.ctx, T.tenant, p.id, envioId, REVISADO, { db: app.db, now: agora });
  const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  const worker: TenantContext = { tenantId: T.tenantId, role: 'worker' };
  return { T, p, tenant: tenant as TenantRow, worker };
}
type Cenario = Awaited<ReturnType<typeof cenario>>;

/** Tudo o que o resumo monta (dados, fontes, tabela) e tudo o que chega ao provedor (instruções e turnos), como texto. */
async function oQueOResumoMontaEEnvia(C: Cenario): Promise<{ montado: string; enviado: string; dadosEnviados: Record<string, unknown> }> {
  const pedido = await withTenant(C.worker, (tx) => montarPedidoDoResumo(tx, C.p, { notasPrivadas: true, agora, fuso: C.tenant.fuso }), app.db);
  const { tarefaId } = await pedirResumo(C.T.ctx, C.tenant, C.p.id, SEM_NOTAS, deps);
  const f = provedorFake();
  expect(await processarResumo({ tenantId: C.T.tenantId, tarefaId }, jobDeps(f))).toBe('pronta');
  expect(f.chamadas.gerar).toHaveLength(1);
  const [t] = await withTenant(C.T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, tarefaId)), app.db);
  const turno = f.chamadas.gerar[0].turnos[0] as unknown as { blocos: { texto: string }[] };
  return {
    montado: JSON.stringify(pedido),
    enviado: JSON.stringify([f.chamadas, t.parametros]),
    dadosEnviados: JSON.parse(turno.blocos[0].texto.split('\n').at(-1)!) as Record<string, unknown>,
  };
}

describe('Plano 27 (QP-D24, RN-552): as respostas brutas do questionário ficam fora da IA', () => {
  it('envio respondido, sem anamnese copiada: a resposta e o nome do modelo não aparecem no que o resumo monta nem no que sai ao provedor', async () => {
    const C = await cenario({ autorizado: true, copiar: false });
    const r = await oQueOResumoMontaEEnvia(C);
    for (const saida of [r.montado, r.enviado]) {
      expect(saida).not.toContain(BRUTO);
      expect(saida).not.toContain(NOME_MARCADOR);
      expect(saida).not.toContain(SNAPSHOT.perguntas[0].rotulo); // nem as perguntas do snapshot
    }
    // a anamnese que sai é a do prontuário (01/06/2026), não o questionário
    expect(r.dadosEnviados.anamnese).toMatchObject({ data: '2026-06-01' });
  });

  it('rascunho com "Considerar a anamnese": a resposta bruta também não entra', async () => {
    const C = await cenario({ autorizado: true, copiar: false });
    const v = validarMetas(METAS);
    if (!v.ok) throw new Error('metas');
    const r = await withTenant(C.worker, (tx) => montarPedidoDoRascunho(tx, C.p, v.metas, { agora, fuso: C.tenant.fuso }), app.db);
    expect(r.dados).toHaveProperty('anamnese');
    expect(JSON.stringify(r)).not.toContain(BRUTO);
    expect(JSON.stringify(r)).not.toContain(NOME_MARCADOR);
  });
});

describe('Plano 27 (QP-D24 ajustada, RN-107, RN-531): a anamnese copiada do questionário só vai à IA com a autorização', () => {
  it('sem a autorização vigente: o resumo e o rascunho são recusados como para qualquer anamnese; nenhuma tarefa nasce', async () => {
    const C = await cenario({ autorizado: false, copiar: true });
    await expect(pedirResumo(C.T.ctx, C.tenant, C.p.id, SEM_NOTAS, deps)).rejects.toMatchObject({ mensagem: MSG_IA.semAutorizacao });
    await expect(pedirRascunhoIa(C.T.ctx, C.tenant, C.p.id, METAS, deps)).rejects.toMatchObject({ mensagem: MSG_IA.semAutorizacao });
    expect(await withTenant(C.T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.patientId, C.p.id)), app.db)).toEqual([]);
  });

  it('autorização retirada entre o pedido e o portão: nada sai ao provedor (sem_autorizacao)', async () => {
    const C = await cenario({ autorizado: true, copiar: true });
    const { tarefaId } = await pedirResumo(C.T.ctx, C.tenant, C.p.id, SEM_NOTAS, deps);
    await autorizacaoNoBanco(app.db, C.T.tenantId, C.p.id, { evento: 'retirou' });
    const f = provedorFake();
    expect(await processarResumo({ tenantId: C.T.tenantId, tarefaId }, jobDeps(f))).toBe('falhou');
    expect(f.chamadas.gerar).toHaveLength(0);
    const [t] = await withTenant(C.T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, tarefaId)), app.db);
    expect(t).toMatchObject({ status: 'falhou', erro: 'sem_autorizacao', saiuEm: null });
  });

  it('com a autorização vigente: a cópia revisada entra como anamnese comum (a mais recente); a resposta bruta e o nome do modelo continuam fora', async () => {
    const C = await cenario({ autorizado: true, copiar: true });
    const r = await oQueOResumoMontaEEnvia(C);
    for (const saida of [r.montado, r.enviado]) {
      expect(saida).toContain(COPIA);
      expect(saida).not.toContain(BRUTO);
      expect(saida).not.toContain(NOME_MARCADOR); // o nome do snapshot (com " (questionário)") não sai: só perguntas e respostas
    }
    // mesma forma de qualquer anamnese: índice, data e perguntas/respostas mascaradas — sem marca de origem (o resumo não
    // mostra a origem de nenhuma anamnese; a nota SIC fica na leitura da anamnese e no prontuario.pdf)
    const ana = r.dadosEnviados.anamnese as { indice: string; data: string; respostas: { pergunta: string; resposta: string | null }[] };
    expect(Object.keys(ana).sort()).toEqual(['data', 'indice', 'respostas']);
    expect(ana.data).toBe(hojeNoFuso(C.tenant.fuso, agora)); // a cópia (hoje), não a anamnese de 01/06/2026
    expect(ana.respostas).toContainEqual({ pergunta: SNAPSHOT.perguntas[0].rotulo, resposta: REVISADO[MOTIVO] });

    const v = validarMetas(METAS);
    if (!v.ok) throw new Error('metas');
    const rascunho = await withTenant(C.worker, (tx) => montarPedidoDoRascunho(tx, C.p, v.metas, { agora, fuso: C.tenant.fuso }), app.db);
    expect(JSON.stringify(rascunho.dados)).toContain(COPIA);
    expect(JSON.stringify(rascunho.dados)).not.toContain(BRUTO);
  });
});
