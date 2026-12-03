import { requireApiPaciente } from '@/lib/paciente-session';
import { signFileUrl } from '@/lib/signed-url';
import { caminhoDoAnexo } from '@/modules/mensagens/anexos';

export const dynamic = 'force-dynamic';

const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Plano 25, T8a (RN-454; RLS Minor 5): "Abrir" o anexo de uma mensagem no app. O paciente vem da sessão (nunca da URL); só
 * o anexo pronto (nunca o original). A leitura é auditada no módulo (auditRead, entidade `chat`, o paciente da linha) e a
 * URL assinada (5 min) nasce no clique, nunca no HTML guardado. Mensagem de outra conversa → 404.
 */
export async function GET(req: Request, { params }: RouteContext<'/api/p/mensagens/anexos/[mensagemId]'>): Promise<Response> {
  const acesso = await requireApiPaciente(req);
  if (!acesso.ok) return acesso.response;
  const { mensagemId } = await params;
  const caminho = await caminhoDoAnexo(acesso.ctx, { mensagemId });
  if (!caminho) return new Response(null, { status: 404, headers: SEM_CACHE });
  return new Response(null, { status: 303, headers: { location: signFileUrl(caminho), ...SEM_CACHE } });
}
