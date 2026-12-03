import { semInvalidosNoBanco } from './texto-seguro';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Texto digitado: sem espaços nas pontas e com um espaço só entre palavras. Não-texto → ''.
 * SUS-110 (regra 3): antes de tudo, o NUL vira espaço ("Ana\u0000Souza" → "Ana Souza": separa palavras, como os outros
 * controles que `\s` junta) e o surrogate sem par sai (`semInvalidosNoBanco`) — o Postgres recusaria os dois com um trecho
 * do texto no log e no erro. Quem corta o resultado (`.slice`) limpa de novo: o corte pode deixar meio emoji no fim.
 */
export const normalizarTexto = (v: unknown): string =>
  typeof v === 'string' ? semInvalidosNoBanco(v.replace(/\u0000/g, ' ')).trim().replace(/\s+/g, ' ') : '';

/** Tamanho em caracteres como o `char_length` do Postgres conta (code points): um emoji conta 1, não 2 unidades UTF-16. */
export const caracteres = (s: string): number => [...s].length;

/**
 * `maxLength` de um campo cujo limite o servidor confere por `caracteres` (SUS-114): o navegador conta unidades UTF-16 e
 * um caractere ocupa no máximo 2, então o dobro nunca barra um texto que cabe no limite; acima dele, vale a mensagem do
 * servidor. A caixa continua com um teto (nada de colar um texto sem fim).
 */
export const maxLengthPorCaracteres = (limite: number): number => 2 * limite;
