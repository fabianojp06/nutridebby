import { LEITURA_BIOIMPEDANCIA } from '@/modules/pacientes/antropometria-constantes';

/**
 * Plano 21B (LB-D39, RN-663): a única porta de leitura da liberação da leitura do relatório da balança. SÓ SERVIDOR: nenhum
 * arquivo `'use client'` importa este (nem `LEITURA_BIOIMPEDANCIA`); o formulário recebe o resultado por props. A constante é
 * lida NA HORA da chamada, nunca desestruturada no carregamento do módulo, para o `test/liberar-bia.ts` valer. Com `false`
 * (PR 1 a PR 3), nenhuma tela do paciente ou da nutricionista muda e todo pedido grava a 1.1 e toda ativação, a 1.2.
 */
export function leituraBiaLiberada(): boolean {
  return LEITURA_BIOIMPEDANCIA.liberada === true;
}
