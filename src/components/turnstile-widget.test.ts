import { describe, expect, it } from 'vitest';
import { tamanhoDoTurnstile } from './turnstile-widget';

/** Plano 28 (T6b, I1): a 320 px o widget `normal` (300 px fixos) estoura o cartão; abaixo de 300 px, o `compact`. */
describe('tamanhoDoTurnstile', () => {
  it('menos de 300 px disponíveis: compact (150 px)', () => {
    expect(tamanhoDoTurnstile(0)).toBe('compact');
    expect(tamanhoDoTurnstile(256)).toBe('compact');
    expect(tamanhoDoTurnstile(299)).toBe('compact');
  });

  it('300 px ou mais: normal', () => {
    expect(tamanhoDoTurnstile(300)).toBe('normal');
    expect(tamanhoDoTurnstile(640)).toBe('normal');
  });
});
