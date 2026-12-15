import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { JSX } from 'react';
import { classeDoBotao } from '@/components/ui/botao';
import type { TenantContext } from '@/db/tenant';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { localDasOpcoes, locaisParaFiltro } from '@/modules/agenda/locais';
import { podeVerSecao, secoesPermitidas } from '@/modules/relatorios/acesso';
import { MSG_NPS } from '@/modules/nps/constantes';
import { MSG_RELATORIOS, secaoTemLocal, type Secao } from '@/modules/relatorios/constantes';
import { lerSecao } from '@/modules/relatorios/leitura';
import { opcoesDeMes } from '@/modules/relatorios/periodo';
import { AbasDosRelatorios, CriterioDoRanking } from './abas';
import { FiltrosDoPeriodo } from './filtros';
import { ConteudoDaSecao, semDados } from './secoes';
import { acessoDaEquipe, filtroDaUrl, ROTA_DA_SECAO, paraBusca, semPermissaoDaSecao, urlDaImpressao, urlDoCsv, type ParametrosDaUrl } from './url';

const M = MSG_RELATORIOS;
export const ID_TITULO = 'titulo-relatorios';

/** O consultório como a página o recebe de `requireEquipe` (`createdAt`: o primeiro cadastro, RE-D48). */
export type TenantDaTela = { fuso: string; createdAt?: Date | null };
/** A sessão de `requireEquipe` (T11b): o papel e a permissão do Financeiro decidem as seções (RN-480). */
export type SessaoDosRelatorios = { ctx: TenantContext; tenant: TenantDaTela; papel: 'nutri' | 'recepcao'; financeiro: boolean };

/**
 * Plano 26, T3 (§4.1, §7.1): a tela de uma seção dos Relatórios — h1 "Relatórios", as abas, o período, o h2 da seção com
 * "Baixar CSV" e "Ver versão para imprimir" (o link da impressão com `prefetch={false}`: o render dela grava o `exportar`,
 * RN-493) e o conteúdo. Uma transação de leitura (a da seção); nenhum `auditRead` (agregado; o Ranking é lista nominal
 * como a de pacientes, RN-493). Função assíncrona que devolve JSX (não componente assíncrono): cada `page.tsx` chama
 * `requireNutri` e passa a sessão (RE-D51).
 */
export async function telaDosRelatorios(secao: Secao, s: SessaoDosRelatorios, parametros: ParametrosDaUrl): Promise<JSX.Element> {
  const acesso = acessoDaEquipe(s.papel, s.financeiro);
  // o formulário GET manda `local=` vazio com "Todos os locais": a URL volta a ser a de antes (sem o parâmetro), como sem o filtro
  if (parametros.local === '') {
    const q = paraBusca(parametros);
    q.delete('local');
    redirect(q.size ? `${ROTA_DA_SECAO[secao]}?${q}` : ROTA_DA_SECAO[secao]);
  }
  // RN-480 (RE-D47): a seção que o acesso não vê leva a "Sem permissão"
  if (!podeVerSecao(acesso, secao)) redirect(semPermissaoDaSecao(secao));
  const agora = new Date();
  const filtro = filtroDaUrl(paraBusca(parametros), agora, s.tenant.fuso);
  const { periodo, por } = filtro;
  // RN-482: o filtro de local só aparece com mais de um local (contando os arquivados com consulta); o pedido de um local que não é
  // das opções é descartado, nunca vira o consultório inteiro com o nome de um local
  const opcoesDeLocal = await locaisParaFiltro(s.ctx, 'pacientes');
  const comFiltroDeLocal = opcoesDeLocal.ativos.length + opcoesDeLocal.arquivados.length > 1;
  const local = comFiltroDeLocal && secaoTemLocal(secao) ? (localDasOpcoes(opcoesDeLocal, filtro.local ?? undefined)?.id ?? null) : null;
  const dados = await lerSecao(secao, s.ctx, s.tenant, periodo, { acesso, localId: local, por });
  const primeiroCadastro = s.tenant.createdAt instanceof Date ? partesNoFuso(s.tenant.createdAt, s.tenant.fuso).data : null;
  const opcoes = opcoesDeMes(primeiroCadastro, partesNoFuso(agora, s.tenant.fuso).data);
  const tituloId = 'secao-titulo';
  return (
    <>
      <h1 id={ID_TITULO} className="font-titulo text-2xl font-semibold">
        {M.titulo}
      </h1>
      <AbasDosRelatorios atual={secao} secoes={secoesPermitidas(acesso)} periodo={filtro.doLink} local={local} />
      <FiltrosDoPeriodo secao={secao} opcoes={opcoes} periodo={periodo} escolhido={filtro.escolhido} erro={filtro.erro} por={por} locais={comFiltroDeLocal ? opcoesDeLocal : null} local={local} />
      <section aria-labelledby={tituloId} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id={tituloId} className="font-titulo text-xl font-semibold">
            {M.titulosDaSecao[secao]}
          </h2>
          <div className="flex flex-wrap gap-2" data-guia="exportar">
            {/* navegação comum (o navegador baixa o anexo e a página fica): nunca fetch, nunca prefetch */}
            <a href={urlDoCsv(secao, periodo, por, local)} className={classeDoBotao('secundario')}>
              {M.filtros.baixarCsv}
            </a>
            <Link href={urlDaImpressao(secao, periodo, por, local)} prefetch={false} className={classeDoBotao('secundario')}>
              {M.filtros.verImpressao}
            </Link>
          </div>
        </div>
        {/* PD-135 (RN-NPS-12): a lista nominal com o motivo grava a leitura (auditRead, em relatorioNps) */}
        {secao === 'nps' && <p className="max-w-3xl text-sm text-suave">{MSG_NPS.relatorio.aviso}</p>}
        {secao === 'ranking' && (
          <>
            <p className="max-w-3xl text-sm text-suave">{M.ranking.aviso}</p>
            <CriterioDoRanking por={por} periodo={filtro.doLink} local={local} />
          </>
        )}
        {semDados(secao, dados) ? <p>{M.vazio}</p> : <ConteudoDaSecao secao={secao} dados={dados} comLocal={local !== null} papel={s.papel} />}
      </section>
    </>
  );
}
