import { MSG_GOOGLE } from '@/modules/google-agenda/constantes';

/** Plano 29 (§4.1): os endereços da tela do Google Agenda. Puro: a página, as actions e o cliente leem daqui. */
export const TELA_DO_GOOGLE = '/painel/configuracoes/google-agenda';

type Valor = string | string[] | undefined;

/** `?ok=` conhecido → o texto da §6.2; qualquer outra coisa, nada (o texto nunca vem da URL). */
export function textoDoOk(v: Valor): string {
  return typeof v === 'string' && Object.hasOwn(MSG_GOOGLE.ok, v) ? MSG_GOOGLE.ok[v as keyof typeof MSG_GOOGLE.ok] : '';
}
export function textoDoErro(v: Valor): string {
  return typeof v === 'string' && Object.hasOwn(MSG_GOOGLE.erros, v) ? MSG_GOOGLE.erros[v as keyof typeof MSG_GOOGLE.erros] : '';
}
/** `?envio=<n>`: só dígitos, marcador do foco (nunca texto). */
export function marcadorDaUrl(v: Valor): string {
  return typeof v === 'string' && /^\d{1,20}$/.test(v) ? v : '';
}
/** O código `?ok=` quando é um dos conhecidos (a página decide o polling por ele). */
export function okDaUrl(v: Valor): keyof typeof MSG_GOOGLE.ok | null {
  return typeof v === 'string' && Object.hasOwn(MSG_GOOGLE.ok, v) ? (v as keyof typeof MSG_GOOGLE.ok) : null;
}
export const comOk = (ok: keyof typeof MSG_GOOGLE.ok) => `${TELA_DO_GOOGLE}?ok=${ok}&envio=${Date.now()}`;
