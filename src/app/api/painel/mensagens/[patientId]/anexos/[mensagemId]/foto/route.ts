import { signFileUrl } from '@/lib/signed-url';
import { requireApiNutri } from '@/lib/tenant-session';
import { fotoDoAnexo } from '@/modules/mensagens/anexos';

export const dynamic = 'force-dynamic';

const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Spec 25 v0.5 (CH-D85; RN-453, RN-454): o `src` estável da foto no balão da conversa do painel (só a nutricionista; a
 * recepção é recusada por requireApiNutri). A mensagem é buscada pelo id E pelo paciente da conversa (o da URL); só a imagem
 * pronta (nunca o original nem o PDF). A leitura é auditada no módulo por janela (auditReadNaJanela) e a URL assinada (5 min)
 * nasce aqui, no 303 `no-store` — nunca no HTML (regra 9). PDF, imagem fora de `pronto` ou fora da conversa → 404 `no-store`.
 */
export async function GET(
  req: Request,
  { params }: RouteContext<'/api/painel/mensagens/[patientId]/anexos/[mensagemId]/foto'>,
): Promise<Response> {
  const acesso = await requireApiNutri(req);
  if (!acesso.ok) return acesso.response;
  const { patientId, mensagemId } = await params;
  const caminho = await fotoDoAnexo(acesso.ctx, { patientId, mensagemId });
  if (!caminho) return new Response(null, { status: 404, headers: SEM_CACHE });
  return new Response(null, { status: 303, headers: { location: signFileUrl(caminho), ...SEM_CACHE } });
}
