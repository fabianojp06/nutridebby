import { signFileUrl } from '@/lib/signed-url';
import { requireApiNutri } from '@/lib/tenant-session';
import { caminhoDoAnexo } from '@/modules/mensagens/anexos';

export const dynamic = 'force-dynamic';

const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Plano 25, T8a (RN-454; RLS Minor 5): "Abrir" o anexo de uma mensagem na conversa do painel. A mensagem é buscada pelo id E
 * pelo paciente da conversa (o da URL); só o anexo pronto (nunca o original). A leitura é auditada no módulo (auditRead,
 * entidade `chat`, o paciente da linha) e a URL assinada (5 min) nasce no clique, nunca no HTML. Fora da conversa → 404.
 */
export async function GET(req: Request, { params }: RouteContext<'/api/painel/mensagens/[patientId]/anexos/[mensagemId]'>): Promise<Response> {
  const acesso = await requireApiNutri(req);
  if (!acesso.ok) return acesso.response;
  const { patientId, mensagemId } = await params;
  const caminho = await caminhoDoAnexo(acesso.ctx, { patientId, mensagemId });
  if (!caminho) return new Response(null, { status: 404, headers: SEM_CACHE });
  return new Response(null, { status: 303, headers: { location: signFileUrl(caminho), ...SEM_CACHE } });
}
