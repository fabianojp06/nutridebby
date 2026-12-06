/**
 * Apêndice A da spec (validar com a nutricionista, P-08). Funções puras: o servidor calcula o que
 * grava; o navegador usa as mesmas para a prévia ao vivo. Unidades: kg, cm, anos, mm.
 *
 * Plano 21 (T2): a composição corporal (`Sexo`, `DOBRAS`, `siri`, `densidadeJP`, `calcularGordura`, os protocolos…) mora em
 * `formulas-composicao.ts` e volta daqui por reexport, para os importadores de hoje. Nenhum arquivo puro importa este.
 * Plano 21 (T9): o gasto energético (`tmb`, `FORMULAS_TMB`, `FATOR_MIN`/`FATOR_MAX`, `gastoTotal`, `kcal`, `compararTmb` e as
 * 11 fórmulas) mora em `formulas-gasto.ts` e volta daqui pelo mesmo reexport.
 */
export * from './formulas-composicao';
export * from './formulas-gasto';

/** IMC = P / (A/100)². */
export function imc(pesoKg: number, alturaCm: number): number {
  const m = alturaCm / 100;
  return pesoKg / (m * m);
}
