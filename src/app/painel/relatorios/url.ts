import { semPermissaoPath } from '@/lib/session-rules';
import { idValido } from '@/modules/pacientes/base';
import type { Acesso } from '@/modules/relatorios/acesso';
import { RANKING_POR, SECOES, secaoTemLocal, type RankingPor, type Secao } from '@/modules/relatorios/constantes';
import { periodoDaUrl, type ErroDoPeriodo, type Periodo } from '@/modules/relatorios/periodo';

/**
 * Plano 26, T3 (§4.1): as rotas dos Relatórios e o que a URL diz — o período (`de`, `ate`), o critério do Ranking (`por`) e
 * a volta do CSV com `?erro=periodo`. Puro: as páginas, a impressão e a rota do CSV leem daqui.
 */
export const BASE = '/painel/relatorios';
export const ROTA_DA_SECAO: Record<Secao, string> = {
  pacientes: BASE,
  atendimentos: `${BASE}/atendimentos`,
  planos: `${BASE}/planos`,
  agenda: `${BASE}/agenda`,
  financeiro: `${BASE}/financeiro`,
  ranking: `${BASE}/ranking`,
  // PD-135: só da nutricionista (a página chama requireNutri; fora de ROTAS_DA_RECEPCAO)
  nps: `${BASE}/nps`,
};
export const ROTA_DA_IMPRESSAO = `${BASE}/imprimir`;
export const ROTA_DO_CSV = '/api/painel/relatorios/csv';

/**
 * Plano 26 (T11b, RE-D51): as páginas e a rota chamam `requireEquipe`/`requireApiEquipe` e o acesso é o da sessão — o papel e a
 * permissão do Financeiro (`secoesPermitidas`, RN-480).
 */
export const acessoDaEquipe = (papel: 'nutri' | 'recepcao', financeiro: boolean): Acesso => ({ papel, financeiro });

/** Plano 26 (RE-D47): "Sem permissão" para a seção que o acesso não vê — o Financeiro pela permissão, o resto por ser da nutricionista. */
export const semPermissaoDaSecao = (s: Secao): string => semPermissaoPath(s === 'financeiro' ? 'financeiro' : 'nutri');

export type ParametrosDaUrl = Record<string, string | string[] | undefined>;

/** Os `searchParams` da página como `URLSearchParams` (só os valores de texto; parâmetro repetido fica de fora). */
export function paraBusca(sp: ParametrosDaUrl): URLSearchParams {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === 'string') u.set(k, v);
  return u;
}

/** A seção pelo texto da URL (`?secao=` da impressão e do CSV); fora da lista, null. */
export function secaoDaUrl(v: string | null | undefined): Secao | null {
  return (SECOES as readonly string[]).includes(v ?? '') ? (v as Secao) : null;
}

export type FiltroDaUrl = {
  /** O período dos números (o padrão, se houve erro). */
  periodo: Periodo;
  erro: ErroDoPeriodo | null;
  /** O que veio na URL, para os `<select>` (null quando nem é um mês). */
  escolhido: { de: string | null; ate: string | null };
  /** O período que os links (abas, critério do Ranking) levam: o escolhido e válido; sem filtro ou com erro, nenhum. */
  doLink: { de: string; ate: string } | null;
  /** RN-492: "Mais consultas" sem `por`; `porValido` falso com um valor fora da lista. */
  por: RankingPor;
  porValido: boolean;
  /** Plano 26 (T11a, RN-482): o `?local=` no formato de id (a página só o usa se for uma das opções do consultório). */
  local: string | null;
};

/**
 * RN-481: o período da URL no fuso do consultório (`periodoDaUrl`). `?erro=periodo` (a volta do CSV que recusou o período)
 * sem outro erro vira "Período inválido. Mostrando os últimos 12 meses." com os números do padrão.
 */
export function filtroDaUrl(sp: URLSearchParams, agora: Date, fuso: string): FiltroDaUrl {
  const lido = periodoDaUrl(sp, agora, fuso);
  const voltaDoCsv = !lido.erro && sp.get('erro') === 'periodo';
  const r = voltaDoCsv ? { ...periodoDaUrl(new URLSearchParams(), agora, fuso), erro: 'invalido' as const, escolhido: { de: null, ate: null } } : lido;
  const comFiltro = !!sp.get('de') || !!sp.get('ate');
  const porBruto = sp.get('por');
  const por = (RANKING_POR as readonly string[]).includes(porBruto ?? '') ? (porBruto as RankingPor) : 'consultas';
  return {
    periodo: r.periodo,
    erro: r.erro,
    escolhido: r.escolhido,
    doLink: !r.erro && comFiltro ? { de: r.periodo.de, ate: r.periodo.ate } : null,
    por,
    porValido: porBruto === null || porBruto === '' || porBruto === por,
    local: idValido(sp.get('local')) ? sp.get('local') : null,
  };
}

function comBusca(caminho: string, pares: [string, string | null | undefined][]): string {
  const u = new URLSearchParams();
  for (const [k, v] of pares) if (v) u.set(k, v);
  const q = u.toString();
  return q ? `${caminho}?${q}` : caminho;
}

/** A página de uma seção, com o período (abas, "Voltar aos relatórios") ou o `?erro=periodo` (volta do CSV). */
export function urlDaSecao(secao: Secao, o: { de?: string; ate?: string; por?: RankingPor; erro?: 'periodo'; local?: string | null } = {}): string {
  return comBusca(ROTA_DA_SECAO[secao], [
    ['de', o.de],
    ['ate', o.ate],
    ['por', secao === 'ranking' ? o.por : null],
    ['local', secaoTemLocal(secao) ? o.local : null], // Planos (e a pesquisa de satisfação, PD-135) não têm local (RN-482)
    ['erro', o.erro],
  ]);
}

const daExportacao = (caminho: string, secao: Secao, p: Periodo, por: RankingPor, local: string | null) =>
  comBusca(caminho, [
    ['secao', secao],
    ['de', p.de],
    ['ate', p.ate],
    ['por', secao === 'ranking' ? por : null],
    ['local', local],
  ]);
/** "Baixar CSV": sempre o período (e o local) dos números da tela. */
export const urlDoCsv = (secao: Secao, p: Periodo, por: RankingPor, local: string | null = null) => daExportacao(ROTA_DO_CSV, secao, p, por, local);
/** "Ver versão para imprimir": sempre o período (e o local) dos números da tela. */
export const urlDaImpressao = (secao: Secao, p: Periodo, por: RankingPor, local: string | null = null) => daExportacao(ROTA_DA_IMPRESSAO, secao, p, por, local);

/** RN-493: a conferência da origem mora em `@/lib/navegacao-propria` (também a usa a impressão da agenda, Plano 23). */
export { navegacaoDaPropriaOrigem } from '@/lib/navegacao-propria';
