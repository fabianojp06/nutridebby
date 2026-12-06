import { arredondar, formatarDecimal } from '@/lib/numero';
import {
  CIRCUNFERENCIAS_LEGADAS,
  IDS_DE_CIRCUNFERENCIA,
  MSG_ANTROPO,
  rotuloDaCircunferencia,
  type Fase,
  type MetodoComposicao,
} from './antropometria-constantes';

/**
 * Plano 21 (AF-D76): as regras puras da Evolução — séries, diferença e formatação —, sem import de servidor. O portal e a
 * Jornada importam só daqui (guarda de grafo em `avaliacao-guardas.test.ts`: o portal nunca alcança `antropometria.ts` nem
 * `evolucao.ts`). `evolucao.ts` reexporta e fica só com `evolucaoDoPaciente` (painel).
 */
export const MSG_POUCOS_DADOS = 'Registre mais uma avaliação para ver a evolução';

/**
 * RN-355: cada ponto traz a fase da avaliação e, nos de gestação e nos estimados, a `marca` ("Gestante", "estimado") que o
 * `GraficoLinha` do painel mostra. O portal e a Jornada nunca repassam `fase` nem `marca` (saem só com `{ data, valor }`,
 * `PontoDoApp`).
 */
export type Ponto = { data: string; valor: number; fase?: Fase; marca?: string };
export type GrupoDeSerie = 'medidas_basicas' | 'circunferencias' | 'composicao';
export type SerieEvolucao = { id: string; rotulo: string; unidade: string; casas: number; grupo: GrupoDeSerie; pontos: Ponto[] };
export type Diferenca = { rotulo: string; casas: number; unidade: string; primeiro: Ponto; ultimo: Ponto; texto: string };

/** O que o portal e a Jornada devolvem (RN-345, CS-332): as chaves de antes do Plano 21, nada de fase, marca ou grupo. */
export type PontoDoApp = { data: string; valor: number };
export type SerieDoApp = { id: string; rotulo: string; unidade: string; casas: number; pontos: PontoDoApp[] };
export type DiferencaDoApp = { rotulo: string; casas: number; unidade: string; primeiro: PontoDoApp; ultimo: PontoDoApp; texto: string };

/**
 * AF-D64: tipo estrutural (não a linha do banco). O portal passa as linhas de `avaliacoesParaOPortalNaTransacao`, já
 * filtradas (colunas explícitas); o painel mapeia cada linha de `listarAntropometrias` pelos helpers da RN-338
 * (`metodoDaAvaliacao`, `faseDaAvaliacao`). `metodo` e `fase` são obrigatórios: sem eles, o %G de bioimpedância e de
 * Weltman cairia em `perc_gordura` sem erro de tipo.
 */
export type AvaliacaoParaSeries = {
  data: string;
  createdAt: Date;
  circunferencias: Record<string, number>;
  pesoKg: number | null;
  imc: number | null;
  percGordura: number | null;
  metodo: MetodoComposicao;
  fase: Fase;
  pesoEstimado?: boolean;
  alturaEstimada?: boolean;
};

/**
 * O rótulo da série de uma circunferência como o app mostra hoje: o legado com o rótulo de antes ("Braço"; a série antiga
 * continua separada da sucessora, AF-D51) e os ids novos pela fonte única ("Braço relaxado (direito)").
 */
export function rotuloDaCircunferenciaNoApp(id: string): string {
  return CIRCUNFERENCIAS_LEGADAS.find((l) => l.id === id)?.rotulo ?? rotuloDaCircunferencia(id);
}

const ROTULO_DO_GRUPO: Record<GrupoDeSerie, string> = {
  medidas_basicas: MSG_ANTROPO.secoes.medidasBasicas,
  circunferencias: MSG_ANTROPO.secoes.circunferencias,
  composicao: MSG_ANTROPO.secoes.composicao,
};
const ORDEM_DOS_GRUPOS: readonly GrupoDeSerie[] = ['medidas_basicas', 'circunferencias', 'composicao'];

/** As séries de %G, uma por método (AF-D6): `perc_gordura` continua sendo a de dobras (o app e a IA leem só ela). */
const SERIES_DE_GORDURA: readonly { id: string; metodo: MetodoComposicao; rotulo: string }[] = [
  { id: 'perc_gordura', metodo: 'dobras', rotulo: MSG_ANTROPO.seriesDeGordura.dobras },
  { id: 'perc_gordura_bioimpedancia', metodo: 'bioimpedancia', rotulo: MSG_ANTROPO.seriesDeGordura.bioimpedancia },
  { id: 'perc_gordura_weltman', metodo: 'weltman', rotulo: MSG_ANTROPO.seriesDeGordura.weltman },
];

/** "Gestante", "estimado" ou as duas; `undefined` sem marca (a chave nem entra no ponto). */
function marcaDoPonto(a: AvaliacaoParaSeries, estimado: boolean): string | undefined {
  const marcas = [a.fase === 'gestante' ? MSG_ANTROPO.marcas.gestante : null, estimado ? MSG_ANTROPO.marcas.estimado : null].filter((m) => m !== null);
  return marcas.length ? marcas.join(', ') : undefined;
}

/**
 * Uma série por medida (RN-355), por grupo — Medidas básicas (peso, IMC), Circunferências (os 20 ids na ordem dos grupos e
 * os 3 legados em séries próprias "{rótulo} (medida antiga)", nunca somados à sucessora) e Composição corporal (uma série de
 * %G por método) —, só com as datas em que ela foi medida; série sem ponto some. Cada ponto traz a fase; os de gestação e
 * os estimados (o peso com peso estimado; o IMC com peso ou altura estimados) trazem a marca.
 */
export function seriesDasAvaliacoes(avaliacoes: readonly AvaliacaoParaSeries[]): SerieEvolucao[] {
  const asc = [...avaliacoes].sort((a, b) => a.data.localeCompare(b.data) || a.createdAt.getTime() - b.createdAt.getTime());
  const serie = (
    id: string,
    rotulo: string,
    grupo: GrupoDeSerie,
    unidade: string,
    casas: number,
    valor: (a: AvaliacaoParaSeries) => number | null | undefined,
    estimado: (a: AvaliacaoParaSeries) => boolean = () => false,
  ): SerieEvolucao => ({
    id,
    rotulo,
    unidade,
    casas,
    grupo,
    pontos: asc.flatMap((a) => {
      const v = valor(a);
      if (typeof v !== 'number') return [];
      const marca = marcaDoPonto(a, estimado(a));
      return [marca === undefined ? { data: a.data, valor: v, fase: a.fase } : { data: a.data, valor: v, fase: a.fase, marca }];
    }),
  });
  const circunferencia = (id: string) => serie(`circ_${id}`, rotuloDaCircunferencia(id), 'circunferencias', 'cm', 1, (a) => a.circunferencias[id]);
  return [
    serie('peso', 'Peso', 'medidas_basicas', 'kg', 1, (a) => a.pesoKg, (a) => a.pesoEstimado === true),
    serie('imc', 'IMC', 'medidas_basicas', '', 2, (a) => a.imc, (a) => a.pesoEstimado === true || a.alturaEstimada === true),
    ...IDS_DE_CIRCUNFERENCIA.map(circunferencia),
    ...CIRCUNFERENCIAS_LEGADAS.map((l) => circunferencia(l.id)),
    ...SERIES_DE_GORDURA.map((g) => serie(g.id, g.rotulo, 'composicao', '%', 2, (a) => (a.metodo === g.metodo ? a.percGordura : null))),
  ].filter((s) => s.pontos.length > 0);
}

/** O seletor "Séries" (US-340): os grupos na ordem, cada um com as séries e o número de pontos; grupo vazio some. */
export function seriesDisponiveis(series: readonly SerieEvolucao[]): { grupo: GrupoDeSerie; rotulo: string; series: { id: string; rotulo: string; pontos: number }[] }[] {
  return ORDEM_DOS_GRUPOS.flatMap((grupo) => {
    const doGrupo = series.filter((s) => s.grupo === grupo).map((s) => ({ id: s.id, rotulo: s.rotulo, pontos: s.pontos.length }));
    return doGrupo.length ? [{ grupo, rotulo: ROTULO_DO_GRUPO[grupo], series: doGrupo }] : [];
  });
}

/** O filtro "Fase" (AF-D37): só os pontos da fase; série sem ponto some. */
export function seriesDaFase(series: readonly SerieEvolucao[], fase: Fase): SerieEvolucao[] {
  return series.map((s) => ({ ...s, pontos: s.pontos.filter((p) => p.fase === fase) })).filter((s) => s.pontos.length > 0);
}

/** US-017: "−3,2 kg" (sinal de menos tipográfico), "+1,0 kg", "0,0 kg". */
export function formatarDiferenca(v: number, casas: number, unidade: string): string {
  // arredonda o módulo e aplica o sinal depois: `arredondar` leva meios negativos para +∞ (−2,5 → −2), o que assimetriza.
  const r = arredondar(Math.abs(v), casas);
  const sinal = r === 0 ? '' : v < 0 ? '−' : '+';
  return `${sinal}${formatarDecimal(r, casas)}${unidade ? ` ${unidade}` : ''}`;
}

/**
 * Primeiro × último registro de cada série com 2 pontos ou mais (AF-D37): só dentro da mesma fase — com a primeira e a
 * última em fases diferentes, "Fases diferentes" no lugar do número; com `fase`, só os pontos dela (o filtro "Fase").
 */
export function diferencas(series: readonly SerieEvolucao[], o: { fase?: Fase } = {}): Diferenca[] {
  return (o.fase ? seriesDaFase(series, o.fase) : series)
    .filter((s) => s.pontos.length >= 2)
    .map((s) => {
      const primeiro = s.pontos[0];
      const ultimo = s.pontos[s.pontos.length - 1];
      const texto = primeiro.fase !== ultimo.fase ? MSG_ANTROPO.fasesDiferentes : formatarDiferenca(ultimo.valor - primeiro.valor, s.casas, s.unidade);
      return { rotulo: s.rotulo, casas: s.casas, unidade: s.unidade, primeiro, ultimo, texto };
    });
}
