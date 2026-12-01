import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import { withTenant } from '@/db/tenant';
import { buscaDoTenant } from '@/modules/ia/ferramentas-alimentos';
import { buscarAlimentos, palavrasDaBusca } from './busca';
import { idTaco } from './taco';

const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

const proprio = (tenantId: string, nome: string) =>
  sql`insert into foods (tenant_id, nome, grupo, kcal, proteina_g, carboidrato_g, lipidio_g, fibra_g)
      values (${tenantId}, ${nome}, 'Cereais e derivados', 250, 12, 8, 18, 6)`;

describe('busca de alimentos (US-020, D6)', () => {
  it('"Busca tolerante a acento": "feijao carioca" traz "Feijão, carioca, cozido" entre os 5 primeiros, com selo TACO', async () => {
    const T = await novoTenant(app.db);
    const r = await buscarAlimentos(T.ctx, 'feijao carioca', app.db);
    const i = r.findIndex((a) => a.nome === 'Feijão, carioca, cozido');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThan(5);
    expect(r[i]).toMatchObject({ id: idTaco(561), origem: 'TACO', grupo: 'Leguminosas e derivados', porCem: { kcal: 76, proteinaG: 4.8, carboidratoG: 13.6, lipidioG: 0.5, fibraG: 8.5 } });
  });

  it('maiúsculas, acento invertido e ordem: quem começa com a 1ª palavra vem antes', async () => {
    const T = await novoTenant(app.db);
    expect((await buscarAlimentos(T.ctx, 'PÃO FRANCES', app.db))[0].nome).toBe('Pão, trigo, francês');
    const arroz = await buscarAlimentos(T.ctx, 'arroz', app.db);
    // 7 nomes começam com "Arroz" (6 da TACO + "Arroz carreteiro"); depois vêm "Creme de arroz, pó", "Bolinho de arroz"…
    expect(arroz.slice(0, 7).every((a) => a.nome.startsWith('Arroz'))).toBe(true);
    expect(arroz.slice(7).some((a) => a.nome.startsWith('Arroz'))).toBe(false);
    expect(arroz.map((a) => a.nome)).toContain('Creme de arroz, pó');
    expect(arroz.find((a) => a.id === idTaco(3))?.medidas).toContainEqual({ id: null, origem: 'IBGE', nome: 'colher de sopa cheia', plural: 'colheres de sopa cheias', gramas: 25 });
  });

  it('"Origem visível": "Meu alimento" de A aparece para A e nunca para B', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    await withTenant(A.ctx, (tx) => tx.execute(proprio(A.tenantId, 'Pão low carb Marca X')), app.db);
    expect((await buscarAlimentos(A.ctx, 'pao low carb', app.db))[0]).toMatchObject({ nome: 'Pão low carb Marca X', origem: 'Meu alimento' });
    expect(await buscarAlimentos(B.ctx, 'pao low carb', app.db)).toEqual([]);
  });

  it('termo curto, vazio, não-texto ou com curingas do LIKE não lista a tabela inteira', async () => {
    const T = await novoTenant(app.db);
    for (const t of ['', ' ', 'a', null, 42, '%%', '__', '\\\\']) expect(await buscarAlimentos(T.ctx, t, app.db), String(t)).toEqual([]);
    expect(palavrasDaBusca('  Feijão,  carioca ')).toEqual(['feijão', 'carioca']);
    expect(palavrasDaBusca('x'.repeat(200))[0]).toHaveLength(60);
    // SUS-114: o corte é por code point; 59 letras + emoji ficam inteiros e o emoji no 61º não deixa metade de um par
    expect(palavrasDaBusca(`${'a'.repeat(59)}🙂`)[0]).toBe(`${'a'.repeat(59)}🙂`);
    expect(palavrasDaBusca(`${'a'.repeat(60)}🙂`)[0]).toBe('a'.repeat(60));
    expect(palavrasDaBusca('🙂'.repeat(61))[0]).toBe('🙂'.repeat(60));
  });

  it('SUS-115: "％", "＿" e "＼" de largura cheia são literais depois do app_unaccent (não listam a tabela inteira)', async () => {
    const T = await novoTenant(app.db);
    for (const t of ['％％', '＿＿', '＼＼', 'feijão ％％']) expect(await buscarAlimentos(T.ctx, t, app.db), t).toEqual([]);
    await withTenant(T.ctx, (tx) => tx.execute(proprio(T.tenantId, 'Mix 50% cacau sus115')), app.db);
    expect((await buscarAlimentos(T.ctx, '50％ sus115', app.db)).map((a) => a.nome)).toEqual(['Mix 50% cacau sus115']);
  });

  it('SUS-121 (regra 3): NUL e surrogate sem par saem do termo, também o da ferramenta da IA (o termo vem do modelo)', async () => {
    expect(palavrasDaBusca('Fei\u0000jão \ud800carioca\udc00 🙂')).toEqual(['feijão', 'carioca', '🙂']);
    expect(palavrasDaBusca('\u0000 \ud800')).toEqual([]);
    // o corte em 60 conta caracteres (SUS-114): o emoji no limite fica inteiro
    expect(palavrasDaBusca(`${'x'.repeat(59)}🙂z`)).toEqual([`${'x'.repeat(59)}🙂`]);
    const T = await novoTenant(app.db);
    const limpo = (await buscarAlimentos(T.ctx, 'feijao carioca', app.db)).map((a) => a.id);
    expect(limpo.length).toBeGreaterThan(0);
    expect((await buscarAlimentos(T.ctx, 'fei\u0000jao\ud800 carioca\udfff', app.db)).map((a) => a.id)).toEqual(limpo);
    const daIa = buscaDoTenant(T.tenantId, app.db);
    expect((await daIa('fei\u0000jao\ud800 carioca')).map((a) => a.id)).toEqual(limpo);
  });
});
