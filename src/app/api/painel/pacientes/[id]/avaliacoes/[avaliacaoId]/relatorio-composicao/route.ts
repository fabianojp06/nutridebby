import { requireApiNutri } from '@/lib/tenant-session';
import { estadoDoRelatorioDeComposicao, urlDoRelatorioDeComposicao } from '@/modules/pacientes/relatorio-composicao-pedido';

export const dynamic = 'force-dynamic';
const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Relatório de composição corporal (Entrega 2). `?estado=1`: só o estado do job (polling da tela, sem auditoria e sem contar
 * como uso da sessão, P12-14). Sem ele: "Baixar PDF" — `urlDoRelatorioDeComposicao` grava o `ler` da avaliação e devolve a URL
 * assinada de 5 minutos (signFileUrl, regra 9); a rota responde 303 para ela. Sem relatório pronto, ou de outro paciente ou
 * avaliação → 404. O PDF nasce no worker: esta rota nunca importa @react-pdf.
 */
export async function GET(req: Request, { params }: RouteContext<'/api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/relatorio-composicao'>) {
  const soEstado = new URL(req.url).searchParams.get('estado') === '1';
  const acesso = await requireApiNutri(req, soEstado ? { renovar: false } : {});
  if (!acesso.ok) return acesso.response;
  const { id, avaliacaoId } = await params;
  if (soEstado) {
    const { estado } = await estadoDoRelatorioDeComposicao(acesso.ctx, id, avaliacaoId);
    return Response.json({ estado }, { headers: SEM_CACHE });
  }
  const url = await urlDoRelatorioDeComposicao(acesso.ctx, id, avaliacaoId);
  if (!url) return new Response(null, { status: 404, headers: SEM_CACHE });
  return new Response(null, { status: 303, headers: { location: url, ...SEM_CACHE } });
}
