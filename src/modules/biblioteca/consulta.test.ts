import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aprovadoComCodigo, carregarBiblioteca, esvaziarBiblioteca, planoFicticioA, planoFicticioB } from '../../../test/biblioteca';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { totalDoDia, totalDosItens } from '@/modules/plano-alimentar/calculo';
import { bibliotecaAberta, buscarNaBiblioteca, previaDaBiblioteca, type FiltroBiblioteca } from './consulta';
import type { PlanoConteudo } from './ficha';

// Banco próprio (clone): a busca e o `bibliotecaAberta` olham a biblioteca inteira.
const owner = bancoProprioParaDdl();
beforeAll(() => esvaziarBiblioteca(owner.pool));
const app = makeDb(owner.appUrl);
afterAll(() => app.pool.end());

const variante = (codigo: string, extra: Partial<PlanoConteudo>, base = planoFicticioA()) => aprovadoComCodigo({ ...base, ...extra }, codigo);
const HAS18 = variante('has-1800', { titulo: 'Hipertensão 1800', objetivo: 'emagrecimento', condicao: 'hipertensao', energiaKcal: 1800, descricao: 'Menos sal.' });
const HAS20 = variante('has-2000', { titulo: 'Hipertensão 2000', objetivo: 'emagrecimento', condicao: 'hipertensao', energiaKcal: 2000 });
const VEG = variante('veg-1400', { titulo: 'Vegano equilibrado', energiaKcal: 1400, descricao: 'Fibra 100% vegetal.' }, planoFicticioB());
const ANTIGO = variante('antigo', { titulo: 'Aposentado', energiaKcal: 1600 });
const codigos = async (f: FiltroBiblioteca, o: { metaKcal?: number | null } = {}) => (await buscarNaBiblioteca(f, o, app.db)).map((p) => p.codigo);

describe('biblioteca vazia', () => {
  it('não está aberta e a busca não devolve nada', async () => {
    expect(await bibliotecaAberta(app.db)).toBe(false);
    expect(await buscarNaBiblioteca({}, {}, app.db)).toEqual([]);
  });
});

describe('busca e prévia', () => {
  beforeAll(async () => {
    await carregarBiblioteca(owner.pool, [HAS18, HAS20, VEG, ANTIGO]);
    await owner.pool.query(`update biblioteca_planos set retirado_em = now() where codigo = 'antigo'`);
  });
  const usos = (codigo: string, total: number, dia: string, acao: string) =>
    owner.pool.query(
      // o gatilho do contador só aceita a sessão nutri: o dono liga o papel na própria instrução
      `with papel as (select set_config('app.role', 'nutri', true)) insert into biblioteca_usos (plano_id, dia, acao, total)
       select p.id, $2::date, $3, $4 from biblioteca_planos p, papel where p.codigo = $1`,
      [codigo, dia, acao, total],
    );

  it('aberta; retirado some da lista e da prévia; o cartão traz refeições e "contém"', async () => {
    expect(await bibliotecaAberta(app.db)).toBe(true);
    expect(await codigos({})).toEqual(['has-1800', 'has-2000', 'veg-1400']);
    expect((await buscarNaBiblioteca({ energiaKcal: 1800 }, {}, app.db))[0]).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      codigo: 'has-1800', titulo: 'Hipertensão 1800', descricao: expect.any(String),
      objetivo: 'emagrecimento', condicao: 'hipertensao', padrao: 'onivoro', energiaKcal: 1800, refeicoes: 5,
      contem: ['leite', 'gluten', 'ovo', 'peixe'],
    });
    expect(await previaDaBiblioteca('antigo', app.db)).toBeNull();
    expect(await previaDaBiblioteca('nao-existe', app.db)).toBeNull();
    expect(await previaDaBiblioteca('x\u0000', app.db)).toBeNull();
  });

  it('texto sem acento e sem maiúscula, no título ou na descrição; "%" e "_" são texto literal', async () => {
    expect(await codigos({ texto: 'hipertensao' })).toEqual(['has-1800', 'has-2000']);
    expect(await codigos({ texto: 'HIPERTENSÃO 2000' })).toEqual(['has-2000']);
    expect(await codigos({ texto: 'menos sal' })).toEqual(['has-1800']);
    expect(await codigos({ texto: '%' })).toEqual(['veg-1400']);
    expect(await codigos({ texto: '100%' })).toEqual(['veg-1400']);
    expect(await codigos({ texto: '_' })).toEqual([]);
    expect(await codigos({ texto: '   ' })).toHaveLength(3);
  });

  it('os filtros combinam', async () => {
    expect(await codigos({ condicao: 'hipertensao', energiaKcal: 2000 })).toEqual(['has-2000']);
    expect(await codigos({ objetivo: 'emagrecimento', texto: '1800' })).toEqual(['has-1800']);
    expect(await codigos({ padrao: 'vegano' })).toEqual(['veg-1400']);
    expect(await codigos({ padrao: 'vegano', condicao: 'hipertensao' })).toEqual([]);
  });

  it('ordem: mais usados (as duas ações, todos os dias) primeiro; empate por título e energia', async () => {
    await usos('veg-1400', 1, '2000-01-01', 'paciente');
    await usos('veg-1400', 1, '2000-01-02', 'modelo');
    await usos('has-2000', 1, '2000-01-01', 'modelo');
    expect(await codigos({})).toEqual(['veg-1400', 'has-2000', 'has-1800']);
  });

  it('empate em uso e título: a energia decide, mesmo com os códigos na ordem contrária', async () => {
    await carregarBiblioteca(owner.pool, [variante('empate-a', { titulo: 'Empate', energiaKcal: 1900 }), variante('empate-z', { titulo: 'Empate', energiaKcal: 1500 })]);
    expect(await codigos({ texto: 'empate' })).toEqual(['empate-z', 'empate-a']);
    await owner.pool.query(`update biblioteca_planos set retirado_em = now() where codigo like 'empate-%'`);
  });

  it('prévia: o valor que a fonte não tem vem marcado, com a fonte, e não como zero medido', async () => {
    const p = (await previaDaBiblioteca('has-1800', app.db))!;
    const itens = p.refeicoes.flatMap((r) => r.itens.flatMap((i) => [i, ...i.substituicoes]));
    for (const i of itens) {
      expect(i.fonte).toMatch(/^(taco|usda)$/);
      expect(i.semValor).toEqual((['kcal', 'proteinaG', 'carboidratoG', 'lipidioG', 'fibraG'] as const).filter((c) => i.porCem[c] === null));
    }
    // o leite do USDA e o óleo da TACO: há item com valor faltando na própria base
    expect(itens.some((i) => i.semValor.length > 0)).toBe(true);
    expect(new Set(itens.map((i) => i.fonte))).toEqual(new Set(['taco', 'usda']));
  });

  it('com a meta do paciente, a energia mais próxima vem antes e nenhum plano some', async () => {
    expect(await codigos({}, { metaKcal: 1850 })).toEqual(['has-1800', 'has-2000', 'veg-1400']);
    expect(await codigos({}, { metaKcal: 1450 })).toEqual(['veg-1400', 'has-1800', 'has-2000']);
    expect(await codigos({}, { metaKcal: null })).toEqual(['veg-1400', 'has-2000', 'has-1800']);
  });

  it('prévia: refeições, itens com medida, substituições, totais por refeição e do dia, sem o nome nem o CRN de quem revisou', async () => {
    const p = (await previaDaBiblioteca('has-1800', app.db))!;
    expect(p).toMatchObject({ codigo: 'has-1800', titulo: 'Hipertensão 1800', descricao: 'Menos sal.', versao: 1, revisadoEm: '2000-01-01', orientacoes: 'Texto fictício de teste.', fontes: ['Fonte fictícia de teste'] });
    expect(p.refeicoes.map((r) => [r.nome, r.horario])).toEqual([
      ['Café da manhã', '07:00'], ['Lanche da manhã', '10:00'], ['Almoço', '12:30'], ['Lanche da tarde', '16:00'], ['Jantar', '19:30'],
    ]);
    const [primeiro] = p.refeicoes[0].itens;
    expect(primeiro).toMatchObject({ quantidadeG: 50, medidaCaseiraTxt: null, substituicoes: [{ quantidadeG: 150 }] });
    expect(primeiro.nome).toEqual(expect.any(String));
    expect(primeiro.substituicoes[0].totais.kcal).toBeGreaterThan(0);
    // a substituição não soma
    expect(p.refeicoes[0].totais).toEqual(totalDosItens(p.refeicoes[0].itens.map((i) => ({ id: i.nome, quantidadeG: i.quantidadeG, porCem: i.porCem, substituiItemId: null }))));
    expect(p.totais).toEqual(totalDoDia(p.refeicoes.map((r) => ({ itens: r.itens.map((i) => ({ id: i.nome, quantidadeG: i.quantidadeG, porCem: i.porCem, substituiItemId: null })) }))));
    expect(p.totais.kcal).toBeGreaterThan(1000);
    expect(JSON.stringify(p)).not.toMatch(/Pessoa Fictícia|CRN-0|revisadoPor|"crn"|hash/);
  });
});
