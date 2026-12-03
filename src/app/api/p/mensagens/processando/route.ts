import { requireApiPaciente } from '@/lib/paciente-session';
import { anexosEmProcessamento } from '@/modules/mensagens/anexos';

export const dynamic = 'force-dynamic';

/**
 * Revisão da T8b (I9): quantas fotos/anexos da tela (`ids`) ainda estão em processamento na conversa do paciente da sessão
 * — só `{ processando }`, nada de conteúdo, sem auditRead (como a situação do app, RN-452).
 */
export async function GET(req: Request) {
  const acesso = await requireApiPaciente(req);
  if (!acesso.ok) return acesso.response;
  const ids = (new URL(req.url).searchParams.get('ids') ?? '').split(',');
  const processando = await anexosEmProcessamento(acesso.ctx, { ids });
  return Response.json({ processando }, { headers: { 'cache-control': 'no-store' } });
}
