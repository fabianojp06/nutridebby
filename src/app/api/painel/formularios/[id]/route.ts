import { requireApiNutri } from '@/lib/tenant-session';
import { situacaoDoFormulario } from '@/modules/formularios/formularios';

export const dynamic = 'force-dynamic';
const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Plano 29 (spec §4.1, §7): a situação do PDF do formulário em branco, para "Formulários para imprimir" se atualizar
 * enquanto o worker gera (`AtualizarFormulario`, a cada 3 s). Só `{ status }`: sem paciente, sem auditoria; P12-14: polling
 * não é uso — confere a sessão sem renovar. Outro consultório ou id inválido → 404.
 */
export async function GET(req: Request, { params }: RouteContext<'/api/painel/formularios/[id]'>) {
  const acesso = await requireApiNutri(req, { renovar: false });
  if (!acesso.ok) return acesso.response;
  const status = await situacaoDoFormulario(acesso.ctx, (await params).id);
  if (!status) return new Response(null, { status: 404, headers: SEM_CACHE });
  return Response.json({ status }, { headers: SEM_CACHE });
}
