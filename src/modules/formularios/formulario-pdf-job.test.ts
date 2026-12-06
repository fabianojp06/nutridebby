import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { textoDoPdf } from '../../../test/pdf';
import { varreduraSo } from '../../../test/varredura';
import { closeDb } from '@/db/client';
import { anamnesisTemplates, formulariosImpressao, storedFiles, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import { logger } from '@/lib/logger';
import { arquivarModelo, salvarModelo } from '@/modules/pacientes/anamnese';
import { COTA_BYTES, resolverCaminho, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { renderizarFormulario } from './formulario-pdf';
import { expirarFormulariosPendentes, gerarFormularioPdf, limparFormulariosOrfaos } from './formulario-pdf-job';
import { pedirFormulario } from './formularios';

// as varreduras (expirar e limpar) só passam pelos tenants deste arquivo (SUS-105)
vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});

/** Plano 29 (RN-623, RN-627, TN-D40): geração, troca do PDF, expiração e limpeza. */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});
afterEach(() => vi.restoreAllMocks());
const dataDir = process.env.DATA_DIR!;
const NOME_DO_MODELO = 'Modelo Secreto Zeta';

let n = 0;
/** PDF falso, diferente a cada chamada (o tamanho muda: a cota confere de verdade). */
const pdfFalso = async () => Buffer.from(`%PDF-1.4 formulario ${++n} ${'x'.repeat(n % 7)}`);
const worker = (T: TenantDeTeste): TenantContext => ({ tenantId: T.tenantId, role: 'worker' });
const pergunta = (rotulo: string) => ({ tipo: 'texto_curto', rotulo, obrigatoria: false });
const novoModelo = (T: TenantDeTeste, perguntas = [pergunta('Queixa principal')]) => salvarModelo(T.ctx, null, { nome: NOME_DO_MODELO, perguntas }, app.db);
const editar = (T: TenantDeTeste, id: string, rotulo: string) => salvarModelo(T.ctx, id, { nome: NOME_DO_MODELO, perguntas: [pergunta(rotulo)] }, app.db);
const pedir = async (T: TenantDeTeste, modeloId: string | null) =>
  (await pedirFormulario(T.ctx, { tipo: modeloId ? 'anamnese' : 'avaliacao_fisica', modeloId }, { db: app.db, boss: await getBoss() })).formularioId;
const gerar = (T: TenantDeTeste, formularioId: string, extra: Partial<Parameters<typeof gerarFormularioPdf>[1]> = {}) =>
  gerarFormularioPdf({ tenantId: T.tenantId, formularioId }, { db: app.db, dataDir, ultimaTentativa: false, renderizar: pdfFalso, ...extra });
const linha = async (T: TenantDeTeste, id: string) =>
  (await withTenant(worker(T), (tx) => tx.select().from(formulariosImpressao).where(eq(formulariosImpressao.id, id)), app.db))[0];
const arquivos = (T: TenantDeTeste) => withTenant(worker(T), (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'formulario_pdf')), app.db);
const noDisco = (T: TenantDeTeste) => {
  const pasta = path.join(dataDir, T.tenantId, 'formulario_pdf');
  return existsSync(pasta) ? readdirSync(pasta) : [];
};
const cota = async (T: TenantDeTeste) => (await owner.db.select({ b: tenants.armazenamentoBytes }).from(tenants).where(eq(tenants.id, T.tenantId)))[0].b;
const expirarSo = (agora: Date, ...ts: TenantDeTeste[]) => {
  varreduraSo(...ts);
  return expirarFormulariosPendentes(app.db, agora);
};
const limparSo = (agora: Date, ...ts: TenantDeTeste[]) => {
  varreduraSo(...ts);
  return limparFormulariosOrfaos(app.db, agora, { dataDir });
};
/** Um `formulario_pdf` sem linha apontando (sobra de uma troca interrompida). */
const orfao = async (T: TenantDeTeste) => (await salvarArquivo(worker(T), { tipo: 'formulario_pdf', conteudo: await pdfFalso(), permitidos: ['pdf'] }, { db: app.db, dataDir })).caminho;
const logs = () => [vi.spyOn(logger, 'info'), vi.spyOn(logger, 'warn'), vi.spyOn(logger, 'error')];
const semNomeNoLog = (espias: ReturnType<typeof logs>) => {
  for (const e of espias) expect(JSON.stringify(e.mock.calls)).not.toContain('Zeta');
};

describe('gerarFormularioPdf (RN-623)', () => {
  it('gera e grava pronto: ponteiro, gerado_em, stored_files sem dono e o arquivo no disco', async () => {
    const T = await novoTenant(app.db);
    const id = await pedir(T, await novoModelo(T));
    await gerar(T, id);
    const l = await linha(T, id);
    expect(l).toMatchObject({ status: 'pronto' });
    expect(l.pdfPath).toMatch(new RegExp(`^${T.tenantId}/formulario_pdf/[0-9a-f-]{36}\\.pdf$`));
    expect(l.geradoEm).toBeInstanceOf(Date);
    const [a] = await arquivos(T);
    expect(a).toMatchObject({ caminho: l.pdfPath, patientId: null, mime: 'application/pdf' });
    expect(existsSync(resolverCaminho(dataDir, l.pdfPath!))).toBe(true);
    expect(await cota(T)).toBe(a.bytes);
    // de novo, já pronto: nada muda
    await gerar(T, id);
    expect((await linha(T, id)).pdfPath).toBe(l.pdfPath);
    expect(await arquivos(T)).toHaveLength(1);
  });

  it('TN-D40: duas gerações seguidas (modelo editado entre elas) terminam em menos de 5 s cada, com um arquivo só no banco e no disco e a cota de um arquivo', async () => {
    const T = await novoTenant(app.db);
    const m = await novoModelo(T);
    const id = await pedir(T, m);
    let t0 = Date.now();
    await gerar(T, id);
    expect(Date.now() - t0).toBeLessThan(5_000);
    const primeiro = (await linha(T, id)).pdfPath!;
    await editar(T, m, 'Mudou');
    expect(await pedir(T, m)).toBe(id);
    t0 = Date.now();
    await gerar(T, id);
    expect(Date.now() - t0).toBeLessThan(5_000);
    const l = await linha(T, id);
    expect(l.status).toBe('pronto');
    expect(l.pdfPath).not.toBe(primeiro);
    const fs = await arquivos(T);
    expect(fs.map((f) => f.caminho)).toEqual([l.pdfPath]);
    expect(noDisco(T)).toEqual([path.basename(l.pdfPath!)]);
    expect(await cota(T)).toBe(fs[0].bytes);
  }, 15_000);

  it('a chave muda durante a renderização: nada gravado e o arquivo novo apagado (nem .tmp)', async () => {
    const T = await novoTenant(app.db);
    const m = await novoModelo(T);
    const id = await pedir(T, m);
    await gerar(T, id);
    const antes = await linha(T, id);
    await editar(T, m, 'Mudou');
    await pedir(T, m);
    const chaveDoPedido = (await linha(T, id)).chave;
    await gerar(T, id, {
      renderizar: async () => {
        await editar(T, m, 'Mudou de novo');
        await pedir(T, m); // novo pedido, com outra chave, enquanto o job renderiza
        return pdfFalso();
      },
    });
    const l = await linha(T, id);
    expect(l.status).toBe('pendente');
    expect(l.chave).not.toBe(chaveDoPedido);
    expect(l.pdfPath).toBe(antes.pdfPath);
    expect((await arquivos(T)).map((f) => f.caminho)).toEqual([antes.pdfPath]);
    expect(noDisco(T)).toEqual([path.basename(antes.pdfPath!)]);
  });

  it('o ponteiro trocado entre a primeira leitura e o registrar: o arquivo do meio sai junto (e o primeiro também)', async () => {
    const T = await novoTenant(app.db);
    const m = await novoModelo(T);
    const id = await pedir(T, m);
    await gerar(T, id);
    const primeiro = (await linha(T, id)).pdfPath!;
    await editar(T, m, 'Mudou');
    await pedir(T, m);
    let doMeio = '';
    await gerar(T, id, {
      renderizar: async () => {
        // outra execução do mesmo job (pg-boss relança o expirado) troca o ponteiro e não apaga o anterior
        doMeio = (
          await salvarArquivo(
            worker(T),
            {
              tipo: 'formulario_pdf', conteudo: await pdfFalso(), permitidos: ['pdf'],
              registrar: async (tx, a) => void (await tx.update(formulariosImpressao).set({ pdfPath: a.caminho }).where(eq(formulariosImpressao.id, id))),
            },
            { db: app.db, dataDir },
          )
        ).caminho;
        return pdfFalso();
      },
    });
    const l = await linha(T, id);
    expect(l.status).toBe('pronto');
    expect([primeiro, doMeio]).not.toContain(l.pdfPath);
    expect((await arquivos(T)).map((f) => f.caminho)).toEqual([l.pdfPath]);
    expect(noDisco(T)).toEqual([path.basename(l.pdfPath!)]);
    expect(await cota(T)).toBe((await arquivos(T))[0].bytes);
  });

  it('cota esgotada → sem_cota; pedido novo depois disso volta a pendente', async () => {
    const T = await novoTenant(app.db);
    const id = await pedir(T, null);
    await owner.db.update(tenants).set({ armazenamentoBytes: COTA_BYTES }).where(eq(tenants.id, T.tenantId));
    const espias = logs();
    await gerar(T, id);
    expect(await linha(T, id)).toMatchObject({ status: 'sem_cota', pdfPath: null });
    expect(await arquivos(T)).toEqual([]);
    expect(noDisco(T)).toEqual([]);
    semNomeNoLog(espias);
    await owner.db.update(tenants).set({ armazenamentoBytes: 0 }).where(eq(tenants.id, T.tenantId));
    expect(await pedir(T, null)).toBe(id);
    expect((await linha(T, id)).status).toBe('pendente');
  });

  it('erro na renderização: relança antes da última tentativa (pendente); na última → falhou, sem o nome do modelo no log', async () => {
    const T = await novoTenant(app.db);
    const id = await pedir(T, await novoModelo(T));
    const espias = logs();
    const quebra = async (): Promise<Buffer> => {
      throw new Error(`falhou ao desenhar ${NOME_DO_MODELO}`);
    };
    await expect(gerar(T, id, { renderizar: quebra })).rejects.toThrow();
    expect((await linha(T, id)).status).toBe('pendente');
    await gerar(T, id, { renderizar: quebra, ultimaTentativa: true });
    expect(await linha(T, id)).toMatchObject({ status: 'falhou', pdfPath: null });
    semNomeNoLog(espias);
  });

  it('modelo arquivado depois do pedido: falhou, sem gerar', async () => {
    const T = await novoTenant(app.db);
    const m = await novoModelo(T);
    const id = await pedir(T, m);
    await arquivarModelo(T.ctx, m, app.db);
    const r = vi.fn(pdfFalso);
    await gerar(T, id, { renderizar: r });
    expect(r).not.toHaveBeenCalled();
    expect((await linha(T, id)).status).toBe('falhou');
  });

  it('formulário de outro tenant ou inexistente: nada acontece', async () => {
    const T = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const id = await pedir(T, null);
    const r = vi.fn(pdfFalso);
    await gerarFormularioPdf({ tenantId: B.tenantId, formularioId: id }, { db: app.db, dataDir, ultimaTentativa: true, renderizar: r });
    await gerarFormularioPdf({ tenantId: T.tenantId, formularioId: randomUUID() }, { db: app.db, dataDir, ultimaTentativa: true, renderizar: r });
    expect(r).not.toHaveBeenCalled();
    expect((await linha(T, id)).status).toBe('pendente');
  });

  it('RNF-602: o PDF de um modelo de 100 perguntas fica pronto em menos de 30 s (renderizador de verdade)', async () => {
    const T = await novoTenant(app.db);
    const tipos = ['texto_curto', 'texto_longo', 'numero', 'sim_nao', 'escolha_unica', 'multipla_escolha', 'data'] as const;
    const perguntas = Array.from({ length: 100 }, (_, i) => ({
      tipo: tipos[i % tipos.length], rotulo: `Pergunta ${i + 1}`, obrigatoria: i % 3 === 0, unidade: 'kg', opcoes: ['Opção A', 'Opção B', 'Opção C'],
    }));
    const id = await pedir(T, await novoModelo(T, perguntas));
    const t0 = Date.now();
    await gerar(T, id, { renderizar: renderizarFormulario });
    const ms = Date.now() - t0;
    expect(ms).toBeLessThan(30_000);
    const l = await linha(T, id);
    expect(l.status).toBe('pronto');
    const { readFile } = await import('node:fs/promises');
    expect(textoDoPdf(await readFile(resolverCaminho(dataDir, l.pdfPath!)))).toContain('Pergunta 100');
    console.info(`[RNF-602] PDF de 100 perguntas em ${ms} ms`);
  }, 60_000);
});

describe('expirarFormulariosPendentes (RN-623)', () => {
  it('pendente há mais de 30 min → falhou, nos dois tenants; mais novo fica', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const a = await pedir(A, null);
    const b = await pedir(B, null);
    const recente = await pedir(A, await novoModelo(A));
    await owner.db.update(formulariosImpressao).set({ pedidoEm: sql`now() - interval '31 minutes'` }).where(sql`${formulariosImpressao.id} in (${a}, ${b})`);
    await owner.db.update(formulariosImpressao).set({ pedidoEm: sql`now() - interval '29 minutes'` }).where(eq(formulariosImpressao.id, recente));
    expect(await expirarSo(new Date(), A, B)).toBe(2);
    expect((await linha(A, a)).status).toBe('falhou');
    expect((await linha(B, b)).status).toBe('falhou');
    expect((await linha(A, recente)).status).toBe('pendente');
  });

  it('um tenant com erro não para os outros', async () => {
    const A = await novoTenant(app.db);
    const a = await pedir(A, null);
    await owner.db.update(formulariosImpressao).set({ pedidoEm: sql`now() - interval '31 minutes'` }).where(eq(formulariosImpressao.id, a));
    varreduraSo({ id: 'nao-e-uuid', fuso: 'America/Sao_Paulo' }, A);
    expect(await expirarFormulariosPendentes(app.db, new Date())).toBe(1);
  });
});

describe('limparFormulariosOrfaos (RN-627)', () => {
  it('linha pronto de modelo arquivado há 31 dias sai com o PDF (sem 23514); a de 29 dias fica; nos dois tenants', async () => {
    const agora = new Date();
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const velhos: { T: TenantDeTeste; id: string; m: string }[] = [];
    for (const T of [A, B]) {
      const m = await novoModelo(T);
      const id = await pedir(T, m);
      await gerar(T, id);
      await arquivarModelo(T.ctx, m, app.db);
      await owner.db.update(anamnesisTemplates).set({ arquivadoEm: sql`now() - interval '31 days'` }).where(eq(anamnesisTemplates.id, m));
      velhos.push({ T, id, m });
    }
    const m2 = await novoModelo(A);
    const novo = await pedir(A, m2);
    await gerar(A, novo);
    await arquivarModelo(A.ctx, m2, app.db);
    await owner.db.update(anamnesisTemplates).set({ arquivadoEm: sql`now() - interval '29 days'` }).where(eq(anamnesisTemplates.id, m2));
    const pdfNovo = (await linha(A, novo)).pdfPath;

    expect(await limparSo(agora, A, B)).toBe(2);
    for (const { T, id } of velhos) {
      expect(await linha(T, id)).toBeUndefined();
      expect(noDisco(T).filter((f) => f !== path.basename(pdfNovo!))).toEqual([]);
    }
    expect((await arquivos(B))).toEqual([]);
    expect((await arquivos(A)).map((f) => f.caminho)).toEqual([pdfNovo]);
    expect((await linha(A, novo)).status).toBe('pronto');
    expect(await cota(B)).toBe(0);
  });

  it('formulario_pdf sem linha há mais de 1 hora sai; o de menos de 1 hora e o apontado ficam; nos dois tenants', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const velhoA = await orfao(A);
    const velhoB = await orfao(B);
    const recente = await orfao(A);
    const id = await pedir(A, null);
    await gerar(A, id);
    const apontado = (await linha(A, id)).pdfPath!;
    await owner.db.update(storedFiles).set({ createdAt: sql`now() - interval '2 hours'` }).where(sql`${storedFiles.caminho} in (${velhoA}, ${velhoB}, ${apontado})`);
    const espias = logs();
    expect(await limparSo(new Date(), A, B)).toBe(2);
    expect((await arquivos(A)).map((f) => f.caminho).sort()).toEqual([apontado, recente].sort());
    expect(await arquivos(B)).toEqual([]);
    expect(existsSync(resolverCaminho(dataDir, velhoA))).toBe(false);
    expect(existsSync(resolverCaminho(dataDir, velhoB))).toBe(false);
    semNomeNoLog(espias);
  });

  it('um tenant com erro não para os outros', async () => {
    const A = await novoTenant(app.db);
    const velho = await orfao(A);
    await owner.db.update(storedFiles).set({ createdAt: sql`now() - interval '2 hours'` }).where(and(eq(storedFiles.caminho, velho)));
    varreduraSo({ id: 'nao-e-uuid', fuso: 'America/Sao_Paulo' }, A);
    expect(await limparFormulariosOrfaos(app.db, new Date(), { dataDir })).toBe(1);
  });
});
