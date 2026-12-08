import { requireApiNutri } from '@/lib/tenant-session';
import { urlDoRelatorioPendente } from '@/modules/ia/bioimpedancia/conferencia';

export const dynamic = 'force-dynamic';
const SEM_CACHE = { 'cache-control': 'no-store' };
const naoEncontrado = () => new Response(null, { status: 404, headers: SEM_CACHE });

/**
 * Plano 21B (T6, RN-649, RN-659): "Abrir o relatório" pendente. O paciente da URL, a tarefa do tipo e o ponteiro conferem, senão
 * 404 SEM `auditRead`. Só navegação (`Sec-Fetch-Site` `same-origin` ou `none`, como um link aberto numa aba; senão 404, sem
 * `auditRead`: nada de `<img>` nem `fetch` de outro site). HEAD não existe (405: não audita sem entregar). Com tudo certo,
 * `auditRead` (entidade `ia`) e 303 para a URL assinada de 5 minutos (`signFileUrl`, regra 9).
 */
export async function GET(req: Request, { params }: RouteContext<'/api/painel/pacientes/[id]/avaliacoes/importacoes/[tarefaId]/relatorio'>) {
  const acesso = await requireApiNutri(req);
  if (!acesso.ok) return acesso.response;
  const { id, tarefaId } = await params;
  const site = req.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin' && site !== 'none') return naoEncontrado();
  const url = await urlDoRelatorioPendente(acesso.ctx, id, tarefaId);
  if (!url) return naoEncontrado();
  return new Response(null, { status: 303, headers: { location: url, ...SEM_CACHE } });
}

export function HEAD() {
  return new Response(null, { status: 405, headers: { allow: 'GET', ...SEM_CACHE } });
}
