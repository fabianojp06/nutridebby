import { arredondar } from '@/lib/numero';
import type { Sexo } from './formulas-composicao';

/**
 * Apêndice A da spec (validar com a nutricionista, P-08). Funções puras: o servidor calcula o que
 * grava; o navegador usa as mesmas para a prévia ao vivo. Unidades: kg, cm, anos, mm.
 *
 * Plano 21 (T2): a composição corporal (`Sexo`, `DOBRAS`, `siri`, `densidadeJP`, `calcularGordura`, os protocolos…) mora em
 * `formulas-composicao.ts` e volta daqui por reexport, para os importadores de hoje. Nenhum arquivo puro importa este.
 */
export * from './formulas-composicao';

/** IMC = P / (A/100)². */
export function imc(pesoKg: number, alturaCm: number): number {
  const m = alturaCm / 100;
  return pesoKg / (m * m);
}

export type FormulaTmb = 'harris_benedict' | 'mifflin' | 'fao_oms';
export const FORMULAS_TMB: readonly { id: FormulaTmb; nome: string }[] = [
  { id: 'harris_benedict', nome: 'Harris-Benedict' },
  { id: 'mifflin', nome: 'Mifflin-St Jeor' },
  { id: 'fao_oms', nome: 'FAO/OMS' },
];
export type DadosTmb = { sexo: Sexo; pesoKg: number; alturaCm: number; idade: number };

/** TMB em kcal, sem arredondar (RN-14 arredonda só na exibição, com `kcal`). */
export function tmb(f: FormulaTmb, d: DadosTmb): number {
  const { sexo, pesoKg: P, alturaCm: A, idade: I } = d;
  if (!Number.isFinite(I)) throw new RangeError('Idade inválida para o cálculo da TMB');
  switch (f) {
    case 'harris_benedict':
      return sexo === 'M' ? 66.47 + 13.75 * P + 5.003 * A - 6.755 * I : 655.1 + 9.563 * P + 1.85 * A - 4.676 * I;
    case 'mifflin':
      return 10 * P + 6.25 * A - 5 * I + (sexo === 'M' ? 5 : -161);
    case 'fao_oms':
      if (I < 18) throw new RangeError('FAO/OMS não se aplica a menores de 18 anos (RN-17)');
      if (I < 30) return sexo === 'M' ? 15.3 * P + 679 : 14.7 * P + 496;
      if (I < 60) return sexo === 'M' ? 11.6 * P + 879 : 8.7 * P + 829;
      return sexo === 'M' ? 13.5 * P + 487 : 10.5 * P + 596;
  }
}

export const FATOR_MIN = 1;
export const FATOR_MAX = 2.5;

/**
 * GET = TMB × fator (com a TMB sem arredondar), limpo do erro de ponto flutuante em 6 casas:
 * 1302,5 × 1,40 dá 1823,4999999999998 em JS, e o meio para cima (RN-14) sairia 1823 em vez de 1824.
 */
export const gastoTotal = (tmbKcal: number, fator: number): number => arredondar(tmbKcal * fator, 6);

/** RN-14: kcal inteiros, meio para cima — depois de limpar o resíduo de ponto flutuante (6 casas). */
export const kcal = (v: number): number => arredondar(arredondar(v, 6), 0);

export function compararTmb(d: DadosTmb): Record<FormulaTmb, number> {
  return { harris_benedict: tmb('harris_benedict', d), mifflin: tmb('mifflin', d), fao_oms: tmb('fao_oms', d) };
}
