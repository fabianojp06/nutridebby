import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { geracaoNoBanco } from '../../../test/ia';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { closeDb, type Db } from '@/db/client';
import { anamnesisTemplates, formulariosImpressao, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import { aprovarModeloAnamnese, arquivarModelo, salvarModelo } from '@/modules/pacientes/anamnese';
import { MSG_COTA_ESGOTADA } from '@/modules/plataforma/armazenamento';
import { LAYOUT_VERSAO, MSG_FORMULARIOS } from './constantes';
import { gerarFormularioPdf } from './formulario-pdf-job';
import {
  caminhoDoFormulario,
  chaveDoFormulario,
  FormularioIndisponivelError,
  listarFormularios,
  pedirFormulario,
  situacaoDoFormulario,
} from './formularios';

/** Plano 29 (RN-622, RN-627, TN-D48, TN-D49, TN-D77): pedidos de formulário em branco e a chave do PDF. */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});
const dataDir = process.env.DATA_DIR!;
const PDF_FALSO = async () => Buffer.from('%PDF-1.4 formulario de teste');

const deps = async () => ({ db: app.db, boss: await getBoss() });
const pergunta = (rotulo: string) => ({ tipo: 'texto_curto', rotulo, obrigatoria: false });
const novoModelo = (T: TenantDeTeste, nome = 'Primeira consulta') => salvarModelo(T.ctx, null, { nome, perguntas: [pergunta('Queixa principal')] }, app.db);
async function modeloSugerido(T: TenantDeTeste): Promise<string> {
  const g = await geracaoNoBanco(app.db, T.ctx, { status: 'pronta' });
  const [m] = await withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) =>
      tx
        .insert(anamnesisTemplates)
        .values({ tenantId: T.tenantId, nome: 'Sugestão da IA', schema: { perguntas: [{ id: randomUUID(), tipo: 'texto_curto', rotulo: 'Glicemia', obrigatoria: false }] }, iaGeracaoId: g })
        .returning({ id: anamnesisTemplates.id }),
    app.db,
  );
  return m.id;
}
const linhas = (T: TenantDeTeste) => withTenant(T.ctx, (tx) => tx.select().from(formulariosImpressao), app.db);
const jobsDe = async (formularioId: string) => (await getBoss()).findJobs('formulario-pdf', { data: { formularioId } });
const gerar = (T: TenantDeTeste, formularioId: string) =>
  gerarFormularioPdf({ tenantId: T.tenantId, formularioId }, { db: app.db, dataDir, ultimaTentativa: false, renderizar: PDF_FALSO });
/** Sessão sem `nutri`: o banco nem é tocado (RN-600). */
const bancoProibido = new Proxy({}, { get: () => { throw new Error('abriu o banco'); } }) as Db;

describe('chaveDoFormulario (RN-622, TN-D48, TN-D77)', () => {
  const base = {
    layout: LAYOUT_VERSAO,
    modeloAtualizadoEm: '2026-11-20T10:00:00.000Z',
    marca: { nomeExibicao: 'Debby Nutri', nomeProfissional: 'Débora Silva', crn: 'CRN-3 12345', logoPath: null, corPrimaria: '#1d6b5a' },
  };
  it('sha256 em hexadecimal, estável para a mesma entrada', () => {
    expect(chaveDoFormulario(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(chaveDoFormulario(structuredClone(base))).toBe(chaveDoFormulario(base));
  });
  it('muda com o layout, o modelo, o nome, o nome profissional, o CRN, o logo e a cor', () => {
    const k = chaveDoFormulario(base);
    const variacoes = [
      { ...base, layout: LAYOUT_VERSAO + 1 },
      { ...base, modeloAtualizadoEm: '2026-11-20T10:00:00.001Z' },
      { ...base, modeloAtualizadoEm: null },
      { ...base, marca: { ...base.marca, nomeExibicao: 'Outro nome' } },
      { ...base, marca: { ...base.marca, nomeProfissional: null } },
      { ...base, marca: { ...base.marca, crn: 'CRN-3 54321' } },
      { ...base, marca: { ...base.marca, logoPath: 'x/logo/1.png' } },
      { ...base, marca: { ...base.marca, corPrimaria: '#000000' } },
    ];
    const chaves = variacoes.map(chaveDoFormulario);
    for (const c of chaves) expect(c).not.toBe(k);
    expect(new Set(chaves).size).toBe(chaves.length);
  });
  it('campos vizinhos não se confundem (nome profissional vazio × CRN)', () => {
    const a = { ...base, marca: { ...base.marca, nomeProfissional: 'A', crn: 'B' } };
    const b = { ...base, marca: { ...base.marca, nomeProfissional: 'AB', crn: '' } };
    expect(chaveDoFormulario(a)).not.toBe(chaveDoFormulario(b));
  });
});

describe('MSG_FORMULARIOS', () => {
  it('cota: o mesmo texto de MSG_COTA_ESGOTADA (constantes.ts é puro e não importa o armazenamento)', () => {
    expect(MSG_FORMULARIOS.cota).toBe(MSG_COTA_ESGOTADA);
  });
});

describe('listarFormularios (RN-627, TN-D49)', () => {
  it('anamnese: só modelos usáveis (sem sugestão da IA não aprovada, sem arquivado); a folha sempre; sem o Plano 27, questionário nulo', async () => {
    const T = await novoTenant(app.db);
    const ativo = await novoModelo(T);
    const arquivado = await novoModelo(T, 'Antigo');
    await arquivarModelo(T.ctx, arquivado, app.db);
    const sugerido = await modeloSugerido(T);
    const l = await listarFormularios(T.ctx, { db: app.db });
    const ids = l.anamnese.map((x) => x.modeloId);
    expect(ids).toContain(ativo);
    expect(ids).not.toContain(arquivado);
    expect(ids).not.toContain(sugerido);
    expect(l.anamnese.find((x) => x.modeloId === ativo)).toEqual({
      tipo: 'anamnese', modeloId: ativo, nome: MSG_FORMULARIOS.linha.anamnese('Primeira consulta'), formularioId: null, status: 'nunca',
    });
    expect(l.avaliacaoFisica).toEqual({ tipo: 'avaliacao_fisica', modeloId: null, nome: MSG_FORMULARIOS.linha.avaliacaoFisica, formularioId: null, status: 'nunca' });
    expect(l.questionario).toBeNull();
  });

  it('sugestão da IA aprovada entra', async () => {
    const T = await novoTenant(app.db);
    const sugerido = await modeloSugerido(T);
    await aprovarModeloAnamnese(T.ctx, sugerido, { db: app.db });
    expect((await listarFormularios(T.ctx, { db: app.db })).anamnese.map((x) => x.modeloId)).toContain(sugerido);
  });

  it('situação da linha: pendente e pronto da mesma chave; pronto de modelo editado volta a "nunca" (Gerar PDF)', async () => {
    const T = await novoTenant(app.db);
    const m = await novoModelo(T);
    const { formularioId } = await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    const linha = async () => (await listarFormularios(T.ctx, { db: app.db })).anamnese.find((x) => x.modeloId === m);
    expect(await linha()).toMatchObject({ formularioId, status: 'pendente' });
    await gerar(T, formularioId);
    expect(await linha()).toMatchObject({ formularioId, status: 'pronto' });
    await salvarModelo(T.ctx, m, { nome: 'Primeira consulta', perguntas: [pergunta('Outra')] }, app.db);
    expect(await linha()).toMatchObject({ formularioId, status: 'nunca' });
  });

  it('sessão sem nutri: erro antes de abrir o banco', async () => {
    const T = await novoTenant(app.db);
    const ctx: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: randomUUID(), actorUserId: randomUUID() };
    await expect(listarFormularios(ctx, { db: bancoProibido })).rejects.toThrow('formularios: só a sessão nutri');
  });
});

describe('pedirFormulario (RN-622)', () => {
  it('grava pendente com a chave e enfileira um formulario-pdf na mesma transação (singletonKey = id)', async () => {
    const T = await novoTenant(app.db);
    const r = await pedirFormulario(T.ctx, { tipo: 'avaliacao_fisica', modeloId: null }, await deps());
    expect(r.status).toBe('pendente');
    const [l] = await linhas(T);
    expect(l).toMatchObject({ id: r.formularioId, tipo: 'avaliacao_fisica', modeloId: null, status: 'pendente', pdfPath: null, pedidoPor: T.nutriId });
    expect(l.chave).toMatch(/^[0-9a-f]{64}$/);
    const jobs = await jobsDe(r.formularioId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].data).toEqual({ tenantId: T.tenantId, formularioId: r.formularioId });
    expect(jobs[0].singletonKey).toBe(r.formularioId);
  });

  it('modelo arquivado, sugestão da IA não aprovada, de outro tenant ou id inválido: recusado sem gravar linha', async () => {
    const T = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const arquivado = await novoModelo(T, 'Antigo');
    await arquivarModelo(T.ctx, arquivado, app.db);
    const sugerido = await modeloSugerido(T);
    const deOutro = await novoModelo(B);
    for (const modeloId of [arquivado, sugerido, deOutro, 'nao-e-uuid', null]) {
      await expect(pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId }, await deps())).rejects.toBeInstanceOf(FormularioIndisponivelError);
    }
    await expect(pedirFormulario(T.ctx, { tipo: 'avaliacao_fisica', modeloId: deOutro }, await deps())).rejects.toBeInstanceOf(FormularioIndisponivelError);
    // sem o Plano 27, o questionário não existe
    await expect(pedirFormulario(T.ctx, { tipo: 'questionario', modeloId: (await novoModelo(T)) }, await deps())).rejects.toBeInstanceOf(FormularioIndisponivelError);
    await expect(pedirFormulario(T.ctx, { tipo: 'inventado' as never, modeloId: null }, await deps())).rejects.toBeInstanceOf(FormularioIndisponivelError);
    expect(await linhas(T)).toEqual([]);
  });

  it('pronto da mesma chave: só devolve, sem job novo; pendente recente da mesma chave: não reenfileira', async () => {
    const T = await novoTenant(app.db);
    const m = await novoModelo(T);
    const a = await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    const b = await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    expect(b).toEqual({ formularioId: a.formularioId, status: 'pendente' });
    expect(await jobsDe(a.formularioId)).toHaveLength(1);
    await gerar(T, a.formularioId);
    expect(await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps())).toEqual({ formularioId: a.formularioId, status: 'pronto' });
    expect(await jobsDe(a.formularioId)).toHaveLength(1);
    expect(await linhas(T)).toHaveLength(1);
  });

  it('pendente há mais de 2 min reenfileira; modelo mudado regrava pendente com a chave nova (mesmo pronto ou pendente recente)', async () => {
    const T = await novoTenant(app.db);
    const m = await novoModelo(T);
    const a = await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    await owner.db.update(formulariosImpressao).set({ pedidoEm: sql`now() - interval '3 minutes'` }).where(eq(formulariosImpressao.id, a.formularioId));
    await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    expect(await jobsDe(a.formularioId)).toHaveLength(2);

    const [antes] = await linhas(T);
    await salvarModelo(T.ctx, m, { nome: 'Primeira consulta', perguntas: [pergunta('Mudou')] }, app.db);
    const c = await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    expect(c).toEqual({ formularioId: a.formularioId, status: 'pendente' });
    const [depois] = await linhas(T);
    expect(depois.chave).not.toBe(antes.chave);
    expect(await jobsDe(a.formularioId)).toHaveLength(3);

    await gerar(T, a.formularioId);
    expect((await linhas(T))[0].status).toBe('pronto');
    await salvarModelo(T.ctx, m, { nome: 'Primeira consulta', perguntas: [pergunta('De novo')] }, app.db);
    expect(await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps())).toEqual({ formularioId: a.formularioId, status: 'pendente' });
    expect(await jobsDe(a.formularioId)).toHaveLength(4);
  });

  it('a chave do pedido (app) e a do job (worker) batem: o job grava pronto, e outra coluna de tenants não invalida o PDF', async () => {
    const T = await novoTenant(app.db);
    await owner.db.update(tenants).set({ crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva', corPrimaria: '#123456' }).where(eq(tenants.id, T.tenantId));
    const m = await novoModelo(T);
    const a = await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    await gerar(T, a.formularioId);
    expect((await linhas(T))[0].status).toBe('pronto');
    // cota de IA, agenda, link online e o updated_at do tenant não entram na chave (TN-D48)
    await owner.db
      .update(tenants)
      .set({ iaCotaMensalUsd: 99, antecedenciaMinH: 2, linkOnlinePadrao: 'https://meet.example.com/x', armazenamentoBytes: sql`${tenants.armazenamentoBytes} + 1` })
      .where(eq(tenants.id, T.tenantId));
    expect(await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps())).toEqual({ formularioId: a.formularioId, status: 'pronto' });
    // o CRN entra
    await owner.db.update(tenants).set({ crn: 'CRN-3 99999' }).where(eq(tenants.id, T.tenantId));
    expect(await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps())).toEqual({ formularioId: a.formularioId, status: 'pendente' });
  });

  it('dois pedidos concorrentes deixam uma linha e um job', async () => {
    const T = await novoTenant(app.db);
    const [a, b] = await Promise.all([
      pedirFormulario(T.ctx, { tipo: 'avaliacao_fisica', modeloId: null }, await deps()),
      pedirFormulario(T.ctx, { tipo: 'avaliacao_fisica', modeloId: null }, await deps()),
    ]);
    expect(a.formularioId).toBe(b.formularioId);
    expect(await linhas(T)).toHaveLength(1);
    expect(await jobsDe(a.formularioId)).toHaveLength(1);
  });

  it('sessão sem nutri: erro antes de abrir o banco', async () => {
    const T = await novoTenant(app.db);
    const ctx: TenantContext = { tenantId: T.tenantId, role: 'worker' };
    await expect(pedirFormulario(ctx, { tipo: 'avaliacao_fisica', modeloId: null }, { db: bancoProibido, boss: await getBoss() })).rejects.toThrow('formularios: só a sessão nutri');
  });
});

describe('situacaoDoFormulario e caminhoDoFormulario', () => {
  it('status do próprio tenant; caminho só pronto; outro tenant e id inválido → null', async () => {
    const T = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const { formularioId } = await pedirFormulario(T.ctx, { tipo: 'avaliacao_fisica', modeloId: null }, await deps());
    expect(await situacaoDoFormulario(T.ctx, formularioId, { db: app.db })).toBe('pendente');
    expect(await caminhoDoFormulario(T.ctx, formularioId, { db: app.db })).toBeNull();
    await gerar(T, formularioId);
    expect(await situacaoDoFormulario(T.ctx, formularioId, { db: app.db })).toBe('pronto');
    const [l] = await withTenant(T.ctx, (tx) => tx.select().from(formulariosImpressao).where(and(eq(formulariosImpressao.id, formularioId))), app.db);
    expect(await caminhoDoFormulario(T.ctx, formularioId, { db: app.db })).toEqual({ caminho: l.pdfPath, nome: MSG_FORMULARIOS.linha.avaliacaoFisica });
    for (const f of [situacaoDoFormulario, caminhoDoFormulario]) {
      expect(await f(B.ctx, formularioId, { db: app.db })).toBeNull();
      expect(await f(T.ctx, 'abc', { db: app.db })).toBeNull();
    }
    const ctx: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: randomUUID(), actorUserId: randomUUID() };
    await expect(situacaoDoFormulario(ctx, formularioId, { db: bancoProibido })).rejects.toThrow('formularios: só a sessão nutri');
    await expect(caminhoDoFormulario(ctx, formularioId, { db: bancoProibido })).rejects.toThrow('formularios: só a sessão nutri');
  });
});

describe('caminhoDoFormulario com a chave atual (revisão da T6)', () => {
  it('pronto com a chave velha (modelo editado, marca mudada ou modelo arquivado) → null, coerente com a lista ("Gerar PDF")', async () => {
    const T = await novoTenant(app.db);
    const m = await novoModelo(T);
    const { formularioId } = await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    await gerar(T, formularioId);
    expect(await caminhoDoFormulario(T.ctx, formularioId, { db: app.db })).toMatchObject({ nome: MSG_FORMULARIOS.linha.anamnese('Primeira consulta') });
    // modelo editado: a linha volta a "nunca" e o PDF velho não é servido
    await salvarModelo(T.ctx, m, { nome: 'Primeira consulta', perguntas: [pergunta('Outra')] }, app.db);
    expect((await listarFormularios(T.ctx, { db: app.db })).anamnese.find((x) => x.modeloId === m)?.status).toBe('nunca');
    expect(await caminhoDoFormulario(T.ctx, formularioId, { db: app.db })).toBeNull();
    // gerado de novo com a chave nova: volta a ser servido; a marca mudada o invalida
    await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    await gerar(T, formularioId);
    expect(await caminhoDoFormulario(T.ctx, formularioId, { db: app.db })).not.toBeNull();
    await owner.db.update(tenants).set({ crn: 'CRN-3 77777' }).where(eq(tenants.id, T.tenantId));
    expect(await caminhoDoFormulario(T.ctx, formularioId, { db: app.db })).toBeNull();
    // a folha de avaliação física também confere a marca
    const f = await pedirFormulario(T.ctx, { tipo: 'avaliacao_fisica', modeloId: null }, await deps());
    await gerar(T, f.formularioId);
    expect(await caminhoDoFormulario(T.ctx, f.formularioId, { db: app.db })).not.toBeNull();
    await owner.db.update(tenants).set({ nomeProfissional: 'Outra Pessoa' }).where(eq(tenants.id, T.tenantId));
    expect(await caminhoDoFormulario(T.ctx, f.formularioId, { db: app.db })).toBeNull();
    // modelo arquivado: fora da lista e fora do download
    await pedirFormulario(T.ctx, { tipo: 'anamnese', modeloId: m }, await deps());
    await gerar(T, formularioId);
    expect(await caminhoDoFormulario(T.ctx, formularioId, { db: app.db })).not.toBeNull();
    await arquivarModelo(T.ctx, m, app.db);
    expect(await caminhoDoFormulario(T.ctx, formularioId, { db: app.db })).toBeNull();
  });
});
