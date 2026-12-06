/**
 * RNF-08 / §7 privacy_requests: prazo de resposta ao titular. Arquivo sem import (Plano 21, AF-D76): o portal
 * (`portal/meus-dados.ts`) lê o prazo daqui, sem alcançar `lgpd.ts`, que importa os arquivos da avaliação física
 * (guarda RN-351 em `avaliacao-guardas.test.ts`). `lgpd.ts` reexporta.
 */
export const PRAZO_RESPOSTA_DIAS = 15;
