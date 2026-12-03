import { semInvalidosNoBanco } from '@/lib/texto-seguro';

/**
 * O texto digitado como o banco vai guardá-lo (rodadas da T9 e da T10): sem NUL nem surrogate sem par (SUS-109), a quebra de
 * linha do formulário (`\r\n`, ou `\r` sozinho) como `\n` — o `maxLength` e o contador do campo contam a quebra como 1 — e
 * sem espaços nas pontas. Do envio (`textoDoEnvio`), do recado (`validarRecado`) e do contador do recado no cliente: módulo
 * neutro, sem import de servidor.
 */
export const textoDoFormulario = (s: string): string => semInvalidosNoBanco(s).replace(/\r\n?/g, '\n').trim();
