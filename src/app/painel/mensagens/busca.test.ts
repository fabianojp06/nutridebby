import { describe, expect, it } from 'vitest';
import { buscaDaUrl } from './lista';

// SUS-109 (regra 3): a busca da caixa e da "Nova conversa" vira parâmetro de SQL; o NUL daria 22021 com o termo (nome do
// paciente) no CONTEXT do erro. Sai antes, como o surrogate sem par.
describe('Plano 25 — buscaDaUrl sem caractere que o Postgres recusa', () => {
  it('tira o NUL e o surrogate sem par; mantém emoji, espaço interno e o corte em 100', () => {
    expect(buscaDaUrl({ busca: 'An\u0000a\ud800' })).toBe('Ana');
    expect(buscaDaUrl({ busca: ' Ana 😀 Maria ' })).toBe('Ana 😀 Maria');
    expect(buscaDaUrl({ busca: '\u0000' })).toBe('');
    expect(buscaDaUrl({})).toBe('');
    expect(buscaDaUrl({ busca: 'a'.repeat(150) })).toHaveLength(100);
  });
  it('re-revisão RLS da rodada da T9 (M2): corta em 100 pontos de código antes de sanear — o emoji na posição 100 fica inteiro, nunca metade', () => {
    expect(buscaDaUrl({ busca: `${'a'.repeat(99)}😀b` })).toBe(`${'a'.repeat(99)}😀`);
    expect([...buscaDaUrl({ busca: '😀'.repeat(150) })]).toHaveLength(100);
  });
});
