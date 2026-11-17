import { requireApiNutri } from '@/lib/tenant-session';
import { urlDoAnexo } from '@/modules/pacientes/avaliacao-arquivos';

export const dynamic = 'force-dynamic';
const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * US-338 "Abrir anexo" (RN-349): `urlDoAnexo` confere paciente, avaliação e arquivo da URL, grava o `ler` (entidade
 * antropometria_arquivos) e devolve a URL assinada de 5 minutos (signFileUrl, regra 9); a rota responde 303 para ela. Sem
 * casar (outro paciente, outra avaliação, foto, id fora do formato) → 404, sem `auditRead`.
 */
export async function GET(req: Request, { params }: RouteContext<'/api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/arquivos/[arquivoId]'>) {
  const acesso = await requireApiNutri(req);
  if (!acesso.ok) return acesso.response;
  const { id, avaliacaoId, arquivoId } = await params;
  const url = await urlDoAnexo(acesso.ctx, id, avaliacaoId, arquivoId);
  if (!url) return new Response(null, { status: 404, headers: SEM_CACHE });
  return new Response(null, { status: 303, headers: { location: url, ...SEM_CACHE } });
}
