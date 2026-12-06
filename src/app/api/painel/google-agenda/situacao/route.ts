import { requireApiNutri } from '@/lib/tenant-session';
import { situacaoDaConexao } from '@/modules/google-agenda/conexao';

export const dynamic = 'force-dynamic';

/**
 * Plano 29 (spec §4.1): o polling da tela do Google Agenda (depois do "Enviar agora" e em `desconectando`). Só o estado e o
 * último envio: nada de e-mail nem token. P12-14: polling não é uso — confere a sessão sem renová-la.
 */
export async function GET(req: Request) {
  const acesso = await requireApiNutri(req, { renovar: false });
  if (!acesso.ok) return acesso.response;
  return Response.json(await situacaoDaConexao(acesso.ctx), { headers: { 'cache-control': 'no-store' } });
}
