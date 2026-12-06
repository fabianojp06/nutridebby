import { getEnv } from '@/env';
import { clientIp, clientIpDoLimite } from '@/lib/ip';
import { mesmaOrigem } from '@/lib/mesma-origem';
import { responderPeloLink } from '@/modules/questionarios/link';
import { comoRespostaHttp, lerRespostas, SEM_CACHE } from '../resposta';

export const dynamic = 'force-dynamic';

/**
 * US-524 / RN-527 / RN-529: a resposta pelo link do e-mail, sem login (o token é o endereço; o MAC com o e-mail atual, o
 * envio aberto, o titular e o consultório são conferidos no módulo, sob a trava do titular). Da própria origem
 * (`mesmaOrigem`); 30 tentativas por IP em 10 minutos (429). 200 · 400 · 408 · 409 · 410 · 413 · 429.
 */
export async function POST(req: Request, { params }: RouteContext<'/api/questionario/[token]'>) {
  if (!mesmaOrigem(req)) return Response.json({ erro: 'Pedido inválido.' }, { status: 403, headers: SEM_CACHE });
  const { token } = await params;
  const corpo = await lerRespostas(req);
  if (corpo instanceof Response) return corpo;
  const env = getEnv();
  const r = await responderPeloLink(token, corpo.respostas, { ip: clientIp(req.headers, env.TRUSTED_PROXIES), ipDoLimite: clientIpDoLimite(req.headers, env.TRUSTED_PROXIES) });
  return comoRespostaHttp(r, 'link');
}
