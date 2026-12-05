/**
 * Plano 28 (§7.1): o id do formulário do editor do site. Módulo puro, sem `'use client'`: a página (servidor) põe
 * `form={ID_DO_EDITOR}` nos botões de fora do formulário — um valor exportado de um módulo `'use client'` chega ao servidor
 * como referência de cliente, não como o texto, e "Publicar site" ficava sem `form=` (revisão de interface da T5, C1;
 * guarda em `src/lib/fronteira-use-client.test.ts`).
 */
export const ID_DO_EDITOR = 'site-editor';
