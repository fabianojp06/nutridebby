import { mkdtempSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inject } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import { relatorioPendente } from '../../../test/bia';
import { autorizacaoNoBanco, exameComLaudo, fotoDeTeste, IA_TESTE, iaPronta, pacienteAutorizado, pdfDeTeste } from '../../../test/ia';
import { closeDb, type Tx } from '@/db/client';
import { auditLog, exams, iaAutorizacoes, iaTarefas, iaUso, patients, tenants, type TenantRow } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { excluirExame } from '@/modules/pacientes/exames';
import { atenderPedidoExclusao } from '@/modules/pacientes/lgpd';
import { desativarIa } from './ativacao';
import { registrarRetiradaPelaNutri } from './autorizacao';
import { cancelarTarefas } from './cancelar';
import type { ConfigIA } from './modo';
import { expirarTarefasDoTenant, processarTarefaIA, RepetirIaError, type DepsJobIA } from './leitura-job';
import { custoMaximoDoArquivo, custoMicroUsd } from './precos';
import { ErroProvedor, type ProvedorIA } from './provedor';
import { provedorAnthropic } from './provedor-anthropic';
import { provedorBedrock } from './provedor-bedrock';
import { provedorFake, respostaOk, USO_FAKE } from './provedor-fake';
import { RESPOSTA_SANDBOX } from './provedor-sandbox';
import { pedirLeituraExame } from './tarefas';
import { ehLeitura } from './tipos';

const app = makeDb(inject('appDatabaseUrl'));
// só para envelhecer criado_em, coluna fixa da tarefa (gatilho ia_tarefas_imutavel, 0100): gatilhos desligados só na transação
const dono = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-ia-job-'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await dono.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});
// relógio real: as tarefas nascem "agora"; a varredura do teste roda só nos tenants do próprio teste (expirarTarefasDoTenant)
const agora = new Date(Math.floor(Date.now() / 1000) * 1000);
const IA: ConfigIA = IA_TESTE;

async function pedido(o: { conteudo?: Buffer; cotaUsd?: number; nome?: string } = {}) {
  const T = await novoTenant(app.db);
  await iaPronta(app.db, T.tenantId, { cotaUsd: o.cotaUsd });
  const p = await pacienteAutorizado(app.db, T.ctx, o.nome ? { nome: o.nome } : {});
  const examId = await exameComLaudo(app.db, T.ctx, T.tenant, p.id, { dataDir, conteudo: o.conteudo ?? (await pdfDeTeste({ paginas: 2 })) });
  const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  const tarefaId = await pedirLeituraExame(T.ctx, tenant as TenantRow, p.id, examId, { db: app.db, agora, ia: IA, avisarTeto: async () => 0 });
  return { T, p, examId, tarefaId, d: { tenantId: T.tenantId, tarefaId } };
}
const alertas = () => ({ credencial: vi.fn(async () => 0), teto: vi.fn(async () => 0) });
const deps = (provedor: ProvedorIA | null, extra: Partial<DepsJobIA> = {}): DepsJobIA => ({
  db: app.db, dataDir, modo: 'fake', provedor, geo: 'us', destino: 'teste', retencao: 'zero', tetoGlobalMicroUsd: IA.tetoGlobalMicroUsd, appUrl: 'https://x', agora: () => agora, ultimaTentativa: false, alertas: alertas(), ...extra,
});
const tarefa = async (P: Awaited<ReturnType<typeof pedido>>) => (await withTenant(P.T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, P.tarefaId)), app.db))[0];
const usoDe = async (P: Awaited<ReturnType<typeof pedido>>) => (await withTenant(P.T.ctx, (tx) => tx.select().from(iaUso).where(eq(iaUso.tarefaId, P.tarefaId)), app.db))[0];
const saidas = async (P: Awaited<ReturnType<typeof pedido>>) =>
  withTenant(P.T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.entidade, 'ia'), eq(auditLog.acao, 'exportar'), eq(auditLog.entidadeId, P.tarefaId))), app.db);

describe('job da leitura (US-110 a US-112, RN-100, RN-104, RN-105)', () => {
  it('caminho feliz: PDF sem metadados, reserva reduzida ao teto das páginas, saída marcada e auditada ANTES da chamada, sugestão "pronta" por 7 dias e o custo real', async () => {
    const P = await pedido();
    const f = provedorFake({ ler: [respostaOk(RESPOSTA_SANDBOX)] });
    const teto = custoMaximoDoArquivo('claude-opus-5-5', 'us', { tipo: 'pdf', paginas: 2 });
    const lerOriginal = f.lerDocumento.bind(f);
    f.lerDocumento = async (p) => {
      // no momento da chamada, a saída já está gravada (commit): saiu_em, destino e o "Laudo enviado à IA"; e a reserva já desceu
      const t = await tarefa(P);
      expect(t.saiuEm).not.toBeNull();
      expect(t.destino).toBe('teste');
      expect((await usoDe(P)).custoMicroUsd).toBe(teto);
      expect(await saidas(P)).toHaveLength(1);
      return lerOriginal(p);
    };
    expect(await processarTarefaIA(P.d, deps(f))).toBe('pronta');
    expect(f.chamadas.ler).toHaveLength(1);
    expect(f.chamadas.ler[0]).toMatchObject({ modelo: 'claude-opus-5-5', geo: 'us', esforco: 'low', maxTokens: 16_000, arquivo: { tipo: 'pdf', paginas: 2 } });
    const t = await tarefa(P);
    expect(t).toMatchObject({ status: 'pronta', erro: null, tentativas: 1, custoMicroUsd: custoMicroUsd('claude-opus-5-5', 'us', USO_FAKE), reservaMicroUsd: teto });
    expect(t.enviadoEm).not.toBeNull();
    expect(t.expiraEm!.getTime() - agora.getTime()).toBe(7 * 86_400_000);
    expect(ehLeitura(t.resultado) && t.resultado.linhas.map((l) => l.valorTexto)).toEqual(RESPOSTA_SANDBOX.marcadores.map((m) => m.valor_texto));
    expect(await usoDe(P)).toMatchObject({ situacao: 'confirmado', custoMicroUsd: t.custoMicroUsd, tokensEntrada: 10_000, inferenceGeo: 'us' });
    expect((await saidas(P))[0]).toMatchObject({ actorUserId: null, patientId: P.p.id });
    expect(await processarTarefaIA(P.d, deps(f))).toBe('ignorada'); // idempotente: não reenvia
    expect(f.chamadas.ler).toHaveLength(1);
  });

  it('foto vai como imagem JPEG', async () => {
    const P = await pedido({ conteudo: await fotoDeTeste({ largura: 800, altura: 600 }) });
    const f = provedorFake();
    await processarTarefaIA(P.d, deps(f));
    expect(f.chamadas.ler[0].arquivo.tipo).toBe('imagem');
  });

  it.each([
    ['laudo de 16 páginas', async () => pdfDeTeste({ paginas: 16 }), 'laudo_longo'],
    ['PDF corrompido', async () => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 0x41)]), 'arquivo_invalido'],
  ])('%s → %s, nada sai ao provedor (sem marca de saída nem auditoria) e a reserva é estornada', async (_n, conteudo, motivo) => {
    const P = await pedido({ conteudo: await conteudo() });
    const f = provedorFake();
    expect(await processarTarefaIA(P.d, deps(f))).toBe('falhou');
    expect(await tarefa(P)).toMatchObject({ status: 'falhou', erro: motivo, enviadoEm: null, saiuEm: null });
    expect(f.chamadas.ler).toHaveLength(0);
    expect(await saidas(P)).toHaveLength(0);
    expect((await usoDe(P)).situacao).toBe('estornado');
  });

  it('RN-100 no worker: paciente bloqueado, autorização retirada ou de versão antiga, sem retenção zero ou IA desativada depois do pedido → falha sem envio', async () => {
    const casos: [string, (P: Awaited<ReturnType<typeof pedido>>) => Promise<unknown>, string][] = [
      ['bloqueado', (P) => withTenant(P.T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: agora }).where(eq(patients.id, P.p.id)), app.db), 'paciente_indisponivel'],
      ['retirada', (P) => autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id, { evento: 'retirou' }), 'sem_autorizacao'],
      ['versão antiga', (P) => autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id, { versao: '0.0.1-antiga' }), 'sem_autorizacao'],
      ['sem retenção zero', async () => undefined, 'ia_desligada'], // com deps({ retencao: null }), abaixo
      ['IA desativada', (P) => app.db.update(tenants).set({ iaAtivadaEm: null }).where(eq(tenants.id, P.T.tenantId)), 'ia_desligada'],
      ['tenant suspenso', (P) => app.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, P.T.tenantId)), 'ia_desligada'],
    ];
    for (const [nome, mudar, motivo] of casos) {
      const P = await pedido();
      await mudar(P);
      const f = provedorFake();
      expect(await processarTarefaIA(P.d, deps(f, nome === 'sem retenção zero' ? { retencao: null } : {})), nome).toBe('falhou');
      expect(await tarefa(P), nome).toMatchObject({ status: 'falhou', erro: motivo, saiuEm: null });
      expect(f.chamadas.ler, nome).toHaveLength(0);
      expect((await usoDe(P)).situacao, nome).toBe('estornado');
    }
  });

  it('portão do envio (Review Focus 4): retirada pela nutricionista, exclusão atendida, IA desativada ou exame excluído DEPOIS da leitura da tarefa e antes do envio → nada sai, nem uma chamada', async () => {
    const casos: [string, (P: Awaited<ReturnType<typeof pedido>>) => Promise<unknown>, string][] = [
      ['retirada pela nutricionista', (P) => registrarRetiradaPelaNutri(P.T.ctx, P.p.id, { db: app.db, agora }), 'sem_autorizacao'],
      ['exclusão atendida', (P) => atenderPedidoExclusao(P.T.ctx, P.T.tenant, P.p.id, 'Ana Souza', { db: app.db, now: agora }), 'paciente_indisponivel'],
      ['IA desativada', (P) => desativarIa(P.T.ctx, { db: app.db, agora }), 'ia_desligada'],
      ['exame excluído', (P) => excluirExame(P.T.ctx, P.p.id, P.examId, { db: app.db, dataDir }), 'exame_indisponivel'],
    ];
    for (const [nome, mudar, motivo] of casos) {
      const P = await pedido({ nome: 'Ana Souza' });
      const f = provedorFake();
      // a mudança entra depois do passo (1) (tarefa lida, paciente e exame conferidos, arquivo preparado) e antes do portão
      expect(await processarTarefaIA(P.d, deps(f, { depoisDoPreparo: () => mudar(P) })), nome).toBe('falhou');
      expect(await tarefa(P), nome).toMatchObject({ status: 'falhou', erro: motivo, enviadoEm: null, saiuEm: null });
      expect(f.chamadas.ler, nome).toHaveLength(0);
      expect(await saidas(P), nome).toHaveLength(0);
      expect((await usoDe(P)).situacao, nome).toBe('estornado');
    }
  });

  it('CS-105 / RNF-111 (a, b): retirada, versão abaixo do mínimo, destino trocado ou uso fora da lista ENTRE o pedido e o envio → nada sai (sem_autorizacao) e a reserva volta', async () => {
    const casos: [string, (P: Awaited<ReturnType<typeof pedido>>) => Promise<unknown>][] = [
      ['retirada pelo link', (P) => autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id, { evento: 'retirou' })],
      ['nova autorização de versão antiga', (P) => autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id, { versao: '0.0.1-antiga' })],
      ['nova autorização para outro destino', (P) => autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id, { destino: 'bedrock-eu' })],
      ['nova autorização sem a leitura de laudos', (P) => autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id, { usos: ['resumo_historico'] })],
    ];
    for (const [nome, mudar] of casos) {
      const P = await pedido();
      const f = provedorFake();
      expect(await processarTarefaIA(P.d, deps(f, { depoisDoPreparo: () => mudar(P) })), nome).toBe('falhou');
      expect(await tarefa(P), nome).toMatchObject({ status: 'falhou', erro: 'sem_autorizacao', enviadoEm: null, saiuEm: null, destino: null });
      expect(f.chamadas.ler, nome).toHaveLength(0);
      expect(await saidas(P), nome).toHaveLength(0);
      expect((await usoDe(P)).situacao, nome).toBe('estornado');
    }
  });

  it('RN-109 / D6: o portão grava o destino com a saída; a tarefa que já saiu para outro destino não sai de novo', async () => {
    const P = await pedido();
    expect(await processarTarefaIA(P.d, deps(provedorFake()))).toBe('pronta');
    expect(await tarefa(P)).toMatchObject({ destino: 'teste' });
    const Q = await pedido();
    // uma tentativa anterior saiu pelo Bedrock e mandou repetir (429); agora o provedor em uso é o de teste
    await withTenant({ tenantId: Q.T.tenantId, role: 'worker' }, (tx) => tx.update(iaTarefas).set({ status: 'processando', saiuEm: agora, destino: 'bedrock-eu' }).where(eq(iaTarefas.id, Q.tarefaId)), app.db);
    const f = provedorFake();
    expect(await processarTarefaIA(Q.d, deps(f))).toBe('falhou');
    expect(await tarefa(Q)).toMatchObject({ erro: 'ia_desligada', destino: 'bedrock-eu' });
    expect(f.chamadas.ler).toHaveLength(0);
  });

  it('a retirada chega DURANTE a chamada: o resultado não é gravado (RN-100 ao gravar), o custo é', async () => {
    const P = await pedido();
    const f = provedorFake({ ler: [respostaOk(RESPOSTA_SANDBOX)] });
    const lerOriginal = f.lerDocumento.bind(f);
    f.lerDocumento = async (p) => {
      await autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id, { evento: 'retirou' });
      return lerOriginal(p);
    };
    expect(await processarTarefaIA(P.d, deps(f))).toBe('falhou');
    expect(await tarefa(P)).toMatchObject({ status: 'falhou', erro: 'sem_autorizacao', resultado: null });
    expect(await tarefa(P)).toHaveProperty('saiuEm', expect.any(Date));
    expect((await usoDe(P)).situacao).toBe('confirmado');
    expect(await saidas(P)).toHaveLength(1);
  });

  it('D15: a varredura cancela as tarefas de paciente sem autorização vigente (estorno da fila; pronta esvaziada)', async () => {
    const P = await pedido();
    await autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id, { evento: 'retirou' });
    const r = await withTenant({ tenantId: P.T.tenantId, role: 'worker' }, (tx) => expirarTarefasDoTenant(tx, agora, 'teste'), app.db);
    expect(r).toEqual({ interrompidas: 0, expiradas: 0, canceladas: 1 });
    expect(await tarefa(P)).toMatchObject({ status: 'cancelada', encerradoPor: null });
    expect((await usoDe(P)).situacao).toBe('estornado');
  });

  // revisão da T4 (RN-108, D14): "se o paciente autorizou de novo, cancela só as tarefas criadas antes da retirada" vale
  // também no portão, no passo 6 e na varredura — não só no job ia-retirada
  const retirarEReautorizar = async (P: Awaited<ReturnType<typeof pedido>>) => {
    await autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id, { evento: 'retirou' });
    await autorizacaoNoBanco(app.db, P.T.tenantId, P.p.id);
  };

  it('D14: retirou e autorizou de novo antes do envio (o job ia roda antes do ia-retirada) → a tarefa de antes da retirada não sai e a reserva volta', async () => {
    const P = await pedido();
    const f = provedorFake();
    expect(await processarTarefaIA(P.d, deps(f, { depoisDoPreparo: () => retirarEReautorizar(P) }))).toBe('falhou');
    expect(await tarefa(P)).toMatchObject({ status: 'falhou', erro: 'sem_autorizacao', enviadoEm: null, saiuEm: null, destino: null });
    expect(f.chamadas.ler).toHaveLength(0);
    expect(await saidas(P)).toHaveLength(0);
    expect((await usoDe(P)).situacao).toBe('estornado');
    // a reautorização vale para os pedidos novos: a tarefa pedida depois dela sai
    const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, P.T.tenantId));
    const outroExame = await exameComLaudo(app.db, P.T.ctx, P.T.tenant, P.p.id, { dataDir, conteudo: await pdfDeTeste() });
    const nova = await pedirLeituraExame(P.T.ctx, tenant as TenantRow, P.p.id, outroExame, { db: app.db, agora, ia: IA, avisarTeto: async () => 0 });
    expect(await processarTarefaIA({ tenantId: P.T.tenantId, tarefaId: nova }, deps(provedorFake()))).toBe('pronta');
  });

  it('D14: a "processando" que voltou do 529 à espera da nova tentativa, com retirada e reautorização no intervalo → não sai de novo (falhou, estorno)', async () => {
    const P = await pedido();
    const f = provedorFake({ ler: [new ErroProvedor('repetir', 529, 'r1')] });
    await expect(processarTarefaIA(P.d, deps(f))).rejects.toBeInstanceOf(RepetirIaError);
    expect(await tarefa(P)).toMatchObject({ status: 'processando', enviadoEm: null });
    await retirarEReautorizar(P); // o cancelamento da retirada pula a "processando"
    expect(await processarTarefaIA(P.d, deps(f))).toBe('falhou');
    expect(await tarefa(P)).toMatchObject({ status: 'falhou', erro: 'sem_autorizacao', tentativas: 2 });
    expect(f.chamadas.ler).toHaveLength(1); // só a primeira, antes da retirada
    expect(await saidas(P)).toHaveLength(1);
    expect((await usoDe(P)).situacao).toBe('estornado');
  });

  it('D14: retirada e reautorização DURANTE a chamada → o resultado não é gravado, o custo é', async () => {
    const P = await pedido();
    const f = provedorFake({ ler: [respostaOk(RESPOSTA_SANDBOX)] });
    const lerOriginal = f.lerDocumento.bind(f);
    f.lerDocumento = async (p) => {
      await retirarEReautorizar(P);
      return lerOriginal(p);
    };
    expect(await processarTarefaIA(P.d, deps(f))).toBe('falhou');
    expect(await tarefa(P)).toMatchObject({ status: 'falhou', erro: 'sem_autorizacao', resultado: null });
    expect((await usoDe(P)).situacao).toBe('confirmado');
    expect(await saidas(P)).toHaveLength(1); // a saída fica registrada
  });

  it('D14 / D15: a varredura cancela a tarefa de antes da retirada mesmo com o paciente autorizado de novo; a pedida depois fica', async () => {
    const P = await pedido();
    await retirarEReautorizar(P);
    const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, P.T.tenantId));
    const outroExame = await exameComLaudo(app.db, P.T.ctx, P.T.tenant, P.p.id, { dataDir });
    const nova = await pedirLeituraExame(P.T.ctx, tenant as TenantRow, P.p.id, outroExame, { db: app.db, agora, ia: IA, avisarTeto: async () => 0 });
    const r = await withTenant({ tenantId: P.T.tenantId, role: 'worker' }, (tx) => expirarTarefasDoTenant(tx, agora, 'teste'), app.db);
    expect(r).toEqual({ interrompidas: 0, expiradas: 0, canceladas: 1 });
    expect(await tarefa(P)).toMatchObject({ status: 'cancelada' });
    expect((await usoDe(P)).situacao).toBe('estornado');
    expect((await withTenant(P.T.ctx, (tx) => tx.select({ s: iaTarefas.status }).from(iaTarefas).where(eq(iaTarefas.id, nova)), app.db))[0].s).toBe('na_fila');
  });

  it('duas execuções do mesmo job ao mesmo tempo (expiração do pg-boss): o laudo sai uma vez só', async () => {
    const P = await pedido();
    const f = provedorFake({ atrasoMs: 200 });
    await Promise.all([processarTarefaIA(P.d, deps(f)), processarTarefaIA(P.d, deps(f))]);
    expect(f.chamadas.ler).toHaveLength(1);
    expect(await saidas(P)).toHaveLength(1);
  });

  it('exame excluído ou arquivo sumido do disco → exame_indisponivel, sem envio', async () => {
    const P = await pedido();
    const [e] = await withTenant(P.T.ctx, (tx) => tx.select().from(exams).where(eq(exams.id, P.examId)), app.db);
    unlinkSync(path.join(dataDir, e.arquivoPath!));
    expect(await processarTarefaIA(P.d, deps(provedorFake()))).toBe('falhou');
    expect((await tarefa(P)).erro).toBe('exame_indisponivel');
  });

  it('sem chave no worker (modo anthropic, provedor nulo) → credencial_invalida + alerta aos admins', async () => {
    const P = await pedido();
    const a = alertas();
    expect(await processarTarefaIA(P.d, deps(null, { modo: 'anthropic', alertas: a }))).toBe('falhou');
    expect((await tarefa(P)).erro).toBe('credencial_invalida');
    expect(a.credencial).toHaveBeenCalledTimes(1);
  });

  it('bedrock-eu sem as chaves no worker → credencial_invalida, sem chamada, e os admins avisados', async () => {
    const P = await pedido();
    const a = alertas();
    expect(await processarTarefaIA(P.d, deps(null, { modo: 'bedrock-eu', alertas: a }))).toBe('falhou');
    expect(await tarefa(P)).toMatchObject({ erro: 'credencial_invalida', saiuEm: null });
    expect(a.credencial).toHaveBeenCalledTimes(1);
  });

  it('D3/D5 (Plano 14A, revisão da T3): modelo ou região que o provedor do worker não atende → ia_desligada ANTES do portão: sem saiu_em, sem "Laudo enviado à IA", estorno e nenhuma chamada', async () => {
    // os provedores reais contra um fetch que conta (nada sai da máquina; chaves só no formato)
    let rede = 0;
    const semRede: typeof fetch = async () => {
      rede++;
      throw new Error('chamada ao provedor');
    };
    const bedrock = provedorBedrock({ regiao: 'eu-central-1', accessKeyId: 'AKIA' + 'T'.repeat(16), secretAccessKey: 's'.repeat(40), fetch: semRede });
    const anthropic = provedorAnthropic({ apiKey: 'sk-ant-api03-' + 'x'.repeat(40), fetch: semRede });
    const casos: [string, ProvedorIA, Partial<DepsJobIA>][] = [
      // a troca de IA_PROVEDOR para bedrock-eu com tarefa criada pelo app ainda com o modelo padrão da API direta (opus)
      ['bedrock-eu com o modelo fora do perfil eu.', bedrock, { modo: 'bedrock-eu', geo: 'eu' }],
      ['bedrock-eu com região que não é eu', bedrock, { modo: 'bedrock-eu', geo: 'us' }],
      ['anthropic com a região eu', anthropic, { modo: 'anthropic', geo: 'eu' }],
      ['fake que não atende', provedorFake({ aceita: () => false }), {}],
    ];
    for (const [nome, provedor, extra] of casos) {
      const P = await pedido();
      expect(await processarTarefaIA(P.d, deps(provedor, extra)), nome).toBe('falhou');
      expect(await tarefa(P), nome).toMatchObject({ status: 'falhou', erro: 'ia_desligada', enviadoEm: null, saiuEm: null });
      expect(await saidas(P), nome).toHaveLength(0);
      expect((await usoDe(P)).situacao, nome).toBe('estornado');
    }
    expect(rede).toBe(0);
  });

  it('D4 (Plano 14A): o arquivo preparado acima do limite do provedor em uso → arquivo_invalido, sem sair', async () => {
    const P = await pedido();
    const f = provedorFake({ limitePedidoBytes: 1024 });
    expect(await processarTarefaIA(P.d, deps(f))).toBe('falhou');
    expect(await tarefa(P)).toMatchObject({ status: 'falhou', erro: 'arquivo_invalido', enviadoEm: null, saiuEm: null });
    expect(f.chamadas.ler).toHaveLength(0);
    expect(await saidas(P)).toHaveLength(0);
    expect((await usoDe(P)).situacao).toBe('estornado');
  });

  it('RN-105: 529 → relança (nova tentativa) com enviado_em limpo e saiu_em mantido; na última tentativa → provedor_indisponivel e estorno', async () => {
    const P = await pedido();
    const f = provedorFake({ ler: [new ErroProvedor('repetir', 529, 'r1'), new ErroProvedor('repetir', 529, 'r2')] });
    await expect(processarTarefaIA(P.d, deps(f))).rejects.toBeInstanceOf(RepetirIaError);
    const t1 = await tarefa(P);
    expect(t1).toMatchObject({ status: 'processando', enviadoEm: null });
    expect(t1.saiuEm).not.toBeNull(); // o laudo chegou ao provedor (529): o registro de saída fica
    expect(await processarTarefaIA(P.d, deps(f, { ultimaTentativa: true }))).toBe('falhou');
    const t2 = await tarefa(P);
    expect(t2).toMatchObject({ erro: 'provedor_indisponivel', tentativas: 2 });
    expect(t2.saiuEm).toEqual(t1.saiuEm); // a primeira saída
    expect(await saidas(P)).toHaveLength(2); // uma linha de auditoria por saída
    expect((await usoDe(P)).situacao).toBe('estornado');
  });

  it('RN-105: tempo esgotado depois do envio → resultado_incerto (reserva mantida); a nova tentativa NÃO reenvia', async () => {
    const P = await pedido();
    const f = provedorFake({ ler: [new ErroProvedor('incerto', 504, 'r')] });
    expect(await processarTarefaIA(P.d, deps(f))).toBe('falhou');
    expect((await tarefa(P)).erro).toBe('resultado_incerto');
    expect((await usoDe(P)).situacao).toBe('incerto');
    expect(await processarTarefaIA(P.d, deps(f))).toBe('ignorada');
    expect(f.chamadas.ler).toHaveLength(1);
  });

  it('o worker caiu depois de marcar o envio (processando com enviado_em) → incerto sem reenviar', async () => {
    const P = await pedido();
    await withTenant(P.T.ctx, (tx) => tx.update(iaTarefas).set({ status: 'processando', enviadoEm: agora, saiuEm: agora }).where(eq(iaTarefas.id, P.tarefaId)), app.db);
    const f = provedorFake();
    expect(await processarTarefaIA(P.d, deps(f))).toBe('falhou');
    expect((await tarefa(P)).erro).toBe('resultado_incerto');
    expect(f.chamadas.ler).toHaveLength(0);
  });

  it.each([
    [new ErroProvedor('credencial', 401, null), 'credencial_invalida', 'estornado'],
    [new ErroProvedor('limite_de_gasto', 429, null), 'teto_plataforma', 'estornado'],
    [new ErroProvedor('grande_demais', 413, null), 'arquivo_invalido', 'estornado'],
    [new ErroProvedor('pedido_invalido', 400, null), 'resposta_invalida', 'estornado'],
    [new Error('bug qualquer depois do envio'), 'resultado_incerto', 'incerto'],
  ])('erro %o → %s (%s), sem nova tentativa; a saída fica registrada', async (erro, motivo, situacao) => {
    const P = await pedido();
    const a = alertas();
    expect(await processarTarefaIA(P.d, deps(provedorFake({ ler: [erro] }), { alertas: a }))).toBe('falhou');
    const t = await tarefa(P);
    expect(t.erro).toBe(motivo);
    expect(t.saiuEm).not.toBeNull();
    expect((await usoDe(P)).situacao).toBe(situacao);
    if (motivo === 'credencial_invalida') expect(a.credencial).toHaveBeenCalled();
    if (motivo === 'teto_plataforma') expect(a.teto).toHaveBeenCalled();
  });

  it('recusa (categoria bio), saída cortada, não é laudo, nada encontrado, JSON fora do formato', async () => {
    const casos: [Parameters<typeof provedorFake>[0], string][] = [
      [{ ler: [{ tipo: 'recusa', categoria: 'bio', uso: USO_FAKE, requestId: 'r' }] }, 'recusa'],
      [{ ler: [{ tipo: 'cortada', uso: USO_FAKE, requestId: 'r' }] }, 'resposta_invalida'],
      [{ ler: [respostaOk({ documento_reconhecido: false, data_coleta: null, marcadores: [] })] }, 'documento_nao_reconhecido'],
      [{ ler: [respostaOk({ documento_reconhecido: true, data_coleta: null, marcadores: [] })] }, 'nada_encontrado'],
      [{ ler: [respostaOk('{"isto": "não é o formato"}')] }, 'resposta_invalida'],
    ];
    for (const [roteiro, motivo] of casos) {
      const P = await pedido();
      expect(await processarTarefaIA(P.d, deps(provedorFake(roteiro))), motivo).toBe('falhou');
      expect(await tarefa(P), motivo).toMatchObject({ erro: motivo, resultado: null });
      const u = await usoDe(P);
      expect(u.situacao, motivo).toBe('confirmado'); // houve resposta: custo real
      if (motivo === 'recusa') expect(u.recusaCategoria).toBe('bio');
    }
  });

  it.each([
    ['o paciente foi bloqueado', (P: Awaited<ReturnType<typeof pedido>>) => withTenant(P.T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: agora }).where(eq(patients.id, P.p.id)), app.db), 'paciente_indisponivel'],
    ['a IA foi desativada', (P: Awaited<ReturnType<typeof pedido>>) => desativarIa(P.T.ctx, { db: app.db, agora }), 'ia_desligada'],
    ['a admin bloqueou a IA', (P: Awaited<ReturnType<typeof pedido>>) => app.db.update(tenants).set({ iaLiberada: false }).where(eq(tenants.id, P.T.tenantId)), 'ia_desligada'],
    ['o exame foi excluído', (P: Awaited<ReturnType<typeof pedido>>) => excluirExame(P.T.ctx, P.p.id, P.examId, { db: app.db, dataDir }), 'exame_indisponivel'],
  ])('%s DURANTE a chamada: a resposta não é gravada (%s), o custo é', async (_n, mudar, motivo) => {
    const P = await pedido();
    const f = provedorFake();
    const lerOriginal = f.lerDocumento.bind(f);
    f.lerDocumento = async (p) => {
      await mudar(P);
      return lerOriginal(p);
    };
    expect(await processarTarefaIA(P.d, deps(f))).toBe('falhou');
    expect(await tarefa(P)).toMatchObject({ erro: motivo, resultado: null });
    expect((await usoDe(P)).situacao).toBe('confirmado');
    expect(await saidas(P)).toHaveLength(1); // a saída fica registrada
  });

  // Revisão da T11 (Important 1): a mudança faz o trabalho dela (inclusive o cancelarTarefas, que ainda vê "processando" e
  // pula a linha) e fica SEM commit enquanto o passo (6) grava. Sem as travas no passo (6), ele leria a versão confirmada
  // (sem a mudança) e gravaria a "pronta" com o resultado. Com elas (paciente → exame → tenant FOR SHARE, antes da tarefa),
  // o passo (6) espera o commit e vê a mudança.
  it.each([
    [
      'a retirada pela nutricionista',
      // o mesmo que registrarRetiradaPelaNutri: paciente FOR UPDATE → evento `retirou` → cancelarTarefas (Plano 14A, US-109)
      async (tx: Tx, P: Awaited<ReturnType<typeof pedido>>) => {
        await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, P.p.id)).for('update');
        await tx.insert(iaAutorizacoes).values({ tenantId: P.T.tenantId, patientId: P.p.id, evento: 'retirou', canal: 'nutricionista', registradoPor: P.T.nutriId });
        await cancelarTarefas(tx, { tenantId: P.T.tenantId, patientId: P.p.id, agora });
      },
      'sem_autorizacao',
    ],
    [
      'a desativação da IA',
      async (tx: Tx, P: Awaited<ReturnType<typeof pedido>>) => {
        await tx.update(tenants).set({ iaAtivadaEm: null }).where(eq(tenants.id, P.T.tenantId));
        await cancelarTarefas(tx, { tenantId: P.T.tenantId, agora });
      },
      'ia_desligada',
    ],
    [
      'a exclusão do exame',
      async (tx: Tx, P: Awaited<ReturnType<typeof pedido>>) => {
        await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, P.p.id)).for('update');
        await cancelarTarefas(tx, { tenantId: P.T.tenantId, patientId: P.p.id, examId: P.examId, agora });
      },
      'exame_indisponivel',
      // o DELETE (e o SET NULL na tarefa) vem depois: o passo (6) pegaria a tarefa antes e gravaria a "pronta", órfã
      async (tx: Tx, P: Awaited<ReturnType<typeof pedido>>) => tx.delete(exams).where(eq(exams.id, P.examId)),
    ],
  ])('%s sem commit enquanto o passo (6) grava: ele espera a mudança e não deixa "pronta" com o resultado', async (_n, mudar, motivo, depois?) => {
    const P = await pedido();
    const f = provedorFake();
    const lerOriginal = f.lerDocumento.bind(f);
    let soltar!: () => void;
    const portaoDaMudanca = new Promise<void>((r) => (soltar = r));
    let mudanca: Promise<unknown> = Promise.resolve();
    f.lerDocumento = async (p) => {
      let feito!: () => void;
      const mudou = new Promise<void>((r) => (feito = r));
      mudanca = withTenant(
        P.T.ctx,
        async (tx) => {
          await mudar(tx, P);
          feito();
          await portaoDaMudanca; // fica aberta (travas mantidas, sem commit) enquanto o passo (6) corre
          await depois?.(tx, P);
        },
        app.db,
      );
      await mudou;
      setTimeout(soltar, 300); // o commit chega depois de o passo (6) começar
      return lerOriginal(p);
    };
    expect(await processarTarefaIA(P.d, deps(f))).toBe('falhou');
    await mudanca;
    expect(await tarefa(P)).toMatchObject({ status: 'falhou', erro: motivo, resultado: null });
    expect((await usoDe(P)).situacao).toBe('confirmado');
    expect(await saidas(P)).toHaveLength(1); // a saída fica registrada
  });

  it('varredura (só nos tenants deste teste): processando > 15 min → interrompida (estorno se não enviado; incerto se enviado); na fila > 30 min → interrompida; pronta vencida → expirada e esvaziada', async () => {
    const A = await pedido();
    const B = await pedido();
    const C = await pedido();
    const D = await pedido();
    await withTenant(A.T.ctx, (tx) => tx.update(iaTarefas).set({ status: 'processando', iniciadoEm: new Date(agora.getTime() - 16 * 60_000) }).where(eq(iaTarefas.id, A.tarefaId)), app.db);
    await withTenant(B.T.ctx, (tx) => tx.update(iaTarefas).set({ status: 'processando', iniciadoEm: new Date(agora.getTime() - 16 * 60_000), enviadoEm: new Date(agora.getTime() - 15 * 60_000) }).where(eq(iaTarefas.id, B.tarefaId)), app.db);
    await dono.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.update(iaTarefas).set({ criadoEm: new Date(agora.getTime() - 31 * 60_000) }).where(eq(iaTarefas.id, C.tarefaId));
    });
    await processarTarefaIA(D.d, deps(provedorFake()));
    await withTenant(D.T.ctx, (tx) => tx.update(iaTarefas).set({ expiraEm: new Date(agora.getTime() - 1) }).where(eq(iaTarefas.id, D.tarefaId)), app.db);
    // a varredura global (expirarTarefasIA) percorre todos os tenants do banco de teste, que é compartilhado pelos arquivos
    // que rodam em paralelo: o teste chama só a parte por tenant, para não expirar tarefas de outros arquivos
    let r = { interrompidas: 0, expiradas: 0 };
    for (const X of [A, B, C, D]) {
      const x = await withTenant({ tenantId: X.T.tenantId, role: 'worker' }, (tx) => expirarTarefasDoTenant(tx, agora, 'teste'), app.db);
      r = { interrompidas: r.interrompidas + x.interrompidas, expiradas: r.expiradas + x.expiradas };
    }
    expect(r).toEqual({ interrompidas: 3, expiradas: 1 });
    expect(await tarefa(A)).toMatchObject({ status: 'falhou', erro: 'interrompida' });
    expect((await usoDe(A)).situacao).toBe('estornado');
    expect((await usoDe(B)).situacao).toBe('incerto');
    expect(await tarefa(C)).toMatchObject({ status: 'falhou', erro: 'interrompida' });
    expect(await tarefa(D)).toMatchObject({ status: 'expirada', resultado: null });
  });
});

describe('Plano 21B (T3, volta atrás, m12): o job de hoje diante da tarefa leitura_bioimpedancia (antes do roteador do PR 2)', () => {
  it('termina em `falhou` sem chamar o provedor, com estorno, e MANTÉM o ponteiro (a varredura solta o relatório em 7 dias)', async () => {
    const T = await novoTenant(app.db);
    await iaPronta(app.db, T.tenantId);
    const p = await pacienteAutorizado(app.db, T.ctx);
    const r = await relatorioPendente(app.db, T.ctx, p.id, { dataDir });
    const f = provedorFake();
    expect(await processarTarefaIA({ tenantId: T.tenantId, tarefaId: r.tarefaId }, deps(f))).toBe('falhou');
    const [t] = await withTenant(T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, r.tarefaId)), app.db);
    // o paciente não autorizou o uso novo (1.1): sem_autorizacao; com a 1.2 viria exame_indisponivel (exam_id é nulo)
    expect(t).toMatchObject({ status: 'falhou', saiuEm: null, enviadoEm: null, laudoPath: r.caminho });
    expect(['sem_autorizacao', 'exame_indisponivel']).toContain(t.erro);
    expect(f.chamadas.ler).toHaveLength(0);
  });
});
