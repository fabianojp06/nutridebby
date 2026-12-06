import { textoDaBusca } from '@/lib/texto-da-requisicao';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { requireApiEquipe } from '@/lib/tenant-session';
import { buscar, type ResultadoDaBusca } from '@/modules/busca/busca';
import { MSG_BUSCA } from '@/modules/busca/textos';

export const dynamic = 'force-dynamic';
const SEM_CACHE = { 'cache-control': 'no-store' };

/** RN-592: só as quatro chaves e, em cada item, só `{ id?, rotulo, detalhe, href }` — nada além do que o módulo projeta. */
const fechado = (r: ResultadoDaBusca): ResultadoDaBusca => {
  const itens = (l: ResultadoDaBusca['pacientes']) => l.map(({ id, rotulo, detalhe, href }) => (id === undefined ? { rotulo, detalhe, href } : { id, rotulo, detalhe, href }));
  return { pacientes: itens(r.pacientes), telas: itens(r.telas), conteudos: itens(r.conteudos), modelos: itens(r.modelos) };
};

/**
 * Plano 28 (US-571, RN-592, RN-595): as sugestões do combobox do cabeçalho. Sem sessão → 401 (o cliente manda para o
 * login); papel sem acesso ao painel → 403 (`requireApiEquipe`: nutricionista e recepção ativa, T10b); termo fora do
 * limite → 200 com os grupos vazios; falha → 500 com o texto da spec. `no-store` sempre. O termo pode ser nome de
 * paciente: nunca vai a log nem à resposta de erro (regra 3, R-567) — o log da falha leva só o nome do erro e o SQLSTATE.
 * A digitação conta como uso da sessão (a requisição autenticada desliza a janela, como as outras rotas do painel).
 */
export async function GET(req: Request) {
  const acesso = await requireApiEquipe(req);
  if (!acesso.ok) return acesso.response;
  const q = textoDaBusca(new URL(req.url).searchParams, 'q');
  try {
    const r = await buscar(acesso.ctx, q, { limite: 5, financeiro: acesso.financeiro });
    return Response.json(fechado(r), { headers: SEM_CACHE });
  } catch (e) {
    logger.error({ tenantId: acesso.ctx.tenantId, erro: nomeDoErro(e), codigo: sqlstateDoErro(e) ?? null }, 'falha na busca do painel');
    return Response.json({ erro: MSG_BUSCA.erro }, { status: 500, headers: SEM_CACHE });
  }
}
