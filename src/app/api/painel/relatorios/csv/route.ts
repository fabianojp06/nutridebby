import { acessoDaEquipe, BASE, filtroDaUrl, navegacaoDaPropriaOrigem, ROTA_DA_SECAO, secaoDaUrl, semPermissaoDaSecao, urlDaSecao } from '@/app/painel/relatorios/url';
import { getEnv } from '@/env';
import { logger, nomeDoErro } from '@/lib/logger';
import { DPA_PATH, requireApiEquipe } from '@/lib/tenant-session';
import { localDasOpcoes, locaisParaFiltro } from '@/modules/agenda/locais';
import { podeVerSecao } from '@/modules/relatorios/acesso';
import { secaoTemLocal } from '@/modules/relatorios/constantes';
import { linhasCsv, montarCsv, nomeDoArquivo } from '@/modules/relatorios/csv';
import { lerSecao } from '@/modules/relatorios/leitura';
import { exportacaoNaLeitura } from '@/modules/relatorios/registro';
import { arquivoCsv, irPara, semHead } from '../../financeiro/navegacao';

export const dynamic = 'force-dynamic';

/**
 * Plano 26, T3 (US-487, RN-493, RN-494): `GET ?secao=…&de=AAAA-MM&ate=AAAA-MM[&por=consultas|receita]`. O download é
 * navegação (o link "Baixar CSV"), nunca `fetch`: sem sessão → login com a volta para a seção; DPA pendente → /painel/dpa;
 * papel errado (paciente, admin) → o 403 JSON de sempre; a recepção desativada, também (`acesso-negado.test.ts`). Pedido de outro site, ou sem como
 * confirmar a origem → 303 para a seção, sem ler nem gravar (o `exportar` sai em nome da nutricionista). Seção
 * desconhecida → os Relatórios; não permitida (RN-480) → 303 para "Sem permissão" com o motivo (T6, RE-D47);
 * período inválido → a seção com `?erro=periodo`. A leitura, o `exportar` (agregado: um sem paciente; Ranking: um por
 * paciente da lista) e a montagem do arquivo ficam na mesma transação: se a montagem falhar, o registro volta junto. O
 * erro vai ao log só com o código, a seção e o nome do erro (RN-497, RNF-482).
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const secao = secaoDaUrl(sp.get('secao'));
  const voltaDaSecao = secao ? ROTA_DA_SECAO[secao] : BASE;
  const sessao = await requireApiEquipe(req);
  if (!sessao.ok) {
    if (sessao.motivo === 'sem_sessao') return irPara(`/entrar?volta=${encodeURIComponent(voltaDaSecao)}`);
    if (sessao.motivo === 'dpa_pendente') return irPara(DPA_PATH);
    return sessao.response;
  }
  if (!navegacaoDaPropriaOrigem(req.headers, getEnv().APP_URL)) return irPara(voltaDaSecao);
  if (!secao) return irPara(BASE);
  const acesso = acessoDaEquipe(sessao.papel, sessao.financeiro);
  if (!podeVerSecao(acesso, secao)) return irPara(semPermissaoDaSecao(secao));
  const filtro = filtroDaUrl(sp, new Date(), sessao.tenant.fuso);
  if (filtro.erro) return irPara(urlDaSecao(secao, { erro: 'periodo' }));
  if (!filtro.porValido) return irPara(voltaDaSecao);
  const { periodo, por } = filtro;
  // RN-482 (T11a): o local só vale se for uma das opções (e nunca nos Planos)
  const localId = !secaoTemLocal(secao) ? null : (localDasOpcoes(await locaisParaFiltro(sessao.ctx, 'pacientes'), filtro.local ?? undefined)?.id ?? null);
  const registrar = exportacaoNaLeitura(secao, periodo, localId);
  let arquivo = '';
  try {
    await lerSecao(
      secao,
      sessao.ctx,
      sessao.tenant,
      periodo,
      { acesso, localId, por },
      {
        naMesmaTransacao: async (tx, dados) => {
          await registrar(tx, dados);
          arquivo = montarCsv(linhasCsv(secao, dados));
        },
      },
    );
  } catch (e) {
    logger.error({ codigo: 'relatorios_csv_falhou', secao, motivo: nomeDoErro(e) }, 'relatórios: o CSV falhou');
    return new Response(null, { status: 500, headers: { 'cache-control': 'no-store' } });
  }
  return arquivoCsv(arquivo, nomeDoArquivo(secao, periodo, por));
}

export async function HEAD() {
  return semHead();
}
