import { describe, expect, it } from 'vitest';
import type { AlimentoEncontrado } from '@/modules/alimentos/busca';
import { totalDoRecordatorio } from '@/modules/recordatorio/calculo';
import { errosParaOEstado, estadoInicial, gramasDoItem, idDoCampo, itemDoAlimento, itemSemCadastro, paraCalculo, paraEnvio, refeicaoVazia, rotuloDaRefeicao } from './estado';

const pao: AlimentoEncontrado = {
  id: '11111111-1111-4111-8111-111111111111', nome: 'Pão francês', nomeOriginal: null, grupo: 'Cereais', fonte: 'taco', origem: 'TACO',
  porCem: { kcal: 300, proteinaG: 8, carboidratoG: 58, lipidioG: 3, fibraG: 2 }, micros: {},
  medidas: [{ id: null, origem: 'IBGE', nome: 'unidade', plural: 'unidades', gramas: 50 }],
};

describe('estado do editor do recordatório', () => {
  it('gramas pelo texto ou pela medida; erro vira nulo', () => {
    const i = itemDoAlimento(pao, 'a');
    expect(gramasDoItem({ ...i, quantidadeTexto: '150,5' })).toBe(150.5);
    expect(gramasDoItem({ ...i, quantidadeTexto: '0' })).toBeNull();
    expect(gramasDoItem({ ...i, quantidadeTexto: '5001' })).toBeNull();
    expect(gramasDoItem({ ...i, medida: { nome: 'unidade', plural: 'unidades', gramas: 50 }, qtdTexto: '2' })).toBe(100);
    expect(gramasDoItem({ ...i, medida: { nome: 'unidade', plural: 'unidades', gramas: 50 }, qtdTexto: '101' })).toBeNull();
    expect(gramasDoItem(itemSemCadastro('b'))).toBeNull();
  });

  it('o total do cliente conta o sem cadastro à parte e usa as gramas da tela', () => {
    const r = { ...refeicaoVazia('Almoço', 'r'), itens: [{ ...itemDoAlimento(pao, 'a'), quantidadeTexto: '200' }, { ...itemSemCadastro('b'), descricao: 'Suco' }] };
    const t = totalDoRecordatorio(paraCalculo({ diaRelatado: '2026-12-01', diaAtipico: false, observacao: '', refeicoes: [r] }));
    expect(t.total.kcal).toBe(600);
    expect(t.semCalculo).toBe(1);
  });

  it('paraEnvio: gramas digitados, medida com a quantidade, sem cadastro só com a descrição', () => {
    const a = { ...itemDoAlimento(pao, 'a'), quantidadeTexto: '80', preparo: 'frito' };
    const m = { ...itemDoAlimento(pao, 'm'), medida: { nome: 'unidade', plural: 'unidades', gramas: 50 }, qtdTexto: '1,5' };
    const s = { ...itemSemCadastro('s'), descricao: 'Bolo' };
    const e = paraEnvio({ diaRelatado: '2026-12-01', diaAtipico: true, observacao: 'x', refeicoes: [{ ...refeicaoVazia('Outro', 'r'), refeicaoNome: 'Pré-treino', horario: '10:00', itens: [a, m, s] }] });
    expect(e.refeicoes[0]).toMatchObject({ refeicao: 'Outro', refeicaoNome: 'Pré-treino', horario: '10:00' });
    expect(e.refeicoes[0].itens).toEqual([
      { id: 'a', foodId: pao.id, quantidadeG: '80', medida: null, preparo: 'frito' },
      { id: 'm', foodId: pao.id, quantidadeG: null, medida: { nome: 'unidade', plural: 'unidades', gramas: 50, qtd: 1.5 }, preparo: '' },
      { id: 's', foodId: null, descricao: 'Bolo' },
    ]);
  });

  it('estadoInicial em branco: o dia sugerido e uma refeição vazia; rótulo com o horário', () => {
    const e = estadoInicial(null, '2026-12-01');
    expect(e).toMatchObject({ diaRelatado: '2026-12-01', diaAtipico: false, refeicoes: [{ refeicao: 'Café da manhã', itens: [] }] });
    expect(rotuloDaRefeicao({ ...e.refeicoes[0], horario: '07:30' })).toBe('Café da manhã · 07:30');
    expect(rotuloDaRefeicao({ ...e.refeicoes[0], refeicao: 'Outro', refeicaoNome: 'Pré-treino' })).toBe('Pré-treino');
  });

  it('erros por posição da refeição viram o id dela; o id do campo é estável', () => {
    const e = estadoInicial(null, '2026-12-01');
    expect(errosParaOEstado({ 'refeicao:0:horario': 'x', 'item:abc:quantidadeG': 'y', diaRelatado: 'z' }, e)).toEqual({
      [`refeicao:${e.refeicoes[0].id}:horario`]: 'x', 'item:abc:quantidadeG': 'y', diaRelatado: 'z',
    });
    expect(idDoCampo('item:abc:quantidadeG')).toBe('c-item-abc-quantidadeG');
  });
});
