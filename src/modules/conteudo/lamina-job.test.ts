import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { laminaDe, larga, valoresNoLimite } from '../../../test/laminas';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { paginasDoPdf, textoDoPdf } from '../../../test/pdf';
import { closeDb } from '@/db/client';
import { contents, storedFiles, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { FILA_DA_LAMINA, QUEUES } from '@/jobs/queues';
import { COTA_BYTES, resolverCaminho } from '@/modules/plataforma/armazenamento';
import { trocarPdf } from './arquivos';
import { gerarLamina } from './lamina-job';
import { modeloPorId, MSG_LAMINA, valoresPadrao } from './lamina-modelos';
import { estadoDaLamina, lerLamina, pedirLamina, type DadosDoJobLamina } from './lamina-pedido';

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});
const dataDir = process.env.DATA_DIR!;

/** Um pg-boss de mentira (o app só usa findJobs e send): guarda os jobs e deixa o teste mudar o estado. */
function bossFalso() {
  const jobs: { id: string; name: string; data: DadosDoJobLamina; state: string; output: unknown; createdOn: Date; opcoes?: unknown }[] = [];
  return {
    jobs,
    boss: {
      findJobs: vi.fn(async (name: string, o: { data?: Record<string, unknown> }) =>
        jobs.filter((j) => j.name === name && Object.entries(o.data ?? {}).every(([k, v]) => (j.data as unknown as Record<string, unknown>)[k] === v)),
      ),
      send: vi.fn(async (name: string, data: DadosDoJobLamina, opcoes?: unknown) => {
        const id = randomUUID();
        jobs.push({ id, name, data, state: 'created', output: null, createdOn: new Date(Date.now() + jobs.length), opcoes });
        return id;
      }),
    } as never,
  };
}

const trocas = modeloPorId('trocas')!;
const blocosDe = (m = trocas) => ({ blocos: valoresPadrao(m) });
async function rascunho(T: TenantDeTeste, o: Partial<typeof contents.$inferInsert> = {}) {
  const [c] = await withTenant(T.ctx, (tx) => tx.insert(contents).values({ tenantId: T.tenantId, tipo: 'orientacao', titulo: 'Lâmina', visibilidade: 'todos', ...o }).returning(), app.db);
  return c.id;
}
const job = (T: TenantDeTeste, contentId: string, extra: Partial<DadosDoJobLamina> = {}, deps: Partial<Parameters<typeof gerarLamina>[1]> = {}) =>
  gerarLamina({ tenantId: T.tenantId, contentId, lamina: laminaDe(trocas), ...extra }, { db: app.db, dataDir, ultimaTentativa: false, ...deps });
const conteudo = async (T: TenantDeTeste, id: string) => (await withTenant(T.ctx, (tx) => tx.select().from(contents).where(eq(contents.id, id)), app.db))[0];

describe('fila da lâmina', () => {
  it('existe em QUEUES, com nova tentativa e concluídos por 1 dia (o estado da tela é o do job)', () => {
    expect(FILA_DA_LAMINA).toBe('lamina-pdf');
    expect(QUEUES['lamina-pdf']).toMatchObject({ retryLimit: 2, expireInSeconds: 120, deleteAfterSeconds: 86_400 });
    const worker = readFileSync('src/worker/index.ts', 'utf8');
    expect(worker).toMatch(/work\('lamina-pdf',[\s\S]{0,200}gerarLamina\(/);
  });
});

describe('job da lâmina (worker)', () => {
  it('pronto: o PDF de 1 folha vira o PDF da orientação (orientacao_pdf, ponteiro em contents), com a marca do consultório', async () => {
    const T = await novoTenant(app.db);
    await app.db.update(tenants).set({ crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva', corPrimaria: '#2c3e91' }).where(eq(tenants.id, T.tenantId));
    const id = await rascunho(T);
    expect(await job(T, id)).toEqual({ estado: 'pronto' });
    const c = await conteudo(T, id);
    expect(c.pdfPath).toBeTruthy();
    expect(c.status).toBe('rascunho');
    const [f] = await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.caminho, c.pdfPath!)), app.db);
    expect(f).toMatchObject({ tipo: 'orientacao_pdf', mime: 'application/pdf', patientId: null });
    const pdf = readFileSync(resolverCaminho(dataDir, f.caminho));
    expect(paginasDoPdf(pdf)).toBe(1);
    const t = textoDoPdf(pdf).replace(/\s+/g, ' ');
    for (const s of ['Debby Silva', 'Débora Silva', 'CRN-3 12345', 'Trocas que ajudam no dia a dia', 'não substituem a orientação individual']) expect(t, s).toContain(s);
  });

  it('não coube nem na letra mínima: "nao_coube", nada gravado (o conteúdo segue sem PDF)', async () => {
    const T = await novoTenant(app.db);
    const id = await rascunho(T);
    const m = modeloPorId('orientacao-geral')!;
    expect(await job(T, id, { lamina: laminaDe(m, valoresNoLimite(m, larga)) })).toEqual({ estado: 'nao_coube' });
    expect((await conteudo(T, id)).pdfPath).toBeNull();
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles), app.db)).toHaveLength(0);
  });

  it('ignorado: conteúdo apagado, de outro tipo, que já ganhou um PDF (o da nutricionista fica) ou de consultório suspenso', async () => {
    const T = await novoTenant(app.db);
    expect(await job(T, randomUUID())).toEqual({ estado: 'ignorado' });
    expect(await job(T, await rascunho(T, { tipo: 'receita' }))).toEqual({ estado: 'ignorado' });
    const comPdf = await rascunho(T);
    const dela = await trocarPdf(T.ctx, comPdf, Buffer.from('%PDF-1.4\n%%EOF\n'), { db: app.db, dataDir });
    expect(await job(T, comPdf)).toEqual({ estado: 'ignorado' });
    expect((await conteudo(T, comPdf)).pdfPath).toBe(dela);
    // a corrida: o PDF dela chega entre a leitura do job e a gravação → a gravação desiste com a linha travada
    const corrida = await rascunho(T);
    const r = await job(T, corrida, {}, {
      renderizar: async (d) => {
        await trocarPdf(T.ctx, corrida, Buffer.from('%PDF-1.4\n%%EOF\n'), { db: app.db, dataDir });
        return (await import('./lamina-pdf')).renderizarLamina(d);
      },
    });
    expect(r).toEqual({ estado: 'ignorado' });
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'orientacao_pdf')), app.db)).toHaveLength(2);
    const T2 = await novoTenant(app.db);
    const suspenso = await rascunho(T2);
    await app.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, T2.tenantId));
    expect(await job(T2, suspenso)).toEqual({ estado: 'ignorado' });
    // conteúdo de OUTRO consultório: a RLS do worker (tenant do payload) não o acha
    expect(await job(T2, comPdf)).toEqual({ estado: 'ignorado' });
  });

  it('payload inválido: "falhou" (validado de novo no worker)', async () => {
    const T = await novoTenant(app.db);
    const id = await rascunho(T);
    expect(await job(T, id, { lamina: { modelo: 'outro', titulo: 'x', blocos: [] } as never })).toEqual({ estado: 'falhou' });
    expect(await job(T, id, { lamina: { modelo: 'trocas', titulo: 'x', blocos: [{ id: 'titulo', tipo: 'titulo', valor: { texto: 'a'.repeat(81) } }] } })).toEqual({ estado: 'falhou' });
  });

  it('cota esgotada: "cota", sem repetir; erro comum relança e, na última tentativa, "falhou" sem texto no log', async () => {
    const T = await novoTenant(app.db);
    const id = await rascunho(T);
    await app.db.update(tenants).set({ armazenamentoBytes: COTA_BYTES }).where(eq(tenants.id, T.tenantId));
    expect(await job(T, id)).toEqual({ estado: 'cota' });
    await app.db.update(tenants).set({ armazenamentoBytes: 0 }).where(eq(tenants.id, T.tenantId));
    const quebra = async () => {
      throw new Error('boom com o texto Refrigerante');
    };
    await expect(job(T, id, {}, { renderizar: quebra })).rejects.toThrow();
    const aviso = vi.spyOn((await import('@/lib/logger')).logger, 'warn').mockImplementation(() => undefined);
    expect(await job(T, id, {}, { renderizar: quebra, ultimaTentativa: true })).toEqual({ estado: 'falhou' });
    expect(JSON.stringify(aviso.mock.calls)).not.toMatch(/Refrigerante|boom/);
    aviso.mockRestore();
  });
});

describe('pedido e estado (app)', () => {
  it('cria a orientação em RASCUNHO com o título e o resumo da lâmina e enfileira o texto validado', async () => {
    const T = await novoTenant(app.db);
    const { boss, jobs } = bossFalso();
    const r = await pedirLamina(T.ctx, 'trocas', blocosDe(), {}, { db: app.db, boss });
    expect(r).toEqual({ ok: true, contentId: expect.stringMatching(/^[0-9a-f-]{36}$/), jaGerando: false });
    const c = await conteudo(T, (r as { contentId: string }).contentId);
    expect(c).toMatchObject({ tipo: 'orientacao', status: 'rascunho', titulo: 'Trocas que ajudam no dia a dia', resumo: 'Ideias de substituições simples para experimentar.', visibilidade: 'todos', pdfPath: null, corpoMd: '' });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].name).toBe('lamina-pdf');
    expect(jobs[0].data).toEqual({ tenantId: T.tenantId, contentId: c.id, lamina: laminaDe(trocas) });
    expect(await estadoDaLamina(T.ctx, c.id, { db: app.db, boss })).toBe('gerando');
  });

  it('inválido: os erros por campo, nada criado nem enfileirado; modelo desconhecido; sessão que não é nutri (recepção) recusada', async () => {
    const T = await novoTenant(app.db);
    const { boss, jobs } = bossFalso();
    const v = valoresPadrao(trocas) as Record<string, { texto: string }>;
    v.titulo.texto = 'x'.repeat(81);
    expect(await pedirLamina(T.ctx, 'trocas', { blocos: v }, {}, { db: app.db, boss })).toEqual({ ok: false, erros: { titulo: 'Use no máximo 80 caracteres.' } });
    expect(await pedirLamina(T.ctx, 'nao-existe', blocosDe(), {}, { db: app.db, boss })).toEqual({ ok: false, erros: { geral: MSG_LAMINA.naoEncontrado } });
    await expect(pedirLamina({ ...T.ctx, role: 'recepcao' }, 'trocas', blocosDe(), {}, { db: app.db, boss })).rejects.toThrow('só a sessão nutri');
    await expect(estadoDaLamina({ ...T.ctx, role: 'recepcao' }, randomUUID(), { db: app.db, boss })).rejects.toThrow('só a sessão nutri');
    expect(jobs).toHaveLength(0);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(contents), app.db)).toHaveLength(0);
  });

  it('a fila caiu: o rascunho recém-criado sai (não sobra vazio na biblioteca) e o erro sobe', async () => {
    const T = await novoTenant(app.db);
    const boss = { findJobs: async () => [], send: async () => Promise.reject(new Error('fila fora')) } as never;
    await expect(pedirLamina(T.ctx, 'trocas', blocosDe(), {}, { db: app.db, boss })).rejects.toThrow('fila fora');
    expect(await withTenant(T.ctx, (tx) => tx.select().from(contents), app.db)).toHaveLength(0);
  });

  it('gerar de novo depois de "não coube": reaproveita o rascunho sem PDF (título novo); publicado, com PDF ou de outro consultório → conteúdo novo', async () => {
    const T = await novoTenant(app.db);
    const { boss, jobs } = bossFalso();
    const d = { db: app.db, boss };
    const r1 = (await pedirLamina(T.ctx, 'trocas', blocosDe(), {}, d)) as { contentId: string };
    expect(await pedirLamina(T.ctx, 'trocas', blocosDe(), { reaproveitar: r1.contentId }, d)).toEqual({ ok: true, contentId: r1.contentId, jaGerando: true }); // job vivo: sem outro
    jobs[0].state = 'completed';
    jobs[0].output = { estado: 'nao_coube' };
    expect(await estadoDaLamina(T.ctx, r1.contentId, d)).toBe('nao_coube');
    const v = valoresPadrao(trocas) as Record<string, { texto: string }>;
    v.titulo.texto = 'Trocas, versão curta';
    expect(await pedirLamina(T.ctx, 'trocas', { blocos: v }, { reaproveitar: r1.contentId }, d)).toEqual({ ok: true, contentId: r1.contentId, jaGerando: false });
    expect((await conteudo(T, r1.contentId)).titulo).toBe('Trocas, versão curta');
    expect(jobs).toHaveLength(2);
    const publicado = await rascunho(T, { status: 'publicado', corpoMd: 'texto', publicadoEm: new Date() });
    const r2 = (await pedirLamina(T.ctx, 'trocas', blocosDe(), { reaproveitar: publicado }, d)) as { contentId: string };
    expect(r2.contentId).not.toBe(publicado);
    expect((await conteudo(T, publicado)).titulo).toBe('Lâmina');
    const T2 = await novoTenant(app.db);
    const r3 = (await pedirLamina(T2.ctx, 'trocas', blocosDe(), { reaproveitar: r1.contentId }, d)) as { contentId: string };
    expect(r3.contentId).not.toBe(r1.contentId);
    expect((await conteudo(T, r1.contentId)).titulo).toBe('Trocas, versão curta');
    expect((await pedirLamina(T.ctx, 'trocas', blocosDe(), { reaproveitar: 'lixo' }, d)) as { contentId: string }).not.toMatchObject({ contentId: r1.contentId });
  });

  it('estado: pronto só com o PDF no conteúdo; falhou (job falho), cota, ignorado → nenhum; outro consultório não vê o job', async () => {
    const T = await novoTenant(app.db);
    const { boss, jobs } = bossFalso();
    const d = { db: app.db, boss };
    const r = (await pedirLamina(T.ctx, 'trocas', blocosDe(), {}, d)) as { contentId: string };
    jobs[0].state = 'completed';
    jobs[0].output = await job(T, r.contentId);
    expect(jobs[0].output).toEqual({ estado: 'pronto' });
    expect(await estadoDaLamina(T.ctx, r.contentId, d)).toBe('pronto');
    const T2 = await novoTenant(app.db);
    expect(await estadoDaLamina(T2.ctx, r.contentId, d)).toBe('nenhum');
    // sem o PDF (a nutricionista o removeu): o desfecho do job decide
    const { removerPdf } = await import('./arquivos');
    await removerPdf(T.ctx, r.contentId, { db: app.db, dataDir });
    expect(await estadoDaLamina(T.ctx, r.contentId, d)).toBe('nenhum'); // "pronto" sem o PDF
    jobs[0].output = { estado: 'cota' };
    expect(await estadoDaLamina(T.ctx, r.contentId, d)).toBe('cota');
    jobs[0].output = { estado: 'ignorado' };
    expect(await estadoDaLamina(T.ctx, r.contentId, d)).toBe('nenhum');
    jobs[0].state = 'failed';
    expect(await estadoDaLamina(T.ctx, r.contentId, d)).toBe('falhou');
    expect(await estadoDaLamina(T.ctx, 'x', d)).toBe('nenhum');
    expect(existsSync(dataDir)).toBe(true);
  });

  it('com o PDF no conteúdo, "pronto" antes do desfecho do job (o 2º envio do mesmo rascunho termina ignorado); o modelo vem do payload', async () => {
    const T = await novoTenant(app.db);
    const { boss, jobs } = bossFalso();
    const d = { db: app.db, boss };
    const r = (await pedirLamina(T.ctx, 'trocas', blocosDe(), {}, d)) as { contentId: string };
    expect(await lerLamina(T.ctx, r.contentId, d)).toEqual({ estado: 'gerando', modelo: 'trocas' });
    expect(await job(T, r.contentId)).toEqual({ estado: 'pronto' });
    expect(await job(T, r.contentId)).toEqual({ estado: 'ignorado' }); // o 2º job: o PDF já entrou
    jobs[0].state = 'completed';
    jobs[0].output = { estado: 'ignorado' };
    expect(await lerLamina(T.ctx, r.contentId, d)).toEqual({ estado: 'pronto', modelo: 'trocas' });
    jobs[0].state = 'failed';
    expect(await estadoDaLamina(T.ctx, r.contentId, d)).toBe('pronto');
    // sem PDF e recusado: a recusa com o modelo (a página do conteúdo oferece voltar a ele)
    const r2 = (await pedirLamina(T.ctx, 'hidratacao', { blocos: valoresPadrao(modeloPorId('hidratacao')!) }, {}, d)) as { contentId: string };
    jobs[1].state = 'completed';
    jobs[1].output = { estado: 'nao_coube' };
    expect(await lerLamina(T.ctx, r2.contentId, d)).toEqual({ estado: 'nao_coube', modelo: 'hidratacao' });
  });
});
