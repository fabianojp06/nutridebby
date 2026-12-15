import { requireApiNutri } from '@/lib/tenant-session';
import { estadoDaLamina } from '@/modules/conteudo/lamina-pedido';

export const dynamic = 'force-dynamic';
const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Lâminas com a marca (PD-136): só o estado do job da lâmina deste conteúdo, para o polling da tela ("Gerando…"). Sem
 * auditoria e sem contar como uso da sessão (P12-14: `renovar: false`). Só a nutricionista (a recepção recebe 403, como nos
 * Conteúdos). O PDF nasce no worker: esta rota nunca importa @react-pdf.
 */
export async function GET(req: Request, { params }: RouteContext<'/api/painel/conteudos/[id]/lamina'>) {
  const acesso = await requireApiNutri(req, { renovar: false });
  if (!acesso.ok) return acesso.response;
  const { id } = await params;
  return Response.json({ estado: await estadoDaLamina(acesso.ctx, id) }, { headers: SEM_CACHE });
}
