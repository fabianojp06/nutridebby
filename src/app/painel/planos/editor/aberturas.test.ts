import { describe, expect, it } from 'vitest';
import { alternarRefeicao, comTodos, itemComErro, ondeFicaOCampo, paineisComErro, refeicaoComErro } from './aberturas';
import type { RefeicaoEstado } from './estado';

const R1 = '00000000-0000-4000-8000-0000000000a1';
const R2 = '00000000-0000-4000-8000-0000000000a2';
const ITEM = '00000000-0000-4000-8000-0000000000b1';
const item = { id: ITEM, medida: null, qtdTexto: '', quantidadeTexto: '100', substituiItemId: null } as unknown as RefeicaoEstado['itens'][number];
const refeicao = (o: Partial<RefeicaoEstado> = {}) => ({ id: R1, nome: 'Almoço', diasSemana: ['seg'], itens: [item], ...o }) as unknown as RefeicaoEstado;

describe('alternarRefeicao', () => {
  it('no computador abre sem fechar as outras; no celular, uma por vez', () => {
    expect([...alternarRefeicao(new Set([R1]), R2, false)]).toEqual([R1, R2]);
    expect([...alternarRefeicao(new Set([R1]), R2, true)]).toEqual([R2]);
  });
  it('fecha a que está aberta, nos dois', () => {
    for (const umaPorVez of [true, false]) expect([...alternarRefeicao(new Set([R1]), R1, umaPorVez)]).toEqual([]);
  });
});

describe('ondeFicaOCampo (o link do erro da publicação)', () => {
  const refeicoes = [{ id: R2, itens: [] }, { id: R1, itens: [{ id: ITEM }] }];
  it.each(['titulo', 'meta', 'macros'])('%s está na configuração', (id) => expect(ondeFicaOCampo(id, refeicoes)).toEqual({ tipo: 'configurar' }));
  it.each([['nome', 'dados'], ['horario', 'dados'], ['dias', 'dados'], ['receita', 'receita'], ['obs', 'obs'], ['descricao', null]])('<refeição>-%s abre a refeição e o painel %s', (campo, painel) =>
    expect(ondeFicaOCampo(`${R1}-${campo}`, refeicoes)).toEqual({ tipo: 'refeicao', id: R1, painel }));
  it('o campo do alimento abre só a refeição dele', () => expect(ondeFicaOCampo(`${ITEM}-g`, refeicoes)).toEqual({ tipo: 'refeicao', id: R1, painel: null }));
  it('campo sempre à vista ou de fora do plano: nada a abrir', () => {
    expect(ondeFicaOCampo('orientacoes', refeicoes)).toBeNull();
    expect(ondeFicaOCampo('00000000-0000-4000-8000-0000000000ff-nome', refeicoes)).toBeNull();
  });
});

describe('o que tem erro não fica escondido', () => {
  it('quantidade que não dá para calcular e erro do servidor no item', () => {
    expect(itemComErro(item, {})).toBe(false);
    expect(itemComErro({ ...item, quantidadeTexto: 'abc' }, {})).toBe(true);
    expect(itemComErro(item, { [`item:${ITEM}:foodId`]: 'x' })).toBe(true);
  });
  it('refeição sem dia, com erro dela ou de um item; no texto livre os itens não contam', () => {
    expect(refeicaoComErro(refeicao(), false, {})).toBe(false);
    expect(refeicaoComErro(refeicao({ diasSemana: [] }), false, {})).toBe(true);
    expect(refeicaoComErro(refeicao(), false, { [`refeicao:${R1}:nome`]: 'x' })).toBe(true);
    const ruim = refeicao({ itens: [{ ...item, quantidadeTexto: '' }] });
    expect(refeicaoComErro(ruim, false, {})).toBe(true);
    expect(refeicaoComErro(ruim, true, {})).toBe(false);
  });
});

describe('o que abre por causa de um erro', () => {
  it('cada erro da refeição abre o painel do campo; fora do dia filtrado, o dos dias', () => {
    expect(paineisComErro(refeicao(), {}, null)).toEqual([]);
    expect(paineisComErro(refeicao(), { [`refeicao:${R1}:horario`]: 'x', [`refeicao:${R1}:receita`]: 'x', [`refeicao:${R1}:observacao`]: 'x' }, null)).toEqual(['dados', 'receita', 'obs']);
    expect(paineisComErro(refeicao({ diasSemana: [] }), {}, null)).toEqual(['dados']);
    expect(paineisComErro(refeicao({ diasSemana: [1] }), {}, 1)).toEqual([]);
    expect(paineisComErro(refeicao({ diasSemana: [1] }), {}, 2)).toEqual(['dados']);
  });
  it('entra no conjunto do que está aberto; sem nada a somar, o mesmo objeto (não repete o render)', () => {
    const abertas = new Set([R1]);
    expect(comTodos(abertas, [R1])).toBe(abertas);
    expect([...comTodos(abertas, [R2])]).toEqual([R1, R2]);
  });
});
