import { describe, expect, it } from 'vitest';
import { adicionarCiclo, diferencaProporcional, periodoAposPagamento, precoDoCiclo, subtrairCiclo } from './periodo';

describe('precoDoCiclo', () => {
  it('lê o CATALOGO', () => {
    expect(precoDoCiclo('essencial', 'mensal')).toBe(4990);
    expect(precoDoCiclo('completo', 'anual')).toBe(139900);
  });
});

describe('adicionarCiclo', () => {
  it.each([
    ['2027-01-31', 'mensal', '2027-02-28'],
    ['2028-01-31', 'mensal', '2028-02-29'],
    ['2027-12-15', 'mensal', '2028-01-15'],
    ['2028-02-29', 'anual', '2029-02-28'],
    ['2027-03-01', 'anual', '2028-03-01'],
  ] as const)('(%s, %s) → %s', (iso, ciclo, esperado) => {
    expect(adicionarCiclo(iso, ciclo)).toBe(esperado);
  });
});

describe('subtrairCiclo', () => {
  it.each([
    ['2027-03-31', 'mensal', '2027-02-28'],
    ['2028-01-15', 'mensal', '2027-12-15'],
    ['2029-02-28', 'anual', '2028-02-28'],
    ['2028-02-29', 'anual', '2027-02-28'],
  ] as const)('(%s, %s) → %s', (iso, ciclo, esperado) => {
    expect(subtrairCiclo(iso, ciclo)).toBe(esperado);
  });
});

// Review Focus 3 (rev. 5): com o início gravado, não subtrairCiclo(periodoFim)
describe('diferencaProporcional', () => {
  it.each([
    ['essencial', 'consultorio', 'mensal', '2027-01-31', '2027-02-28', '2027-02-14', 2000],
    ['essencial', 'consultorio', 'mensal', '2027-01-28', '2027-02-28', '2027-02-14', 1806],
    ['consultorio', 'completo', 'mensal', '2028-02-10', '2028-03-10', '2028-02-25', 2413],
    ['essencial', 'consultorio', 'anual', '2027-03-01', '2028-03-01', '2027-09-01', 19890],
    ['essencial', 'consultorio', 'mensal', '2026-12-15', '2027-01-15', '2026-12-31', 1935],
    ['completo', 'essencial', 'mensal', '2027-01-31', '2027-02-28', '2027-02-14', 0],
    ['essencial', 'consultorio', 'mensal', '2027-01-31', '2027-02-28', '2027-02-28', 0],
  ] as const)('%s → %s (%s, %s a %s, hoje %s) = %i', (planoAtual, planoNovo, ciclo, periodoInicio, periodoFim, hoje, esperado) => {
    expect(diferencaProporcional({ planoAtual, planoNovo, ciclo, periodoInicio, periodoFim, hoje })).toBe(esperado);
  });
  it('mesmo plano dá 0', () => {
    expect(diferencaProporcional({ planoAtual: 'consultorio', planoNovo: 'consultorio', ciclo: 'mensal', periodoInicio: '2027-01-10', periodoFim: '2027-02-10', hoje: '2027-01-20' })).toBe(0);
  });
});

describe('periodoAposPagamento', () => {
  const p = (estado: Parameters<typeof periodoAposPagamento>[0]['estado'], periodoFim: string | null, hoje: string, ciclo: 'mensal' | 'anual' = 'mensal', pausaDe: Parameters<typeof periodoAposPagamento>[0]['pausaDe'] = null) =>
    periodoAposPagamento({ estado, pausaDe, periodoFim, ciclo, hoje });

  it('renovação de ativa mantém a data', () => {
    expect(p('ativa', '2027-02-10', '2027-02-05')).toEqual({ inicio: '2027-02-10', fim: '2027-03-10' });
  });
  it('em_atraso pago na tolerância mantém a data', () => {
    expect(p('em_atraso', '2027-02-10', '2027-02-14')).toEqual({ inicio: '2027-02-10', fim: '2027-03-10' });
  });
  it('(rev. 6) em_atraso longo (bloqueio desligado) começa no dia do pagamento', () => {
    expect(p('em_atraso', '2027-01-10', '2027-02-20')).toEqual({ inicio: '2027-02-20', fim: '2027-03-20' });
    expect(p('em_atraso', '2027-01-10', '2027-02-10')).toEqual({ inicio: '2027-02-10', fim: '2027-03-10' });
  });
  it('teste, so_exportar, encerrada e ativa sem período começam hoje', () => {
    expect(p('teste', null, '2027-01-20', 'anual')).toEqual({ inicio: '2027-01-20', fim: '2028-01-20' });
    expect(p('so_exportar', '2027-03-01', '2027-05-02')).toEqual({ inicio: '2027-05-02', fim: '2027-06-02' });
    expect(p('encerrada', '2027-03-01', '2027-05-02')).toEqual({ inicio: '2027-05-02', fim: '2027-06-02' });
    expect(p('ativa', null, '2027-05-02')).toEqual({ inicio: '2027-05-02', fim: '2027-06-02' });
  });
  it('(rev. 4) pausada decide pela pausaDe', () => {
    expect(p('pausada', '2027-02-10', '2027-03-01', 'mensal', 'em_atraso')).toEqual({ inicio: '2027-03-01', fim: '2027-04-01' });
    expect(p('pausada', '2027-03-10', '2027-03-01', 'mensal', 'ativa')).toEqual({ inicio: '2027-03-10', fim: '2027-04-10' });
    expect(p('pausada', '2027-02-10', '2027-03-01', 'mensal', 'ativa')).toEqual({ inicio: '2027-03-01', fim: '2027-04-01' });
  });
});
