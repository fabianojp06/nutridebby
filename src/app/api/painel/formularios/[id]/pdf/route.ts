import { signFileUrl } from '@/lib/signed-url';
import { requireApiNutri } from '@/lib/tenant-session';
import { caminhoDoFormulario } from '@/modules/formularios/formularios';

export const dynamic = 'force-dynamic';
const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Plano 29 (RN-626, spec §4.1): "Baixar PDF" do formulário em branco. Só a linha do próprio consultório, `pronto` e com a
 * chave atual (`caminhoDoFormulario`) vira 302 para a URL assinada de 5 min, gerada no clique; o arquivo baixa como
 * "documento.pdf" (nome da rota compartilhada `/api/arquivos`, TN-D78). O resto, 404. Sem paciente, sem auditoria.
 */
export async function GET(req: Request, { params }: RouteContext<'/api/painel/formularios/[id]/pdf'>) {
  const acesso = await requireApiNutri(req);
  if (!acesso.ok) return acesso.response;
  const pdf = await caminhoDoFormulario(acesso.ctx, (await params).id);
  if (!pdf) return new Response(null, { status: 404, headers: SEM_CACHE });
  return new Response(null, { status: 302, headers: { location: signFileUrl(pdf.caminho), ...SEM_CACHE } });
}
