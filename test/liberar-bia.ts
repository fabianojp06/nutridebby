import { LEITURA_BIOIMPEDANCIA } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21B (LB-D39): liga `LEITURA_BIOIMPEDANCIA.liberada` só dentro de `fn` e restaura num `finally`, também com exceção.
 * `leituraBiaLiberada()` lê a constante na hora da chamada, então acompanha. Só nos testes. Chamadas SOBREPOSTAS (dois pedidos
 * em paralelo com `Promise.all`) restauram só quando a última termina: o valor de antes é o da primeira a entrar, não o da
 * segunda (que veria `true` e o deixaria ligado para os testes seguintes).
 */
let abertas = 0;
let valorDeAntes = false;
export async function comLeituraBiaLiberada<T>(fn: () => T | Promise<T>): Promise<T> {
  if (abertas++ === 0) valorDeAntes = LEITURA_BIOIMPEDANCIA.liberada;
  LEITURA_BIOIMPEDANCIA.liberada = true;
  try {
    return await fn();
  } finally {
    if (--abertas === 0) LEITURA_BIOIMPEDANCIA.liberada = valorDeAntes;
  }
}
