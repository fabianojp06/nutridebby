import { describe, expect, it } from 'vitest';
import { DIAS_UTEIS_DE_COMPENSACAO, ehDiaUtil, feriadosBancarios, pascoa, somarDiasUteis } from './dias-uteis';

describe('pascoa', () => {
  it.each([[2027, '2027-03-28'], [2028, '2028-04-16'], [2026, '2026-04-05'], [2030, '2030-04-21']])('%i → %s', (ano, esperado) => {
    expect(pascoa(ano)).toBe(esperado);
  });
});

describe('feriadosBancarios', () => {
  it('2027: Carnaval, Sexta-feira Santa, Corpus Christi, Consciência Negra e 31/12', () => {
    const f = feriadosBancarios(2027);
    for (const d of ['2027-02-08', '2027-02-09', '2027-03-26', '2027-05-27', '2027-11-20', '2027-12-31', '2027-01-01', '2027-04-21']) {
      expect(f.has(d)).toBe(true);
    }
    expect(f.has('2027-02-10')).toBe(false); // quarta de cinzas
    expect(f.size).toBe(14);
  });
});

describe('ehDiaUtil', () => {
  it('fim de semana e feriado não são', () => {
    expect(ehDiaUtil('2027-02-05')).toBe(true); // sexta
    expect(ehDiaUtil('2027-02-06')).toBe(false); // sábado
    expect(ehDiaUtil('2027-02-07')).toBe(false); // domingo
    expect(ehDiaUtil('2027-02-08')).toBe(false); // Carnaval
  });
});

// Review Focus 4
describe('somarDiasUteis', () => {
  it.each([
    ['2027-02-05', 3, '2027-02-12'],
    ['2027-01-08', 3, '2027-01-13'],
    ['2027-12-29', 3, '2028-01-04'],
    ['2027-02-05', 0, '2027-02-05'],
  ] as const)('(%s, %i) → %s', (iso, n, esperado) => {
    expect(somarDiasUteis(iso, n)).toBe(esperado);
  });
  it('a compensação do boleto é de 3 dias úteis', () => {
    expect(DIAS_UTEIS_DE_COMPENSACAO).toBe(3);
  });
});
