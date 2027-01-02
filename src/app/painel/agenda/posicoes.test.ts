import { describe, expect, it } from 'vitest';
import { posicoes } from './posicoes';

const b = (id: string, de: number, ate: number) => ({ id, de, ate });

describe('posicoes (blocos lado a lado na grade)', () => {
  it('seguidos, sem se encontrar: a largura toda', () => {
    expect(Object.fromEntries(posicoes([b('a', 480, 540), b('b', 540, 600)]))).toEqual({ a: { coluna: 0, colunas: 1 }, b: { coluna: 0, colunas: 1 } });
  });
  it('consulta dentro de um bloqueio: duas colunas, e a próxima consulta reaproveita a coluna livre', () => {
    expect(Object.fromEntries(posicoes([b('c1', 500, 530), b('bloqueio', 480, 720), b('c2', 540, 600)]))).toEqual({
      bloqueio: { coluna: 0, colunas: 2 }, c1: { coluna: 1, colunas: 2 }, c2: { coluna: 1, colunas: 2 },
    });
  });
  it('um encontro não estreita o resto do dia', () => {
    expect(posicoes([b('a', 480, 540), b('b', 500, 560), b('c', 600, 660)]).get('c')).toEqual({ coluna: 0, colunas: 1 });
  });
  it('bloco curto demais conta com a altura mínima da tela; dia vazio não dá erro', () => {
    expect(posicoes([b('a', 480, 485), b('b', 490, 520)]).get('b')).toEqual({ coluna: 1, colunas: 2 });
    expect(posicoes([]).size).toBe(0);
  });
});
