import { urlDoApp } from '@/lib/url-do-app';
import { enderecosGoogle, type EnderecosGoogle } from './constantes';

export const CAMINHO_DA_TELA = '/painel/configuracoes/google-agenda';
export const CAMINHO_DO_RETORNO = '/api/painel/google-agenda/retorno';

export type Credenciais = { clientId: string; clientSecret: string; enderecos: EnderecosGoogle; appUrl: string; redirectUri: string };

/**
 * RN-629: as credenciais do Google do ambiente (app e worker). Sem as duas → `null` ("Indisponível": rotas 404 e job parado).
 * `GOOGLE_BASE_TESTE` troca os endereços pelo servidor falso (E2E, TN-D54; recusada em produção pelo `env.ts`).
 */
export function credenciaisDoGoogle(env: {
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_BASE_TESTE?: string;
  APP_URL: string;
}): Credenciais | null {
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) return null;
  return {
    clientId: env.GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
    enderecos: enderecosGoogle(env.GOOGLE_BASE_TESTE),
    appUrl: env.APP_URL,
    redirectUri: urlDoApp(env.APP_URL, CAMINHO_DO_RETORNO),
  };
}
