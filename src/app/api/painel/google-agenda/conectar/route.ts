import { getEnv } from '@/env';
import { requireApiNutri } from '@/lib/tenant-session';
import { urlDoApp } from '@/lib/url-do-app';
import { CAMINHO_DA_TELA, credenciaisDoGoogle } from '@/modules/google-agenda/ambiente';
import { estadoAntesDeConectar } from '@/modules/google-agenda/conexao';
import { iniciarConexao } from '@/modules/google-agenda/oauth';

export const dynamic = 'force-dynamic';

/**
 * Plano 29 (RN-621, C-611): o link "Conectar com o Google". Sem credenciais → 404 (RN-629); conexão `ativa` ou `desconectando`
 * volta à tela com o erro sem ir ao Google; senão grava o cookie do estado (selado, `__Host-`, 10 min) e redireciona.
 */
export async function GET(req: Request) {
  const env = getEnv();
  const acesso = await requireApiNutri(req); // a sessão primeiro: quem não é da equipe vê 403, não a ausência da integração
  if (!acesso.ok) return acesso.response;
  const cred = credenciaisDoGoogle(env);
  if (!cred) return new Response(null, { status: 404 });
  const estado = await estadoAntesDeConectar(acesso.ctx);
  if (estado === 'conta' || estado === 'ocupado') {
    return new Response(null, { status: 302, headers: { location: urlDoApp(env.APP_URL, `${CAMINHO_DA_TELA}?erro=${estado}`) } });
  }
  const { url, cookie } = iniciarConexao({
    tenantId: acesso.ctx.tenantId,
    userId: acesso.ctx.actorUserId!,
    clientId: cred.clientId,
    redirectUri: cred.redirectUri,
    enderecos: cred.enderecos,
  });
  const r = new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store' } });
  r.headers.append('set-cookie', `${cookie.nome}=${cookie.valor}; Path=/; Max-Age=${cookie.maxAge}; HttpOnly; Secure; SameSite=Lax`);
  return r;
}
