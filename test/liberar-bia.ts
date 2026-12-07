import { LEITURA_BIOIMPEDANCIA } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21B (LB-D39): liga `LEITURA_BIOIMPEDANCIA.liberada` só dentro de `fn` e restaura num `finally`, também com exceção.
 * `leituraBiaLiberada()` lê a constante na hora da chamada, então acompanha. Só nos testes.
 */
export async function comLeituraBiaLiberada<T>(fn: () => T | Promise<T>): Promise<T> {
  const antes = LEITURA_BIOIMPEDANCIA.liberada;
  LEITURA_BIOIMPEDANCIA.liberada = true;
  try {
    return await fn();
  } finally {
    LEITURA_BIOIMPEDANCIA.liberada = antes;
  }
}
