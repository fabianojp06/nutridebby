import { sql } from 'drizzle-orm';
import { fromDrizzle } from 'pg-boss';
import { getEnv } from '@/env';
import { getBoss } from '@/jobs/boss';
import { logger } from '@/lib/logger';
import { requireApiNutri } from '@/lib/tenant-session';
import { urlDoApp } from '@/lib/url-do-app';
import { withTenant } from '@/db/tenant';
import { criarApi } from '@/modules/google-agenda/api';
import { CAMINHO_DA_TELA, credenciaisDoGoogle } from '@/modules/google-agenda/ambiente';
import { COOKIE_DO_ESTADO, NOME_DA_AGENDA } from '@/modules/google-agenda/constantes';
import { calendarioDaConexao, estadoAntesDeConectar } from '@/modules/google-agenda/conexao';
import { conferirEstado, trocarCodigo } from '@/modules/google-agenda/oauth';
import { gravarConexaoComToken } from '@/modules/google-agenda/token';

export const dynamic = 'force-dynamic';

function cookieDe(req: Request, nome: string): string | undefined {
  for (const par of (req.headers.get('cookie') ?? '').split(';')) {
    const i = par.indexOf('=');
    if (i > 0 && par.slice(0, i).trim() === nome) return par.slice(i + 1).trim();
  }
  return undefined;
}

/**
 * Plano 29 (RN-621, TN-D69, TN-D70): o retorno do Google. Confere o estado, troca o código, LÊ o estado da conexão antes de
 * criar qualquer agenda e só então cria (ou reaproveita) a agenda e grava a conexão. Recusa por `conta`/`ocupado` nunca chama
 * o `revoke` (ele retiraria o acesso inteiro da conta, que pode estar ativa neste ou em outro consultório). Log só com o
 * `tenantId` e o código do resultado: nunca código, `state`, e-mail ou token.
 */
export async function GET(req: Request) {
  const env = getEnv();
  const acesso = await requireApiNutri(req); // a sessão primeiro (403 para quem não é da equipe), depois a ausência da integração
  if (!acesso.ok) return acesso.response;
  const cred = credenciaisDoGoogle(env);
  if (!cred) return new Response(null, { status: 404 });
  const { ctx } = acesso;

  /** Redireciona à tela e apaga o cookie do estado, sempre. */
  const voltar = (consulta: string) => {
    const r = new Response(null, { status: 302, headers: { location: urlDoApp(env.APP_URL, `${CAMINHO_DA_TELA}?${consulta}`), 'cache-control': 'no-store' } });
    r.headers.append('set-cookie', `${COOKIE_DO_ESTADO}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
    return r;
  };
  const encerrar = (codigo: string, consulta: string) => {
    logger.info({ tenantId: ctx.tenantId, resultado: codigo }, 'retorno do Google Agenda');
    return voltar(consulta);
  };

  const q = new URL(req.url).searchParams;
  if (q.get('error')) return encerrar('recusado', 'erro=recusado');
  const estado = conferirEstado(cookieDe(req, COOKIE_DO_ESTADO), q.get('state') ?? '', { tenantId: ctx.tenantId, userId: ctx.actorUserId! });
  const code = q.get('code');
  if (!estado || !code) return encerrar('estado', 'erro=estado');

  let troca: Awaited<ReturnType<typeof trocarCodigo>>;
  try {
    troca = await trocarCodigo({ code, verificador: estado.verificador, clientId: cred.clientId, clientSecret: cred.clientSecret, redirectUri: cred.redirectUri, enderecos: cred.enderecos });
  } catch {
    return encerrar('falha_troca', 'erro=falha');
  }

  // TN-D69: o estado é lido ANTES de criar a agenda; `ativa`/`desconectando` recusam sem agenda e sem revoke
  const antes = await estadoAntesDeConectar(ctx);
  if (antes === 'conta' || antes === 'ocupado') return encerrar(antes, `erro=${antes}`);

  const api = criarApi({ enderecos: cred.enderecos, accessToken: troca.accessToken });
  let calendarioId: string | null = null;
  let criada = false;
  if (antes === 'reconectar') {
    // TN-D70: reaproveita a agenda se ela ainda existir na conta conectada
    const antigo = await calendarioDaConexao(ctx);
    if (antigo) {
      const existe = await api.agendaExiste(antigo);
      if (typeof existe === 'object') return encerrar('falha_agenda', 'erro=falha');
      if (existe) calendarioId = antigo;
    }
  }
  if (!calendarioId) {
    const nova = await api.criarAgenda(NOME_DA_AGENDA);
    if ('erro' in nova) return encerrar('falha_agenda', 'erro=falha');
    calendarioId = nova.id;
    criada = true;
  }

  /** A corrida ou a falha depois de criar: apaga só a agenda desta requisição, sem `revoke`. */
  const desfazer = async () => {
    if (criada && calendarioId) await api.apagarAgenda(calendarioId);
  };

  try {
    const boss = await getBoss(); // antes da transação: esperar o produtor com uma conexão do app na mão trava o pool
    const r = await withTenant(ctx, async (tx) => {
      const g = await gravarConexaoComToken(tx, { tenantId: ctx.tenantId, userId: ctx.actorUserId!, email: troca.email, refreshToken: troca.refreshToken, calendarioId: calendarioId! });
      if (g.resultado === 'conectado') {
        await boss.send('google-agenda', { tenantId: ctx.tenantId }, { singletonKey: ctx.tenantId, db: fromDrizzle(tx, sql) });
      }
      return g;
    });
    if (r.resultado !== 'conectado') {
      await desfazer();
      return encerrar(`corrida_${r.resultado}`, `erro=${r.resultado}`);
    }
    return encerrar('conectado', r.outraConta ? 'ok=conectado&outra=1' : 'ok=conectado');
  } catch {
    await desfazer().catch(() => undefined);
    return encerrar('falha_gravar', 'erro=falha');
  }
}
