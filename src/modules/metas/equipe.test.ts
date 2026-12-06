import { afterAll, describe, expect, inject, it } from 'vitest';
import { and, asc, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { metaNoBanco, registroNoBanco } from '../../../test/metas';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import type { Db } from '@/db/client';
import { auditLog, lembretesRotina, metasPaciente } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { PacienteBloqueadoError } from '@/modules/pacientes/base';
import { formatarData, hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { MSG_METAS } from './constantes';
import { atribuirMeta, detalheDaMeta, editarMeta, encerrarMeta, MetaError, MetaNaoEncontradaError, metasDoPaciente } from './equipe';
import { arquivarModeloMeta, salvarModeloMeta } from './modelos';

/**
 * Plano 27, Tarefa 7b (US-528, RN-546, RN-548, RN-549, QP-D55, QP-D57): as metas do paciente pela equipe — atribuir, editar,
 * encerrar, a seção do painel (7 dias e adesão de 30) e o detalhe —, com o banco de verdade.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const P = MSG_METAS.painel;
const FUSO = 'America/Sao_Paulo';
const TENANT = { fuso: FUSO };
const deps = { db: app.db };
const hoje = () => hojeNoFuso(FUSO);
/** Um banco que recusa qualquer uso: prova que a validação recusa antes de abrir a transação ("nada chega ao Postgres"). */
const semBanco = new Proxy({}, { get: () => { throw new Error('chegou ao banco'); } }) as Db;

const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof MetaError) return e.erros;
    throw e;
  }
  throw new Error('esperava MetaError');
};
const linha = async (id: string) => (await owner.db.select().from(metasPaciente).where(eq(metasPaciente.id, id)))[0];
const metasDe = (patientId: string) => owner.db.select().from(metasPaciente).where(eq(metasPaciente.patientId, patientId)).orderBy(asc(metasPaciente.createdAt));
const leituras = (patientId: string) =>
  owner.db
    .select({ entidadeId: auditLog.entidadeId, ator: auditLog.actorUserId })
    .from(auditLog)
    .where(and(eq(auditLog.patientId, patientId), eq(auditLog.entidade, 'metas'), eq(auditLog.acao, 'ler')));
const bloquear = (patientId: string) => owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${patientId}`);
const nova = (T: TenantDeTeste, patientId: string, x: Record<string, unknown> = {}) => atribuirMeta(T.ctx, patientId, { titulo: 'Beber água', categoria: 'agua', inicio: hoje(), ...x }, TENANT, deps);

describe('atribuirMeta (US-528, RN-546)', () => {
  it('a partir do modelo copia título, "Como fazer", categoria e lembrete sugerido; mudar ou arquivar o modelo depois não muda a meta', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const modeloId = await salvarModeloMeta(T.ctx, null, { titulo: 'Beber 2 L de água por dia', comoFazer: 'Leve uma garrafa.', categoria: 'agua', lembreteSugerido: 'agua' }, app.db);
    const { id } = await atribuirMeta(T.ctx, p.id, { modeloId, inicio: hoje() }, TENANT, deps);
    const esperado = { titulo: 'Beber 2 L de água por dia', comoFazer: 'Leve uma garrafa.', categoria: 'agua', lembreteSugerido: 'agua', modeloId, inicio: hoje(), fim: null, situacao: 'ativa', encerradaEm: null, criadoPor: T.nutriId };
    expect(await linha(id)).toMatchObject(esperado);
    await salvarModeloMeta(T.ctx, modeloId, { titulo: 'Beber 3 L de água por dia', categoria: 'agua', lembreteSugerido: '' }, app.db);
    await arquivarModeloMeta(T.ctx, modeloId, app.db);
    expect(await linha(id)).toMatchObject(esperado);
    // o modelo arquivado não serve mais para meta nova
    expect(await erros(atribuirMeta(T.ctx, p.id, { modeloId, inicio: hoje() }, TENANT, deps))).toEqual({ modeloId: MSG_METAS.modelos.naoEncontrado });
  });

  it('com o modelo, o que veio do formulário (ajustado ao paciente) vale; o lembrete continua o do modelo; sem modelo, não há lembrete', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const modeloId = await salvarModeloMeta(T.ctx, null, { titulo: 'Beber 2 L de água por dia', comoFazer: 'Leve uma garrafa.', categoria: 'agua', lembreteSugerido: 'agua' }, app.db);
    const { id } = await atribuirMeta(T.ctx, p.id, { modeloId, titulo: 'Beber 1,5 L de água por dia', comoFazer: '', categoria: 'agua', inicio: hoje(), fim: '' }, TENANT, deps);
    expect(await linha(id)).toMatchObject({ titulo: 'Beber 1,5 L de água por dia', comoFazer: null, lembreteSugerido: 'agua', modeloId });
    const sem = await nova(T, p.id, { modeloId: '', comoFazer: 'Um copo a cada hora.' });
    expect(await linha(sem.id)).toMatchObject({ titulo: 'Beber água', comoFazer: 'Um copo a cada hora.', lembreteSugerido: null, modeloId: null });
  });

  it('limite: a 9ª vigente → "Limite de 8 metas ativas…"; com 8 ativas das quais uma terminada (fim antes de hoje), a 9ª entra', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    for (let i = 0; i < 8; i++) await nova(T, p.id, { titulo: `Meta ${i + 1}` });
    expect(await erros(nova(T, p.id, { titulo: 'Meta 9' }))).toEqual({ geral: P.limite });
    // encerrada não conta
    const outro = await novoPaciente(app.db, T.ctx);
    for (let i = 0; i < 7; i++) await nova(T, outro.id, { titulo: `Meta ${i + 1}` });
    await metaNoBanco(owner.db, T, outro.id, { inicio: somarDias(hoje(), -10), fim: somarDias(hoje(), -1) }); // terminada (QP-D55)
    await metaNoBanco(owner.db, T, outro.id, { inicio: somarDias(hoje(), -10), situacao: 'encerrada' });
    expect((await metasDe(outro.id)).filter((m) => m.situacao === 'ativa')).toHaveLength(8);
    await nova(T, outro.id, { titulo: 'Meta 9' });
    expect(await erros(nova(T, outro.id, { titulo: 'Meta 10' }))).toEqual({ geral: P.limite });
    // várias "Adicionar" ao mesmo tempo: a contagem fica sob a trava do paciente, nunca passa de 8
    const terceiro = await novoPaciente(app.db, T.ctx);
    for (let i = 0; i < 6; i++) await nova(T, terceiro.id, { titulo: `Meta ${i + 1}` });
    const r = await Promise.allSettled([1, 2, 3, 4].map((i) => nova(T, terceiro.id, { titulo: `Junto ${i}` })));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(2);
    expect((await metasDe(terceiro.id)).filter((m) => m.situacao === 'ativa')).toHaveLength(8);
  });

  it('datas: início de hoje a +30 ("Escolha uma data de hoje até {data}"), fim depois do início até 1 ano — recusados antes do banco', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const ate = formatarData(somarDias(hoje(), 30));
    const recusa = (x: Record<string, unknown>) => erros(atribuirMeta(T.ctx, p.id, { titulo: 'Beber água', categoria: 'agua', ...x }, TENANT, { db: semBanco }));
    for (const inicio of [somarDias(hoje(), -1), somarDias(hoje(), 31), '', 'amanhã', '2026-02-30', undefined]) expect(await recusa({ inicio }), String(inicio)).toEqual({ inicio: P.erroInicio(ate) });
    for (const fim of [somarDias(hoje(), -1), somarDias(hoje(), 366), 'x']) expect(await recusa({ inicio: hoje(), fim }), fim).toEqual({ fim: P.erroFim });
    // texto e datas de uma vez (como a US-527)
    expect(await recusa({ titulo: 'ab', categoria: 'banho', inicio: '' })).toEqual({ titulo: MSG_METAS.modelos.erros.titulo, categoria: MSG_METAS.modelos.erros.categoria, inicio: P.erroInicio(ate) });
    expect(await recusa({ modeloId: 'abc', inicio: hoje() })).toEqual({ modeloId: MSG_METAS.modelos.naoEncontrado });
    // os extremos valem
    await nova(T, p.id, { inicio: somarDias(hoje(), 30), fim: somarDias(hoje(), 30 + 365) });
    await nova(T, p.id, { inicio: hoje(), fim: hoje() });
    expect(await metasDe(p.id)).toHaveLength(2);
  });

  it('paciente arquivado: atribuir recusado com o texto da §6.2 (e "Encerrar" continua); bloqueado ou anonimizado: tudo só leitura', async () => {
    const T = await novoTenant(app.db);
    const arquivado = await novoPaciente(app.db, T.ctx);
    const { id } = await nova(T, arquivado.id);
    await owner.db.execute(sql`update patients set status = 'arquivado' where id = ${arquivado.id}`);
    expect(await erros(nova(T, arquivado.id))).toEqual({ geral: P.arquivado });
    await encerrarMeta(T.ctx, arquivado.id, id, 'alcancada', deps);
    expect((await linha(id)).situacao).toBe('alcancada');

    const bloqueado = await novoPaciente(app.db, T.ctx);
    const m = await nova(T, bloqueado.id);
    await bloquear(bloqueado.id);
    await expect(nova(T, bloqueado.id)).rejects.toBeInstanceOf(PacienteBloqueadoError);
    await expect(editarMeta(T.ctx, bloqueado.id, m.id, { titulo: 'Beber mais água', categoria: 'agua', fim: '' }, TENANT, deps)).rejects.toBeInstanceOf(PacienteBloqueadoError);
    await expect(encerrarMeta(T.ctx, bloqueado.id, m.id, 'encerrada', deps)).rejects.toBeInstanceOf(PacienteBloqueadoError);
    expect((await linha(m.id)).situacao).toBe('ativa');
  });

  it('só a sessão nutri, antes de abrir a transação; meta de outro paciente → não encontrada', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const pac = ctxPaciente(T.tenantId, p.id);
    await expect(atribuirMeta(pac, p.id, {}, TENANT, { db: semBanco })).rejects.toThrow('metas: só a sessão nutri');
    await expect(metasDoPaciente(pac, p.id, TENANT, { db: semBanco })).rejects.toThrow('metas: só a sessão nutri');
    await expect(detalheDaMeta(pac, p.id, p.id, TENANT, { db: semBanco })).rejects.toThrow('metas: só a sessão nutri');
    await expect(editarMeta(pac, p.id, p.id, {}, TENANT, { db: semBanco })).rejects.toThrow('metas: só a sessão nutri');
    await expect(encerrarMeta(pac, p.id, p.id, 'alcancada', { db: semBanco })).rejects.toThrow('metas: só a sessão nutri');
    const { id } = await nova(T, p.id);
    const outro = await novoPaciente(app.db, T.ctx);
    await expect(encerrarMeta(T.ctx, outro.id, id, 'alcancada', deps)).rejects.toBeInstanceOf(MetaNaoEncontradaError);
    await expect(editarMeta(T.ctx, outro.id, id, { titulo: 'Outra', categoria: 'agua' }, TENANT, deps)).rejects.toBeInstanceOf(MetaNaoEncontradaError);
    expect(await detalheDaMeta(T.ctx, outro.id, id, TENANT, deps)).toBeNull();
    const U = await novoTenant(app.db);
    expect(await detalheDaMeta(U.ctx, p.id, id, TENANT, deps)).toBeNull();
  });
});

describe('editarMeta e encerrarMeta (US-528, RN-546)', () => {
  it('editar muda título, "Como fazer", categoria e fim; o início muda só sem registro (com registro: recusado antes do UPDATE)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await nova(T, p.id, { inicio: somarDias(hoje(), 2) });
    await editarMeta(T.ctx, p.id, id, { titulo: 'Beber 2 L de água', comoFazer: 'Garrafa na mesa.', categoria: 'habitos', inicio: hoje(), fim: somarDias(hoje(), 60) }, TENANT, deps);
    expect(await linha(id)).toMatchObject({ titulo: 'Beber 2 L de água', comoFazer: 'Garrafa na mesa.', categoria: 'habitos', inicio: hoje(), fim: somarDias(hoje(), 60), lembreteSugerido: null });
    await registroNoBanco(owner.db, T, p.id, id, hoje(), true);
    expect(await erros(editarMeta(T.ctx, p.id, id, { titulo: 'Beber 2 L de água', categoria: 'habitos', inicio: somarDias(hoje(), 1), fim: '' }, TENANT, deps))).toEqual({ inicio: P.inicioFixo });
    // o mesmo início (o campo só leitura manda o valor de sempre) passa
    await editarMeta(T.ctx, p.id, id, { titulo: 'Beber 2 L de água', categoria: 'habitos', inicio: hoje(), fim: '' }, TENANT, deps);
    expect(await linha(id)).toMatchObject({ inicio: hoje(), fim: null });
    expect(await erros(editarMeta(T.ctx, p.id, id, { titulo: 'x', categoria: 'agua', fim: somarDias(hoje(), 400) }, TENANT, deps))).toEqual({ titulo: MSG_METAS.modelos.erros.titulo, fim: P.erroFim });
  });

  it('estender o fim de uma terminada a reativa (e ela volta a contar no limite de 8)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const terminada = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje(), -20), fim: somarDias(hoje(), -1) });
    expect((await metasDoPaciente(T.ctx, p.id, TENANT, deps)).metas[0]).toMatchObject({ id: terminada, terminada: true });
    await editarMeta(T.ctx, p.id, terminada, { titulo: 'Beber 2 L de água por dia', categoria: 'agua', fim: somarDias(hoje(), 10) }, TENANT, deps);
    expect((await metasDoPaciente(T.ctx, p.id, TENANT, deps)).metas[0]).toMatchObject({ id: terminada, terminada: false, fim: somarDias(hoje(), 10) });
    // com 8 vigentes, a terminada não volta
    const outra = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje(), -20), fim: somarDias(hoje(), -1) });
    for (let i = 0; i < 7; i++) await nova(T, p.id, { titulo: `Meta ${i + 1}` });
    expect(await erros(editarMeta(T.ctx, p.id, outra, { titulo: 'Beber 2 L de água por dia', categoria: 'agua', fim: '' }, TENANT, deps))).toEqual({ geral: P.limite });
    // mudar só o texto da terminada, sem reativar, passa
    await editarMeta(T.ctx, p.id, outra, { titulo: 'Beber 2 L', categoria: 'agua', fim: somarDias(hoje(), -1) }, TENANT, deps);
    expect((await linha(outra)).titulo).toBe('Beber 2 L');
  });

  it('encerrar com "Alcançada" ou "Encerrada sem alcançar" (encerrada_em do banco); depois, nem encerrar nem editar ("Esta meta não está mais ativa.")', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const a = await nova(T, p.id);
    const b = await nova(T, p.id, { titulo: 'Dormir cedo', categoria: 'sono' });
    const antes = Date.now();
    await encerrarMeta(T.ctx, p.id, a.id, 'alcancada', deps);
    await encerrarMeta(T.ctx, p.id, b.id, 'encerrada', deps);
    expect(await linha(a.id)).toMatchObject({ situacao: 'alcancada' });
    expect(await linha(b.id)).toMatchObject({ situacao: 'encerrada' });
    expect((await linha(a.id)).encerradaEm!.getTime()).toBeGreaterThanOrEqual(antes - 5_000);
    expect(await erros(encerrarMeta(T.ctx, p.id, a.id, 'encerrada', deps))).toEqual({ geral: MSG_METAS.portal.naoAtiva });
    expect(await erros(editarMeta(T.ctx, p.id, b.id, { titulo: 'Dormir', categoria: 'sono' }, TENANT, deps))).toEqual({ geral: MSG_METAS.portal.naoAtiva });
    expect(await erros(encerrarMeta(T.ctx, p.id, a.id, 'reaberta', { db: semBanco }))).toEqual({ geral: P.escolhaOpcao });
  });
});

describe('metasDoPaciente e detalheDaMeta (RN-548, RN-549, QP-D57)', () => {
  it('7 dias com "Antes do início" antes do início; adesão de 30 dias; "Nenhum registro nos últimos 30 dias."', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const recente = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje(), -2) });
    const antiga = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje(), -40), titulo: 'Dormir cedo', categoria: 'sono' });
    for (const [d, c] of [[0, true], [-1, false], [-3, true], [-6, true], [-29, true], [-30, true], [-35, false]] as const) await registroNoBanco(owner.db, T, p.id, antiga, somarDias(hoje(), d), c);
    const v = await metasDoPaciente(T.ctx, p.id, TENANT, deps);
    expect(v.metas.map((m) => m.id)).toEqual([recente, antiga]);
    const [r, a] = v.metas;
    expect(r.dias.map((d) => d.estado)).toEqual(['antes_do_inicio', 'antes_do_inicio', 'antes_do_inicio', 'antes_do_inicio', 'sem_registro', 'sem_registro', 'sem_registro']);
    expect(r.dias.at(-1)!.dia).toBe(hoje());
    expect(r.adesao).toEqual({ cumpriu: 0, registrados: 0 });
    expect(a.dias.map((d) => d.estado)).toEqual(['cumpriu', 'sem_registro', 'sem_registro', 'cumpriu', 'sem_registro', 'nao_cumpriu', 'cumpriu']);
    // os 30 últimos dias: de hoje − 29 a hoje (o de −30 e o de −35 ficam de fora)
    expect(a.adesao).toEqual({ cumpriu: 4, registrados: 5 });
    expect(P.adesao(a.adesao.cumpriu, a.adesao.registrados)).toBe('Últimos 30 dias: cumpriu em 4 de 5 dias registrados');
    expect(P.semRegistro30).toBe('Nenhum registro nos últimos 30 dias.');
    expect(v.vigentes).toBe(2);
    // o detalhe: os 30 dias, do mais antigo a hoje
    const d = (await detalheDaMeta(T.ctx, p.id, antiga, TENANT, deps))!;
    expect(d.dias).toHaveLength(30);
    expect(d.dias[0].dia).toBe(somarDias(hoje(), -29));
    expect(d.dias.filter((x) => x.estado !== 'sem_registro')).toHaveLength(5);
  });

  it('"Criar lembrete de água" só com o modelo sugerindo e sem lembrete de água ligado; o aviso de paciente sem app', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await metaNoBanco(owner.db, T, p.id, { inicio: hoje(), lembreteSugerido: 'agua' });
    await metaNoBanco(owner.db, T, p.id, { inicio: hoje(), titulo: 'Dormir cedo', categoria: 'sono' });
    let v = await metasDoPaciente(T.ctx, p.id, TENANT, deps);
    expect(v.semApp).toBe(true);
    expect(v.metas.map((m) => m.criarLembrete).sort()).toEqual(['agua', null]);
    const [l] = await withTenant(
      T.ctx,
      (tx) => tx.insert(lembretesRotina).values({ tenantId: T.tenantId, patientId: p.id, criadoPor: T.nutriId, tipo: 'agua', ligado: false, config: { inicio: '08:00', fim: '21:00', intervaloMin: 60, dias: [0, 1, 2, 3, 4, 5, 6] } }).returning({ id: lembretesRotina.id }),
      app.db,
    );
    // desligado pela equipe: o atalho continua
    v = await metasDoPaciente(T.ctx, p.id, TENANT, deps);
    expect(v.metas.map((m) => m.criarLembrete).sort()).toEqual(['agua', null]);
    await withTenant(T.ctx, (tx) => tx.update(lembretesRotina).set({ ligado: true }).where(eq(lembretesRotina.id, l.id)), app.db);
    v = await metasDoPaciente(T.ctx, p.id, TENANT, deps);
    expect(v.metas.map((m) => m.criarLembrete)).toEqual([null, null]);
    expect(P.criarLembrete('agua')).toBe('Criar lembrete de água');
    // com conta no app, sem o aviso
    const { paciente: comApp } = await pacienteComConta(app.db, T);
    expect((await metasDoPaciente(T.ctx, comApp.id, TENANT, deps)).semApp).toBe(false);
  });

  it('metasDoPaciente grava UM auditRead (entidade metas) com metas, mesmo sem registro, e nenhum sem metas; o detalhe grava com o id', async () => {
    const T = await novoTenant(app.db);
    const sem = await novoPaciente(app.db, T.ctx);
    expect((await metasDoPaciente(T.ctx, sem.id, TENANT, deps)).metas).toEqual([]);
    expect(await leituras(sem.id)).toEqual([]);
    const p = await novoPaciente(app.db, T.ctx);
    const a = await nova(T, p.id);
    await nova(T, p.id, { titulo: 'Dormir cedo', categoria: 'sono' });
    expect((await metasDoPaciente(T.ctx, p.id, TENANT, deps)).metas).toHaveLength(2);
    expect(await leituras(p.id)).toEqual([{ entidadeId: null, ator: T.nutriId }]);
    await detalheDaMeta(T.ctx, p.id, a.id, TENANT, deps);
    expect(await leituras(p.id)).toEqual(expect.arrayContaining([{ entidadeId: null, ator: T.nutriId }, { entidadeId: a.id, ator: T.nutriId }]));
    expect(await leituras(p.id)).toHaveLength(2);
    // detalhe que não devolve meta não grava
    expect(await detalheDaMeta(T.ctx, p.id, sem.id, TENANT, deps)).toBeNull();
    expect(await leituras(p.id)).toHaveLength(2);
  });

  it('a encerrada e a alcançada ficam com o histórico; o "hoje" da faixa é o do fuso do consultório (22h em Brasília = dia seguinte em UTC)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const id = await metaNoBanco(owner.db, T, p.id, { inicio: '2026-11-01' });
    await registroNoBanco(owner.db, T, p.id, id, '2026-11-20', true);
    await encerrarMeta(T.ctx, p.id, id, 'alcancada', deps);
    const agora = new Date('2026-11-21T01:00:00Z'); // 20/11, 22h em Brasília
    const [m] = (await metasDoPaciente(T.ctx, p.id, TENANT, { ...deps, agora })).metas;
    expect(m).toMatchObject({ situacao: 'alcancada', adesao: { cumpriu: 1, registrados: 1 } });
    expect(m.dias.at(-1)).toEqual({ dia: '2026-11-20', estado: 'cumpriu' });
  });
});
