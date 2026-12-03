import { requireApiNutri } from '@/lib/tenant-session';
import { anexosEmProcessamento } from '@/modules/mensagens/anexos';

export const dynamic = 'force-dynamic';

/**
 * Revisão da T8b (I9): quantos anexos da tela (`ids`, separados por vírgula) ainda estão em processamento nesta conversa —
 * só `{ processando }`, nada de conteúdo, sem auditRead. Consulta automática: confere a sessão sem renovar (P12-14).
 */
export async function GET(req: Request, { params }: RouteContext<'/api/painel/mensagens/[patientId]/processando'>) {
  const acesso = await requireApiNutri(req, { renovar: false });
  if (!acesso.ok) return acesso.response;
  const { patientId } = await params;
  const ids = (new URL(req.url).searchParams.get('ids') ?? '').split(',');
  const processando = await anexosEmProcessamento(acesso.ctx, { patientId, ids });
  return Response.json({ processando }, { headers: { 'cache-control': 'no-store' } });
}
