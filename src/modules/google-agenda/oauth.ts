import { createHash } from 'node:crypto';
import { openSecret, randomToken, safeEqual, sealSecret } from '@/lib/crypto';
import { COOKIE_DO_ESTADO, ESCOPOS, ESTADO_VALE_SEGUNDOS, FINALIDADE_DO_ESTADO, TEMPO_LIMITE_MS, type EnderecosGoogle } from './constantes';

/**
 * Plano 29 (RN-621, TN-D3): o OAuth do Google com PKCE (S256), `state` de 32 bytes e o cookie `__Host-` selado que amarra o
 * pedido ao consultório e à usuária (10 min). Nada aqui entra em log: código, `state`, verificador e tokens só trafegam.
 */

export class ErroDoGoogle extends Error {
  override name = 'ErroDoGoogle';
  constructor(readonly codigo: 'troca_falhou' | 'sem_refresh_token' | 'sem_email' | 'rede') {
    super(`google-agenda: ${codigo}`);
  }
}

type Cookie = { nome: typeof COOKIE_DO_ESTADO; valor: string; maxAge: number };
type EstadoDoCookie = { tenantId: string; userId: string; nonce: string; verificador: string; exp: number };

const desafioDe = (verificador: string) => createHash('sha256').update(verificador, 'utf8').digest('base64url');

/** Monta a URL de autorização e o cookie do estado. O verificador do PKCE só sai dentro do cookie selado. */
export function iniciarConexao(o: {
  tenantId: string;
  userId: string;
  clientId: string;
  redirectUri: string;
  enderecos: EnderecosGoogle;
  agora?: Date;
}): { url: string; cookie: Cookie } {
  const agora = o.agora ?? new Date();
  const nonce = randomToken(32);
  const verificador = randomToken(32);
  const u = new URL(o.enderecos.auth);
  u.searchParams.set('client_id', o.clientId);
  u.searchParams.set('redirect_uri', o.redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', ESCOPOS.join(' '));
  u.searchParams.set('access_type', 'offline');
  u.searchParams.set('prompt', 'consent');
  u.searchParams.set('state', nonce);
  u.searchParams.set('code_challenge', desafioDe(verificador));
  u.searchParams.set('code_challenge_method', 'S256');
  const estado: EstadoDoCookie = { tenantId: o.tenantId, userId: o.userId, nonce, verificador, exp: agora.getTime() + ESTADO_VALE_SEGUNDOS * 1000 };
  return { url: u.toString(), cookie: { nome: COOKIE_DO_ESTADO, valor: sealSecret(JSON.stringify(estado), FINALIDADE_DO_ESTADO), maxAge: ESTADO_VALE_SEGUNDOS } };
}

/** Confere o cookie contra o `state` da volta, o consultório, a usuária e a validade. Qualquer falha → `null`. */
export function conferirEstado(
  cookie: string | undefined,
  state: string,
  o: { tenantId: string; userId: string; agora?: Date },
): { verificador: string } | null {
  if (!cookie || !state) return null;
  let e: EstadoDoCookie;
  try {
    e = JSON.parse(openSecret(cookie, FINALIDADE_DO_ESTADO)) as EstadoDoCookie;
  } catch {
    return null;
  }
  if (typeof e?.nonce !== 'string' || typeof e.verificador !== 'string' || typeof e.exp !== 'number') return null;
  if (e.tenantId !== o.tenantId || e.userId !== o.userId) return null;
  if (!safeEqual(e.nonce, state)) return null;
  if ((o.agora ?? new Date()).getTime() > e.exp) return null;
  return { verificador: e.verificador };
}

function emailDoIdToken(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null;
  const meio = idToken.split('.')[1];
  if (!meio) return null;
  try {
    const p = JSON.parse(Buffer.from(meio, 'base64url').toString('utf8')) as { email?: unknown };
    return typeof p.email === 'string' && p.email.length > 0 && p.email.length <= 320 ? p.email : null;
  } catch {
    return null;
  }
}

/** Troca o código (com o verificador do PKCE) pelo refresh token, o access token e o e-mail do `id_token`. */
export async function trocarCodigo(o: {
  code: string;
  verificador: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  enderecos: EnderecosGoogle;
  fetch?: typeof fetch;
}): Promise<{ refreshToken: string; accessToken: string; email: string }> {
  const f = o.fetch ?? fetch;
  let r: Response;
  try {
    r = await f(o.enderecos.token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: o.code,
        code_verifier: o.verificador,
        client_id: o.clientId,
        client_secret: o.clientSecret,
        redirect_uri: o.redirectUri,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch {
    throw new ErroDoGoogle('rede');
  }
  if (!r.ok) throw new ErroDoGoogle('troca_falhou');
  const j = (await r.json().catch(() => null)) as { refresh_token?: unknown; access_token?: unknown; id_token?: unknown } | null;
  if (typeof j?.access_token !== 'string') throw new ErroDoGoogle('troca_falhou');
  if (typeof j.refresh_token !== 'string' || !j.refresh_token) throw new ErroDoGoogle('sem_refresh_token');
  const email = emailDoIdToken(j.id_token);
  if (!email) throw new ErroDoGoogle('sem_email');
  return { refreshToken: j.refresh_token, accessToken: j.access_token, email };
}

/** Retira o acesso da conta Google (só o job de desconexão). Erro de rede ou HTTP → lança, para tentar de novo. */
export async function revogar(o: { token: string; enderecos: EnderecosGoogle; fetch?: typeof fetch }): Promise<void> {
  const f = o.fetch ?? fetch;
  let r: Response;
  try {
    r = await f(o.enderecos.revoke, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: o.token }),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch {
    throw new ErroDoGoogle('rede');
  }
  // 400 = token já inválido (revogado antes): o objetivo está cumprido
  if (!r.ok && r.status !== 400) throw new ErroDoGoogle('troca_falhou');
}
