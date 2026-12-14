import { requireApiPaciente } from '@/lib/paciente-session';
import { signFileUrl } from '@/lib/signed-url';
import { fotoDoAnexo } from '@/modules/mensagens/anexos';

export const dynamic = 'force-dynamic';

const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Spec 25 v0.5 (CH-D85; RN-453, RN-454): o `src` estável da foto no balão da conversa do app. O paciente vem da sessão (nunca
 * da URL); só a imagem pronta (nunca o original nem o PDF). A leitura é auditada no módulo por janela (auditReadNaJanela:
 * uma linha por pessoa, por foto e por janela) e a URL assinada (5 min) nasce aqui, no 303 `no-store` — nunca no HTML, no
 * payload RSC nem no cache do service worker (regra 9). PDF, imagem fora de `pronto` ou de outra conversa → 404 `no-store`.
 */
export async function GET(req: Request, { params }: RouteContext<'/api/p/mensagens/anexos/[mensagemId]/foto'>): Promise<Response> {
  const acesso = await requireApiPaciente(req);
  if (!acesso.ok) return acesso.response;
  const { mensagemId } = await params;
  const caminho = await fotoDoAnexo(acesso.ctx, { mensagemId });
  if (!caminho) return new Response(null, { status: 404, headers: SEM_CACHE });
  return new Response(null, { status: 303, headers: { location: signFileUrl(caminho), ...SEM_CACHE } });
}
