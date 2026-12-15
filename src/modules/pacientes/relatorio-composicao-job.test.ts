import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { varreduraSo } from '../../../test/varredura';
import { paginasDoPdf, textoDoPdf } from '../../../test/pdf';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { closeDb } from '@/db/client';
import { anthropometry, auditLog, patients, storedFiles, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { FILA_DO_RELATORIO_DE_COMPOSICAO, QUEUES } from '@/jobs/queues';
import { COTA_BYTES, resolverCaminho, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { gerarRelatorioComposicao } from './relatorio-composicao-job';
import { estadoDoRelatorioDeComposicao, pedirRelatorioDeComposicao, urlDoRelatorioDeComposicao, type DadosDoJobRelatorio } from './relatorio-composicao-pedido';
import { empacotarOrientacao } from './relatorio-composicao-orientacao';
import { ORIENTACAO_MAX } from './relatorio-composicao-regras';
import { anexosDoPaciente, anonimizarVencidos } from './lgpd';
import { renderizarRelatorioComposicao } from './relatorio-composicao-pdf';

// a varredura da anonimização (listarTenantsParaVarredura) só passa pelo tenant deste teste (molde do plano-pdf-job.test.ts)
vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});
const dataDir = process.env.DATA_DIR!;
const now = new Date('2026-12-14T15:00:00Z');

/** Um pg-boss de mentira (o app só usa findJobs e send): guarda os jobs e deixa o teste mudar o estado. */
function bossFalso() {
  const jobs: { id: string; name: string; data: DadosDoJobRelatorio; state: string; output: unknown; createdOn: Date; singletonKey?: string }[] = [];
  return {
    jobs,
    boss: {
      findJobs: vi.fn(async (name: string, o: { data?: Record<string, unknown> }) =>
        jobs.filter((j) => j.name === name && Object.entries(o.data ?? {}).every(([k, v]) => (j.data as unknown as Record<string, unknown>)[k] === v)),
      ),
      send: vi.fn(async (name: string, data: DadosDoJobRelatorio, o?: { singletonKey?: string }) => {
        if (o?.singletonKey && jobs.some((j) => j.singletonKey === o.singletonKey && j.state === 'created')) return null; // o throttle do pg-boss
        const id = randomUUID();
        jobs.push({ id, name, data, state: 'created', output: null, createdOn: new Date(Date.now() + jobs.length), singletonKey: o?.singletonKey });
        return id;
      }),
    } as never,
  };
}

async function avaliacao(T: TenantDeTeste, patientId: string, data: string, o: Partial<typeof anthropometry.$inferInsert> = {}) {
  const id = randomUUID();
  await withTenant(
    T.ctx,
    (tx) =>
      tx.insert(anthropometry).values({
        id, tenantId: T.tenantId, patientId, data, pesoKg: 70, alturaCm: 170, fase: 'adulto', metodoComposicao: 'bioimpedancia', percGordura: 30,
        bioimpedancia: { massa_magra_kg: 49, massa_gorda_kg: 21, agua_kg: 35.2, equipamento: 'Balança de teste' }, circunferencias: { cintura: 80, abdome: 90 }, ...o,
      }),
    app.db,
  );
  return id;
}
async function cenario(opcaoGordura = true) {
  const T = await novoTenant(app.db);
  await app.db.update(tenants).set({ crn: 'CRN-3 12345', mostrarPercGorduraPaciente: opcaoGordura }).where(eq(tenants.id, T.tenantId));
  const p = await novoPaciente(app.db, T.ctx);
  const a1 = await avaliacao(T, p.id, '2026-06-12', { pesoKg: 74, percGordura: 34.3, bioimpedancia: { massa_magra_kg: 48, massa_gorda_kg: 26 }, circunferencias: { cintura: 86 } });
  const a2 = await avaliacao(T, p.id, '2026-12-14');
  return { T, p, a1, a2 };
}
const job = (T: TenantDeTeste, p: { id: string }, avaliacaoId: string, extra: Partial<DadosDoJobRelatorio> = {}, deps: Partial<Parameters<typeof gerarRelatorioComposicao>[1]> = {}) =>
  gerarRelatorioComposicao({ tenantId: T.tenantId, patientId: p.id, avaliacaoId, incluirGordura: true, orientacaoArquivoId: null, ...extra }, { db: app.db, dataDir, now, ultimaTentativa: false, ...deps });

describe('fila do relatório de composição', () => {
  it('existe em QUEUES, com concluídos por 3 dias (o estado da tela é o do job)', () => {
    expect(FILA_DO_RELATORIO_DE_COMPOSICAO).toBe('relatorio-composicao-pdf');
    expect(QUEUES['relatorio-composicao-pdf']).toMatchObject({ retryLimit: 2, deleteAfterSeconds: 259_200 });
  });
});

describe('job do relatório (worker)', () => {
  it('gera o PDF de 3 folhas como avaliacao_laudo do paciente, com a marca, o % de gordura e a orientação', async () => {
    const { T, p, a2 } = await cenario();
    let pdf: Buffer | null = null;
    const guardada = await salvarArquivo(T.ctx, { tipo: 'avaliacao_laudo', conteudo: empacotarOrientacao('Volte em 30 dias.'), permitidos: ['pdf'], patientId: p.id }, { db: app.db, dataDir });
    const r = await job(T, p, a2, { orientacaoArquivoId: guardada.id }, { renderizar: async (d) => (pdf = await renderizarRelatorioComposicao(d)) });
    expect(r).toMatchObject({ estado: 'pronto' });
    expect(paginasDoPdf(pdf!)).toBe(3);
    const t = textoDoPdf(pdf!);
    for (const s of ['Debby Silva', 'CRN-3 12345', 'Ana Souza', '% de gordura', 'Volte em 30 dias.', 'Gerado em 14/12/2026', 'Balança de teste']) expect(t, s).toContain(s);
    const [f] = await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(and(eq(storedFiles.id, (r as { arquivoId: string }).arquivoId), eq(storedFiles.patientId, p.id))), app.db);
    expect(f).toMatchObject({ tipo: 'avaliacao_laudo', mime: 'application/pdf' });
    expect(existsSync(resolverCaminho(dataDir, f.caminho))).toBe(true);
    // a orientação guardada para o job sai ao terminar (texto de saúde não fica)
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.id, guardada.id)), app.db)).toHaveLength(0);
    expect(existsSync(resolverCaminho(dataDir, guardada.caminho))).toBe(false);
  });

  it('erro que o pg-boss repete NÃO apaga a orientação; na última tentativa apaga; orientação sumida: falhou', async () => {
    const { T, p, a2 } = await cenario();
    const guardada = await salvarArquivo(T.ctx, { tipo: 'avaliacao_laudo', conteudo: empacotarOrientacao('Texto'), permitidos: ['pdf'], patientId: p.id }, { db: app.db, dataDir });
    const quebra = async () => {
      throw new Error('x');
    };
    await expect(job(T, p, a2, { orientacaoArquivoId: guardada.id }, { renderizar: quebra })).rejects.toThrow();
    const existe = async () => (await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.id, guardada.id)), app.db)).length;
    expect(await existe()).toBe(1);
    expect(await job(T, p, a2, { orientacaoArquivoId: guardada.id }, { renderizar: quebra, ultimaTentativa: true })).toEqual({ estado: 'falhou' }); // na última tentativa o job devolve falhou (não relança)
    expect(await existe()).toBe(0);
    expect(await job(T, p, a2, { orientacaoArquivoId: randomUUID() })).toEqual({ estado: 'falhou' });
  });

  it('o % de gordura só sai com a marca E a opção do consultório (relida no worker)', async () => {
    const { T, p, a2 } = await cenario(false);
    let pdf: Buffer | null = null;
    await job(T, p, a2, { incluirGordura: true }, { renderizar: async (d) => (pdf = await renderizarRelatorioComposicao(d)) });
    expect(textoDoPdf(pdf!)).not.toContain('% de gordura');
  });

  it('paciente bloqueado, avaliação de outro paciente e tenant suspenso: ignorado, nada gravado', async () => {
    const { T, p, a2 } = await cenario();
    const outro = await novoPaciente(app.db, T.ctx);
    expect(await job(T, outro, a2)).toMatchObject({ estado: 'falhou' }); // a avaliação não é do paciente: sem dados
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, p.id)), app.db);
    expect(await job(T, p, a2)).toEqual({ estado: 'ignorado' });
    const arquivos = await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.patientId, p.id)), app.db);
    expect(arquivos).toHaveLength(0);
  });

  it('cota esgotada: falhou, sem repetir; erro comum repete (relança) e na última tentativa falha', async () => {
    const { T, p, a2 } = await cenario();
    await app.db.update(tenants).set({ armazenamentoBytes: COTA_BYTES }).where(eq(tenants.id, T.tenantId));
    expect(await job(T, p, a2)).toEqual({ estado: 'falhou' });
    await app.db.update(tenants).set({ armazenamentoBytes: 0 }).where(eq(tenants.id, T.tenantId));
    const quebra = async () => {
      throw new Error('boom com dado: Ana');
    };
    await expect(job(T, p, a2, {}, { renderizar: quebra })).rejects.toThrow();
    const aviso = vi.spyOn((await import('@/lib/logger')).logger, 'warn').mockImplementation(() => undefined);
    expect(await job(T, p, a2, {}, { renderizar: quebra, ultimaTentativa: true })).toEqual({ estado: 'falhou' });
    expect(JSON.stringify(aviso.mock.calls)).not.toMatch(/Ana|boom/); // nenhum dado de saúde no log
    aviso.mockRestore();
  });

  it('o PDF gerado é apagado pela rede de laudos sem dono (sem migration: tipo avaliacao_laudo)', async () => {
    const { T, p, a2 } = await cenario();
    const r = await job(T, p, a2);
    const { apagarLaudosSemDono } = await import('./avaliacao-arquivos');
    const f = async () => (await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.id, (r as { arquivoId: string }).arquivoId)), app.db)).length;
    expect(await f()).toBe(1);
    expect(await apagarLaudosSemDono({ tenantId: T.tenantId, role: 'worker' }, { db: app.db, dataDir, agora: new Date(now.getTime() + 2 * 24 * 3600_000) })).toBe(0);
    expect(await apagarLaudosSemDono({ tenantId: T.tenantId, role: 'worker' }, { db: app.db, dataDir, agora: new Date(Date.now() + 8 * 24 * 3600_000) })).toBe(1);
    expect(await f()).toBe(0);
    // e a anonimização do titular não deixa o arquivo para trás (a rede cobre; anexosDoPaciente não o conhece)
    expect(await withTenant(T.ctx, (tx) => anexosDoPaciente(tx, p.id), app.db)).toEqual([]);
  });
});

describe('anonimização do titular', () => {
  it('apaga os PDFs do relatório e as orientações guardadas na mesma etapa dos arquivos da avaliação (não deixa o nome do titular no disco)', async () => {
    const { T, p, a2 } = await cenario();
    const guardada = await salvarArquivo(T.ctx, { tipo: 'avaliacao_laudo', conteudo: empacotarOrientacao('Texto'), permitidos: ['pdf'], patientId: p.id }, { db: app.db, dataDir });
    const r = (await job(T, p, a2)) as { arquivoId: string };
    const [pdf] = await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.id, r.arquivoId)), app.db);
    expect(existsSync(resolverCaminho(dataDir, pdf.caminho))).toBe(true);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-01-01' }).where(eq(patients.id, p.id)), app.db);
    varreduraSo(T);
    await anonimizarVencidos(app.db, now, { dataDir });
    expect((await withTenant(T.ctx, (tx) => tx.select().from(patients).where(eq(patients.id, p.id)), app.db))[0].anonimizadoEm).not.toBeNull();
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.patientId, p.id)), app.db)).toHaveLength(0);
    expect(existsSync(resolverCaminho(dataDir, pdf.caminho))).toBe(false);
    expect(existsSync(resolverCaminho(dataDir, guardada.caminho))).toBe(false);
  });
});

describe('pedido, estado e download (app)', () => {
  it('enfileira o job com paciente e avaliação da URL, grava o `ler` da avaliação e não repete com job vivo', async () => {
    const { T, p, a2 } = await cenario();
    const { boss, jobs } = bossFalso();
    const r = await pedirRelatorioDeComposicao(T.ctx, p.id, a2, { incluirGordura: true, orientacao: '  Beba água  ' }, { db: app.db, boss });
    expect(r).toEqual({ ok: true, jaGerando: false });
    expect(jobs).toHaveLength(1);
    // o payload leva SÓ ids: a orientação fica num stored_files do paciente (RLS e anonimização), nunca no pg-boss
    expect(jobs[0].data).toEqual({ tenantId: T.tenantId, patientId: p.id, avaliacaoId: a2, incluirGordura: true, orientacaoArquivoId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(JSON.stringify(jobs[0])).not.toContain('Beba');
    const [guard] = await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.id, jobs[0].data.orientacaoArquivoId!)), app.db);
    expect(guard).toMatchObject({ tipo: 'avaliacao_laudo', patientId: p.id });
    expect(await pedirRelatorioDeComposicao(T.ctx, p.id, a2, { incluirGordura: true, orientacao: '' }, { db: app.db, boss })).toEqual({ ok: true, jaGerando: true });
    expect(jobs).toHaveLength(1);
    const lidas = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidade, 'antropometria'), eq(auditLog.entidadeId, a2))), app.db);
    expect(lidas.length).toBe(2); // cada pedido (inclusive o que achou o job vivo) é uma leitura auditada
    expect(await estadoDoRelatorioDeComposicao(T.ctx, p.id, a2, { db: app.db, boss })).toEqual({ estado: 'gerando', arquivoId: null });
  });

  it('pedidos simultâneos: o singletonKey do pg-boss segura o segundo (send devolve null) e o arquivo da orientação dele sai', async () => {
    const { T, p, a2 } = await cenario();
    const enviados: unknown[] = [];
    const boss = { findJobs: async () => [], send: vi.fn(async (_n: string, d: unknown, o: unknown) => (enviados.push(o), null)) } as never;
    expect(await pedirRelatorioDeComposicao(T.ctx, p.id, a2, { incluirGordura: false, orientacao: 'texto' }, { db: app.db, boss, dataDir })).toEqual({ ok: true, jaGerando: true });
    expect(enviados).toEqual([{ singletonKey: `${T.tenantId}:${a2}`, singletonSeconds: 30 }]);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.patientId, p.id)), app.db)).toHaveLength(0);
  });

  it('a opção do consultório desligada tira o % já no pedido', async () => {
    const { T, p, a2 } = await cenario(false);
    const { boss, jobs } = bossFalso();
    await pedirRelatorioDeComposicao(T.ctx, p.id, a2, { incluirGordura: true, orientacao: null }, { db: app.db, boss });
    expect(jobs[0].data.incluirGordura).toBe(false);
  });

  it('recusa: orientação acima de 1500, sem dados, outro paciente, bloqueado, sessão que não é nutri', async () => {
    const { T, p, a2 } = await cenario();
    const { boss, jobs } = bossFalso();
    const d = { db: app.db, boss };
    expect(await pedirRelatorioDeComposicao(T.ctx, p.id, a2, { incluirGordura: false, orientacao: 'a'.repeat(ORIENTACAO_MAX + 1) }, d)).toMatchObject({ ok: false, motivo: 'orientacao' });
    const vazia = await avaliacao(T, p.id, '2026-12-15', { metodoComposicao: 'nenhum', percGordura: null, bioimpedancia: {}, circunferencias: {} });
    expect(await pedirRelatorioDeComposicao(T.ctx, p.id, vazia, { incluirGordura: false, orientacao: null }, d)).toMatchObject({ ok: false, motivo: 'sem_dados' });
    const outro = await novoPaciente(app.db, T.ctx);
    expect(await pedirRelatorioDeComposicao(T.ctx, outro.id, a2, { incluirGordura: false, orientacao: null }, d)).toMatchObject({ ok: false, motivo: 'nao_encontrado' });
    expect(await pedirRelatorioDeComposicao(T.ctx, 'x', a2, { incluirGordura: false, orientacao: null }, d)).toMatchObject({ ok: false, motivo: 'nao_encontrado' });
    const T2 = await novoTenant(app.db);
    await expect(pedirRelatorioDeComposicao(T2.ctx, p.id, a2, { incluirGordura: false, orientacao: null }, d)).rejects.toThrow('Paciente não encontrado'); // outro consultório: a RLS esconde o paciente (a action responde 404)
    await expect(pedirRelatorioDeComposicao({ ...T.ctx, role: 'worker' }, p.id, a2, { incluirGordura: false, orientacao: null }, d)).rejects.toThrow();
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, p.id)), app.db);
    await expect(pedirRelatorioDeComposicao(T.ctx, p.id, a2, { incluirGordura: false, orientacao: null }, d)).rejects.toThrow();
    expect(jobs).toHaveLength(0);
  });

  it('pronto: o download dá a URL assinada e grava o `ler`; outro paciente, outra avaliação e outro consultório não baixam', async () => {
    const { T, p, a1, a2 } = await cenario();
    const { boss, jobs } = bossFalso();
    await pedirRelatorioDeComposicao(T.ctx, p.id, a2, { incluirGordura: true, orientacao: null }, { db: app.db, boss });
    const feito = await job(T, p, a2);
    jobs[0].state = 'completed';
    jobs[0].output = feito;
    const d = { db: app.db, boss };
    expect(await estadoDoRelatorioDeComposicao(T.ctx, p.id, a2, d)).toMatchObject({ estado: 'pronto' });
    const antes = (await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidadeId, a2))), app.db)).length;
    const url = await urlDoRelatorioDeComposicao(T.ctx, p.id, a2, d);
    expect(url).toMatch(/\/api\/arquivos\?/);
    expect((await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidadeId, a2))), app.db)).length).toBe(antes + 1);
    expect(await urlDoRelatorioDeComposicao(T.ctx, p.id, a1, d)).toBeNull();
    const outro = await novoPaciente(app.db, T.ctx);
    expect(await urlDoRelatorioDeComposicao(T.ctx, outro.id, a2, d)).toBeNull();
    const T2 = await novoTenant(app.db);
    expect(await urlDoRelatorioDeComposicao(T2.ctx, p.id, a2, d)).toBeNull();
  });

  it('job falhou ou arquivo apagado: "falhou" e "nenhum"', async () => {
    const { T, p, a2 } = await cenario();
    const { boss, jobs } = bossFalso();
    await pedirRelatorioDeComposicao(T.ctx, p.id, a2, { incluirGordura: false, orientacao: null }, { db: app.db, boss });
    jobs[0].state = 'failed';
    expect(await estadoDoRelatorioDeComposicao(T.ctx, p.id, a2, { db: app.db, boss })).toEqual({ estado: 'falhou', arquivoId: null });
    jobs[0].state = 'completed';
    jobs[0].output = { estado: 'pronto', arquivoId: randomUUID() };
    expect(await estadoDoRelatorioDeComposicao(T.ctx, p.id, a2, { db: app.db, boss })).toEqual({ estado: 'nenhum', arquivoId: null });
  });
});
