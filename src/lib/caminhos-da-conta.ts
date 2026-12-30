/**
 * E2-05: caminho sem dependências, lido por `session-rules.ts` e por `src/modules/assinatura/acesso.ts` (as rotas do "só
 * exportar"). Morar aqui evita o ciclo session-rules → acesso → session-rules (a lista de rotas leria a constante antes de
 * ela existir). `session-rules.ts` reexporta: os chamadores continuam importando de lá.
 */
export const SECURITY_PATH = '/conta/seguranca';
