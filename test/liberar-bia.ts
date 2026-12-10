import { LEITURA_BIOIMPEDANCIA } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21B (LB-D39): troca `LEITURA_BIOIMPEDANCIA.liberada` só dentro de `fn` e restaura num `finally`, também com exceção.
 * `leituraBiaLiberada()` lê a constante na hora da chamada, então acompanha. Só nos testes. Chamadas SOBREPOSTAS (dois pedidos
 * em paralelo com `Promise.all`) restauram só quando a última termina: o valor de antes é o da primeira a entrar, não o da
 * segunda (que veria o valor trocado e o deixaria assim para os testes seguintes). Sobrepor `Liberada` com `Desligada` na mesma
 * hora não é suportado (vale o da última a entrar).
 *
 * PR 4 (10/12/2026): a constante é `true` no código. `comLeituraBiaLiberada` virou a forma explícita (e segue valendo se alguém
 * desligar a constante de novo); `comLeituraBiaDesligada` é o que os testes de "função desligada" (a volta atrás) usam.
 */
let abertas = 0;
let valorDeAntes = false;
async function comValor<T>(valor: boolean, fn: () => T | Promise<T>): Promise<T> {
  if (abertas++ === 0) valorDeAntes = LEITURA_BIOIMPEDANCIA.liberada;
  LEITURA_BIOIMPEDANCIA.liberada = valor;
  try {
    return await fn();
  } finally {
    if (--abertas === 0) LEITURA_BIOIMPEDANCIA.liberada = valorDeAntes;
  }
}
export const comLeituraBiaLiberada = <T>(fn: () => T | Promise<T>): Promise<T> => comValor(true, fn);
export const comLeituraBiaDesligada = <T>(fn: () => T | Promise<T>): Promise<T> => comValor(false, fn);
