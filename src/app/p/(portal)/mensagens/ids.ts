/** Rodada da T7 (I1): o aviso de urgência do topo (RN-450) descreve o campo (`aria-describedby`), junto com o erro. Fora do
 * módulo cliente (`conversa-portal.tsx`): a página (servidor) usa o id, e um valor exportado de um módulo `'use client'` não
 * chega ao servidor como valor (`src/lib/fronteira-use-client.test.ts`). */
export const ID_AVISO_URGENCIA = 'aviso-urgencia';
