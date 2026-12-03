import { mesmaOrigem } from '@/lib/mesma-origem';
import { requireApiPaciente } from '@/lib/paciente-session';
import { responderQuestionario } from '@/modules/questionarios/paciente';
import { comoRespostaHttp, lerRespostas, SEM_CACHE } from '../../../questionario/resposta';

export const dynamic = 'force-dynamic';

/**
 * US-523 / RN-529: a resposta no app (canal `app`). Da própria origem (`mesmaOrigem`) antes da sessão; a recusa da sessão
 * (401 expirada; 403 termo, consultório indisponível, vínculo a escolher) é a de `requireApiPaciente`, que a tela trata com
 * `recusaDoPortal`. Envio de outro paciente → 404. 200 · 400 · 401 · 403 · 404 · 408 · 409 · 413.
 */
export async function POST(req: Request, { params }: RouteContext<'/api/p/questionarios/[envioId]'>) {
  if (!mesmaOrigem(req)) return Response.json({ erros: { geral: 'Acesso negado' } }, { status: 403, headers: SEM_CACHE });
  const acesso = await requireApiPaciente(req);
  if (!acesso.ok) return acesso.response;
  const { envioId } = await params;
  const corpo = await lerRespostas(req);
  if (corpo instanceof Response) return corpo;
  return comoRespostaHttp(await responderQuestionario(acesso.ctx, envioId, corpo.respostas), 'app');
}
