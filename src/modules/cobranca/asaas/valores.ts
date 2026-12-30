/**
 * Entrega 3: o NutriDeby guarda valores em centavos (inteiros); a API do Asaas recebe e devolve reais (número com casas
 * decimais). A conversão fica só aqui, na borda do cliente.
 */

export function paraReais(centavos: number): number {
  return centavos / 100;
}

export function paraCentavos(reais: number): number {
  return Math.round(reais * 100);
}
