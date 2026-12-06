import { describe, expect, it } from 'vitest';
import { totalDosItens, totalMicros, type Nutrientes } from '@/modules/plano-alimentar/calculo';
import { avisoSemCalculo, comparacaoDoRecordatorio, microsDoRecordatorio, porRefeicao, totalDoRecordatorio, type ItemDoRecordatorio } from './calculo';

/** CS-522 (RN-542): a conta do recordatório é a do plano alimentar, com o mesmo arredondamento. */
const pao = { kcal: 300.333, proteinaG: 8.1234, carboidratoG: 58.9, lipidioG: 3.14159, fibraG: 2.2 };
const cafe = { kcal: 2.0, proteinaG: 0.12, carboidratoG: 0.3, lipidioG: 0, fibraG: 0 };
const semKcal = { kcal: null, proteinaG: 1, carboidratoG: 2, lipidioG: 3, fibraG: null };
const item = (id: string, quantidadeG: number | null, porCem: ItemDoRecordatorio['porCem'], micros: ItemDoRecordatorio['micros'] = null): ItemDoRecordatorio => ({ id, quantidadeG, porCem, micros });

describe('totalDoRecordatorio (CS-522, RN-542)', () => {
  it('os mesmos itens e gramas dão o mesmo Nutrientes de totalDosItens do plano', () => {
    const itens = [item('a', 50, pao), item('b', 150.55, cafe), item('c', 33.3, pao)];
    const doPlano = totalDosItens(itens.map((i) => ({ id: i.id, quantidadeG: i.quantidadeG, porCem: i.porCem!, substituiItemId: null })));
    expect(totalDoRecordatorio(itens).total).toEqual(doPlano);
    expect(totalDoRecordatorio(itens).semCalculo).toBe(0);
  });

  it('item sem cadastro fica fora do total e é contado; quantidade nula também', () => {
    const t = totalDoRecordatorio([item('a', 100, pao), item('b', null, null), item('c', null, pao)]);
    expect(t.semCalculo).toBe(2);
    expect(t.total).toEqual(totalDoRecordatorio([item('a', 100, pao)]).total);
    expect(avisoSemCalculo(0)).toBeNull();
    expect(avisoSemCalculo(1)).toBe('1 item sem cálculo');
    expect(avisoSemCalculo(2)).toBe('2 itens sem cálculo');
  });

  it('semValor como no plano: o valor ausente conta 0 e o item entra na contagem do nutriente', () => {
    const t = totalDoRecordatorio([item('a', 100, semKcal), item('b', 100, pao)]);
    expect(t.semValor).toEqual({ kcal: 1, proteinaG: 0, carboidratoG: 0, lipidioG: 0, fibraG: 1 });
    expect(t.total.kcal).toBe(totalDoRecordatorio([item('b', 100, pao)]).total.kcal);
  });

  it('por refeição e do dia somam o mesmo (cada refeição é a conta do plano)', () => {
    const r1 = [item('a', 50, pao)];
    const r2 = [item('b', 150, cafe), item('c', 20, pao)];
    const [t1, t2] = porRefeicao([{ itens: r1 }, { itens: r2 }]);
    expect(t1.total).toEqual(totalDoRecordatorio(r1).total);
    expect(t2.total).toEqual(totalDoRecordatorio(r2).total);
    const dia: Nutrientes = totalDoRecordatorio([...r1, ...r2]).total;
    expect(dia.kcal).toBeCloseTo(t1.total.kcal + t2.total.kcal, 4);
  });
});

describe('microsDoRecordatorio (RN-235, RN-236)', () => {
  it('soma pelo catálogo do plano e conta os itens sem valor do nutriente', () => {
    const itens = [item('a', 200, pao, { calcio_mg: 10, ferro_mg: null }), item('b', 50, cafe, { calcio_mg: 4 }), item('c', null, null)];
    const m = microsDoRecordatorio(itens, ['calcio_mg', 'ferro_mg'] as const);
    const doPlano = totalMicros(
      [{ itens: itens.slice(0, 2).map((i) => ({ id: i.id, quantidadeG: i.quantidadeG, porCem: i.porCem!, substituiItemId: null, micros: i.micros })) }],
      ['calcio_mg', 'ferro_mg'] as const,
    );
    expect(m).toEqual(doPlano);
    expect(m.calcio_mg.total).toBe(22);
    expect(m.ferro_mg.semValor).toBe(2);
  });
});

describe('comparacaoDoRecordatorio (RN-543)', () => {
  it('as duas linhas com o texto da spec; a faixa pelo indicador do plano', () => {
    const c = comparacaoDoRecordatorio(1710, 1800, 2050);
    expect(c.meta).toBe('Meta do plano: 1800 kcal · Dentro da meta (−5%)');
    expect(c.get).toBe('Último gasto energético: 2050 kcal (−340 kcal)');
    expect(c.faixa).toBe('verde');
    expect(comparacaoDoRecordatorio(2100, 1800, 1800).get).toBe('Último gasto energético: 1800 kcal (+300 kcal)');
  });

  it('sem plano publicado ou sem GET, a linha some', () => {
    expect(comparacaoDoRecordatorio(1500, null, null)).toEqual({ meta: null, get: null, faixa: null });
    expect(comparacaoDoRecordatorio(1500, 1800, null).get).toBeNull();
    expect(comparacaoDoRecordatorio(1500, null, 2000).meta).toBeNull();
  });
});
