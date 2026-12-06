/*
 * Plano 29 (spec §4.1, §7): os endereços de "Formulários para imprimir". Puro (sem `'use client'` nem `'use server'`): a
 * página monta as âncoras das linhas, a action volta para elas e o editor do modelo leva a elas ("Imprimir em branco").
 */

export const TELA_FORMULARIOS = '/painel/configuracoes/formularios';

/** O `id` da linha (com `tabIndex={-1}`): a âncora leva o foco a ela. */
export const ancoraDaLinha = (modeloId: string | null) => (modeloId ? `modelo-${modeloId}` : 'avaliacao-fisica');

/** "Imprimir em branco" no editor do modelo: a tela com a linha do modelo em foco. */
export const imprimirEmBranco = (modeloId: string) => `${TELA_FORMULARIOS}?modelo=${modeloId}#${ancoraDaLinha(modeloId)}`;

/** `?envio=<n>` que a action põe na volta: só dígitos, usado como marcador do foco, nunca como texto na tela. */
export function marcadorDaUrl(v: string | string[] | undefined): string {
  return typeof v === 'string' && /^\d{1,20}$/.test(v) ? v : '';
}
