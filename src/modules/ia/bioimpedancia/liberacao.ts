import { LEITURA_BIOIMPEDANCIA } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21B (LB-D39, RN-663): a única porta de leitura da liberação da leitura do relatório da balança. SÓ SERVIDOR: nenhum
 * arquivo `'use client'` importa este (nem `LEITURA_BIOIMPEDANCIA`); o formulário recebe o resultado por props. A constante é
 * lida NA HORA da chamada, nunca desestruturada no carregamento do módulo, para o `test/liberar-bia.ts` valer. Desde o PR 4
 * (#122, 10/12/2026) a constante é `true`: a função está ligada, mas só alcança quem aceitou o aditivo 1.3 (consultório) e a
 * autorização 1.2 (paciente). Com `false` (a volta atrás, `docs/operacao/ia.md`), nenhuma tela do paciente ou da nutricionista
 * muda e todo pedido grava a 1.1 e toda ativação, a 1.2.
 *
 * T8: `E2E_LIBERAR_BIA=1` (só E2E e conferência visual) liga a função no processo em que está, e só importa com a constante em
 * `false` (a volta atrás); com `true` ela já está ligada e a variável não muda nada. O `src/env.ts` a recusa em produção na
 * subida do app e do worker; aqui a recusa se repete ao ler (o worker e o app leem `process.env` direto: o worker não tem o
 * ambiente do app).
 */
export function leituraBiaLiberada(): boolean {
  if (LEITURA_BIOIMPEDANCIA.liberada === true) return true;
  // só com APP_URL definido, válido e local; ausente, vazio ou inválido conta como produção e recusa (app e worker)
  const url = process.env.APP_URL ?? '';
  const local = URL.canParse(url) && ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
  return process.env.E2E_LIBERAR_BIA === '1' && local;
}
