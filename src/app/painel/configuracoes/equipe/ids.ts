/** O id da linha (o foco volta a ela depois de uma ação da linha, §7.2). Fora do módulo cliente (`linha.tsx`): a página
 * (servidor) o usa (`src/lib/fronteira-use-client.test.ts`). */
export const idDaLinha = (id: string) => `membro-${id}`;
