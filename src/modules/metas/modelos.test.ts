import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { metasModelos } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { MSG_METAS } from './constantes';
import { arquivarModeloMeta, buscarModeloMeta, incluirSugestoes, listarModelosMeta, ModeloMetaError, salvarModeloMeta } from './modelos';

/** Plano 27, Tarefa 7a (US-527, RN-545, spec §6.3): a biblioteca de metas do consultório, com o banco de verdade. */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

const M = MSG_METAS.modelos;
const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof ModeloMetaError) return e.erros;
    throw e;
  }
  throw new Error('esperava ModeloMetaError');
};
const salvar = (ctx: TenantContext, titulo: string, extra: Record<string, unknown> = {}, id: string | null = null) =>
  salvarModeloMeta(ctx, id, { titulo, categoria: 'agua', ...extra }, app.db);
/** Todas as linhas do consultório, também as arquivadas. */
const linhas = (T: TenantDeTeste) => withTenant(T.ctx, (tx) => tx.select().from(metasModelos).where(eq(metasModelos.tenantId, T.tenantId)), app.db);
const titulos = async (T: TenantDeTeste) => (await listarModelosMeta(T.ctx, app.db)).modelos.map((m) => m.titulo);

describe('"Incluir sugestões" (RN-545, spec §6.3)', () => {
  it('sem nenhum modelo, entram as 6 sugestões da spec (com "Movimentar-se pelo menos 30 minutos por dia"), uma vez só — também com cliques simultâneos', async () => {
    const T = await novoTenant(app.db);
    expect(await listarModelosMeta(T.ctx, app.db)).toEqual({ modelos: [], podeIncluirSugestoes: true });
    const r = await Promise.all([incluirSugestoes(T.ctx, app.db), incluirSugestoes(T.ctx, app.db), incluirSugestoes(T.ctx, app.db)]);
    expect(r.filter(Boolean)).toHaveLength(1);
    const l = await listarModelosMeta(T.ctx, app.db);
    expect(l.podeIncluirSugestoes).toBe(false);
    expect(l.modelos.map((m) => [m.titulo, m.categoria, m.lembreteSugerido, m.comoFazer]).sort()).toEqual(
      [
        ['Beber 2 L de água por dia', 'agua', 'agua', null],
        ['Comer 3 porções de fruta por dia', 'alimentacao', null, null],
        ['Incluir verduras e legumes no almoço e no jantar', 'alimentacao', 'refeicoes', null],
        ['Movimentar-se pelo menos 30 minutos por dia', 'atividade', null, null],
        ['Dormir pelo menos 7 horas', 'sono', null, null],
        ['Fazer as refeições sem celular ou TV', 'habitos', null, null],
      ].sort(),
    );
    expect(await incluirSugestoes(T.ctx, app.db)).toBe(false);
    expect(await linhas(T)).toHaveLength(6);
  });

  it('as sugestões entram editáveis e arquiváveis', async () => {
    const T = await novoTenant(app.db);
    await incluirSugestoes(T.ctx, app.db);
    const { modelos } = await listarModelosMeta(T.ctx, app.db);
    const agua = modelos.find((m) => m.titulo === 'Beber 2 L de água por dia')!;
    await salvar(T.ctx, 'Beber 2,5 L de água por dia', { comoFazer: 'Leve uma garrafa.', lembreteSugerido: 'agua' }, agua.id);
    const sono = modelos.find((m) => m.titulo === 'Dormir pelo menos 7 horas')!;
    await arquivarModeloMeta(T.ctx, sono.id, app.db);
    const depois = await titulos(T);
    expect(depois).toContain('Beber 2,5 L de água por dia');
    expect(depois).not.toContain('Dormir pelo menos 7 horas');
    expect(depois).toHaveLength(5);
  });

  it('o botão some com qualquer modelo, também arquivado; e um modelo criado à mão também o esconde', async () => {
    const T = await novoTenant(app.db);
    const id = await salvar(T.ctx, 'Caminhar depois do almoço', { categoria: 'atividade' });
    expect((await listarModelosMeta(T.ctx, app.db)).podeIncluirSugestoes).toBe(false);
    await arquivarModeloMeta(T.ctx, id, app.db);
    expect(await listarModelosMeta(T.ctx, app.db)).toEqual({ modelos: [], podeIncluirSugestoes: false });
    expect(await incluirSugestoes(T.ctx, app.db)).toBe(false);
    expect(await linhas(T)).toHaveLength(1);
  });

  it('cada consultório tem a sua biblioteca (o outro não vê nem esconde o botão)', async () => {
    const T = await novoTenant(app.db);
    const U = await novoTenant(app.db);
    await incluirSugestoes(T.ctx, app.db);
    expect(await listarModelosMeta(U.ctx, app.db)).toEqual({ modelos: [], podeIncluirSugestoes: true });
    expect(await incluirSugestoes(U.ctx, app.db)).toBe(true);
    expect(await linhas(U)).toHaveLength(6);
  });
});

describe('salvar e arquivar (US-527)', () => {
  it('cria e edita: título, "Como fazer", categoria e lembrete; textos aparados, "Como fazer" vazio e lembrete "Nenhum" viram nulo', async () => {
    const T = await novoTenant(app.db);
    const id = await salvarModeloMeta(T.ctx, null, { titulo: '  Dormir cedo  ', comoFazer: ' Desligue as telas às 22h.\r\nLeia um pouco. ', categoria: 'sono', lembreteSugerido: 'livre' }, app.db);
    expect(await buscarModeloMeta(T.ctx, id, app.db)).toEqual({ id, titulo: 'Dormir cedo', comoFazer: 'Desligue as telas às 22h.\nLeia um pouco.', categoria: 'sono', lembreteSugerido: 'livre' });
    expect(await salvarModeloMeta(T.ctx, id, { titulo: 'Dormir 8 horas', comoFazer: '   ', categoria: 'habitos', lembreteSugerido: '' }, app.db)).toBe(id);
    expect(await buscarModeloMeta(T.ctx, id, app.db)).toEqual({ id, titulo: 'Dormir 8 horas', comoFazer: null, categoria: 'habitos', lembreteSugerido: null });
  });

  it('validações com os textos da US-527, todas de uma vez, e nada gravado', async () => {
    const T = await novoTenant(app.db);
    expect(await erros(salvarModeloMeta(T.ctx, null, { titulo: 'ab', comoFazer: 'x'.repeat(301), categoria: 'lazer', lembreteSugerido: 'banho' }, app.db))).toEqual({
      titulo: 'Escreva a meta (de 3 a 80 caracteres)',
      comoFazer: 'Use no máximo 300 caracteres',
      categoria: 'Escolha a categoria',
      lembreteSugerido: 'Escolha uma opção da lista',
    });
    for (const titulo of [undefined, '', '   ', 'x'.repeat(81), 'Be\u0000ber', 42])
      expect(await erros(salvarModeloMeta(T.ctx, null, { titulo, categoria: 'agua' }, app.db)), String(titulo)).toEqual({ titulo: M.erros.titulo });
    expect(await erros(salvarModeloMeta(T.ctx, null, { titulo: 'Beber água' }, app.db))).toEqual({ categoria: M.erros.categoria });
    expect(await erros(salvarModeloMeta(T.ctx, null, { titulo: 'Beber água', categoria: 'agua', comoFazer: 'a\u0000b' }, app.db))).toEqual({ comoFazer: M.erros.comoFazer });
    // o tamanho conta caracteres como o char_length do Postgres (code points), não unidades UTF-16 do JS
    expect(await erros(salvarModeloMeta(T.ctx, null, { titulo: '💧💧', categoria: 'agua' }, app.db))).toEqual({ titulo: M.erros.titulo });
    expect(await linhas(T)).toEqual([]);
    const id = await salvarModeloMeta(T.ctx, null, { titulo: '💧'.repeat(80), comoFazer: '💧'.repeat(300), categoria: 'agua' }, app.db);
    expect((await buscarModeloMeta(T.ctx, id, app.db))?.titulo).toBe('💧'.repeat(80));
    expect(MSG_METAS.modelos.erros).toEqual({
      titulo: 'Escreva a meta (de 3 a 80 caracteres)',
      comoFazer: 'Use no máximo 300 caracteres',
      categoria: 'Escolha a categoria',
      lembrete: 'Escolha uma opção da lista',
    });
  });

  it('título repetido entre os não arquivados, sem diferença de maiúsculas: "Já existe um modelo com este título." e nada grava; o de um arquivado passa', async () => {
    const T = await novoTenant(app.db);
    const id = await salvar(T.ctx, 'Beber água');
    expect(await erros(salvar(T.ctx, 'BEBER ÁGUA'))).toEqual({ titulo: 'Já existe um modelo com este título.' });
    expect(await erros(salvar(T.ctx, '  beber água '))).toEqual({ titulo: M.tituloRepetido });
    const outro = await salvar(T.ctx, 'Comer fruta', { categoria: 'alimentacao' });
    expect(await erros(salvar(T.ctx, 'beber Água', {}, outro))).toEqual({ titulo: M.tituloRepetido });
    expect((await buscarModeloMeta(T.ctx, outro, app.db))?.titulo).toBe('Comer fruta');
    // o próprio modelo pode trocar só as maiúsculas
    expect(await salvar(T.ctx, 'BEBER ÁGUA', {}, id)).toBe(id);
    expect((await linhas(T)).map((l) => l.titulo).sort()).toEqual(['BEBER ÁGUA', 'Comer fruta']);
    await arquivarModeloMeta(T.ctx, id, app.db);
    const novo = await salvar(T.ctx, 'beber água');
    expect(novo).not.toBe(id);
    expect(await titulos(T)).toEqual(['beber água', 'Comer fruta']);
    // outro consultório pode ter o mesmo título
    const U = await novoTenant(app.db);
    await expect(salvar(U.ctx, 'Beber água')).resolves.toBeTruthy();
  });

  it('dois "Salvar" com o mesmo título ao mesmo tempo: um grava, o outro recebe a mensagem (nenhum 23505)', async () => {
    const T = await novoTenant(app.db);
    const r = await Promise.allSettled([salvar(T.ctx, 'Dormir cedo'), salvar(T.ctx, 'DORMIR CEDO'), salvar(T.ctx, 'dormir cedo')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    for (const x of r.filter((y): y is PromiseRejectedResult => y.status === 'rejected')) {
      expect(x.reason).toBeInstanceOf(ModeloMetaError);
      expect((x.reason as InstanceType<typeof ModeloMetaError>).erros).toEqual({ titulo: M.tituloRepetido });
    }
    expect(await linhas(T)).toHaveLength(1);
  });

  it('o módulo nunca trata 23505/23514: a recusa vem da conferência antes do INSERT/UPDATE (guarda de fonte)', () => {
    const fonte = readFileSync('src/modules/metas/modelos.ts', 'utf8');
    const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(codigo).not.toMatch(/23505|23514|onConflict|catch/);
    expect(fonte).toContain('pg_advisory_xact_lock');
  });

  it('arquivar: some da lista e do editor; editar o arquivado → "Modelo não encontrado."; id inválido ou de outro consultório, nada', async () => {
    const T = await novoTenant(app.db);
    const id = await salvar(T.ctx, 'Beber água');
    expect(await arquivarModeloMeta(T.ctx, id, app.db)).toBe(true);
    expect(await titulos(T)).toEqual([]);
    expect(await buscarModeloMeta(T.ctx, id, app.db)).toBeNull();
    // o segundo "Arquivar" (já arquivado) não arquiva nada: a tela não diz "Modelo arquivado." (revisão da T7a)
    expect(await arquivarModeloMeta(T.ctx, id, app.db)).toBe(false);
    expect(await erros(salvar(T.ctx, 'Beber mais água', {}, id))).toEqual({ geral: M.naoEncontrado });
    expect((await linhas(T))[0].arquivadoEm).toBeInstanceOf(Date);
    await expect(arquivarModeloMeta(T.ctx, 'abc', app.db)).resolves.toBe(false);
    const U = await novoTenant(app.db);
    const deU = await salvar(U.ctx, 'Dormir cedo', { categoria: 'sono' });
    expect(await arquivarModeloMeta(T.ctx, deU, app.db)).toBe(false);
    expect(await buscarModeloMeta(T.ctx, deU, app.db)).toBeNull();
    expect(await erros(salvar(T.ctx, 'Dormir tarde', { categoria: 'sono' }, deU))).toEqual({ geral: M.naoEncontrado });
    expect(await buscarModeloMeta(U.ctx, deU, app.db)).toMatchObject({ titulo: 'Dormir cedo' });
    expect(await erros(salvar(T.ctx, 'Dormir tarde', {}, 'abc'))).toEqual({ geral: M.naoEncontrado });
    expect(await buscarModeloMeta(T.ctx, 'abc', app.db)).toBeNull();
  });

  it('a lista vem em ordem alfabética, sem diferença de maiúsculas', async () => {
    const T = await novoTenant(app.db);
    for (const t of ['dormir cedo', 'Beber água', 'Caminhar']) await salvar(T.ctx, t);
    expect(await titulos(T)).toEqual(['Beber água', 'Caminhar', 'dormir cedo']);
  });

  it('só a sessão nutri: o paciente e o worker são recusados antes de abrir a transação', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    for (const ctx of [ctxPaciente(T.tenantId, p.id), { tenantId: T.tenantId, role: 'worker' } as TenantContext]) {
      await expect(listarModelosMeta(ctx, app.db)).rejects.toThrow('metas: só a sessão nutri');
      await expect(incluirSugestoes(ctx, app.db)).rejects.toThrow('metas: só a sessão nutri');
      await expect(salvar(ctx, 'Beber água')).rejects.toThrow('metas: só a sessão nutri');
      await expect(arquivarModeloMeta(ctx, p.id, app.db)).rejects.toThrow('metas: só a sessão nutri');
      await expect(buscarModeloMeta(ctx, p.id, app.db)).rejects.toThrow('metas: só a sessão nutri');
    }
    expect(await linhas(T)).toEqual([]);
  });
});
