import type { CodigoTextoFixo } from './constantes';

/**
 * CH-D84 (/code-review do PR 3, CR-1; RN-449, CH-D77): o socorro da recusa sem JS. A rota da foto volta à conversa com 303 e
 * `?erro=`; o código de risco do texto recusado NUNCA vai na URL (ela fica em log de proxy e no histórico: dado de saúde) —
 * vai num cookie flash, só com o código da lista fechada. O `src/proxy.ts` o lê na navegação para /p/mensagens, repassa o
 * código à página no cabeçalho interno `x-nd-socorro` (o do cliente é sempre apagado) e o apaga na resposta (primeira
 * leitura). Puro (sem import de servidor): o proxy importa.
 */
export const COOKIE_SOCORRO = 'nd-socorro';
/** O cabeçalho de requisição que o proxy monta para a página (nunca o do cliente). */
export const CABECALHO_SOCORRO = 'x-nd-socorro';
/** A conversa do app: o Path do cookie (só ela o recebe) e onde o proxy o consome. */
export const CAMINHO_SOCORRO = '/p/mensagens';
const MAX_AGE_S = 60;

/** A lista fechada: os textos fixos de detectarRisco (as chaves de RISCO_DO_TEXTO_FIXO; teste em socorro-flash.test.ts). */
export const CODIGOS_DO_SOCORRO = ['risco_emergencia', 'sintoma_agudo', 'risco_transtorno'] as const satisfies readonly CodigoTextoFixo[];

/** O código, se for da lista fechada; qualquer outra coisa (protótipo, grupo do risco, vazio) vira null. */
export function codigoDoSocorro(valor: unknown): CodigoTextoFixo | null {
  return typeof valor === 'string' && (CODIGOS_DO_SOCORRO as readonly string[]).includes(valor) ? (valor as CodigoTextoFixo) : null;
}

/**
 * `SameSite=Strict`: o 303 da rota e a navegação para a conversa são do mesmo site (formulário da própria conversa), e o
 * Chromium manda o cookie Strict nesse redirect (conferido com o Playwright na correção). `Secure` só com https (APP_URL).
 */
const atributos = (maxAge: number, secure: boolean) => `Path=${CAMINHO_SOCORRO}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;

export function cookieDoSocorro(codigo: CodigoTextoFixo, secure: boolean): string {
  return `${COOKIE_SOCORRO}=${codigo}; ${atributos(MAX_AGE_S, secure)}`;
}

/** Apaga na primeira leitura (o proxy, na resposta da página): mesmo Path e atributos, `Max-Age=0`. */
export function cookieDoSocorroApagado(secure: boolean): string {
  return `${COOKIE_SOCORRO}=; ${atributos(0, secure)}`;
}
