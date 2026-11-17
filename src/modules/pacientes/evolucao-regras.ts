import { arredondar, formatarDecimal } from '@/lib/numero';
import { CIRCUNFERENCIAS_DO_APP, CIRCUNFERENCIAS_LEGADAS, rotuloDaCircunferencia } from './antropometria-constantes';

/**
 * Plano 21 (AF-D76): as regras puras da Evolução — séries, diferença e formatação —, sem import de servidor. O portal e a
 * Jornada importam só daqui (guarda de grafo em `avaliacao-guardas.test.ts`: o portal nunca alcança `antropometria.ts` nem
 * `evolucao.ts`). `evolucao.ts` reexporta e fica só com `evolucaoDoPaciente` (painel).
 */
export const MSG_POUCOS_DADOS = 'Registre mais uma avaliação para ver a evolução';

export type Ponto = { data: string; valor: number };
export type SerieEvolucao = { id: string; rotulo: string; unidade: string; casas: number; pontos: Ponto[] };
export type Diferenca = { rotulo: string; casas: number; unidade: string; primeiro: Ponto; ultimo: Ponto; texto: string };

/**
 * AF-D64: tipo estrutural (não a linha do banco). O portal passa as linhas de `avaliacoesParaOPortalNaTransacao`, já
 * filtradas (colunas explícitas); o painel passa as linhas de `listarAntropometrias`. Na T7, `metodo` e `fase` entram,
 * obrigatórios.
 */
export type AvaliacaoParaSeries = { data: string; createdAt: Date; circunferencias: Record<string, number>; pesoKg: number | null; imc: number | null; percGordura: number | null };

/**
 * O rótulo da série de uma circunferência como o app mostra hoje: o legado com o rótulo de antes ("Braço"; a série antiga
 * continua separada da sucessora, AF-D51) e os ids novos pela fonte única ("Braço relaxado (direito)").
 */
export function rotuloDaCircunferenciaNoApp(id: string): string {
  return CIRCUNFERENCIAS_LEGADAS.find((l) => l.id === id)?.rotulo ?? rotuloDaCircunferencia(id);
}

/**
 * Uma série por medida, só com as datas em que ela foi medida; série sem ponto some. Circunferências só as de
 * `CIRCUNFERENCIAS_DO_APP`, por id exato (RN-345); na T7, as do painel passam a ser por grupo.
 */
export function seriesDasAvaliacoes(avaliacoes: readonly AvaliacaoParaSeries[]): SerieEvolucao[] {
  const asc = [...avaliacoes].sort((a, b) => a.data.localeCompare(b.data) || a.createdAt.getTime() - b.createdAt.getTime());
  const serie = (id: string, rotulo: string, unidade: string, casas: number, valor: (a: AvaliacaoParaSeries) => number | null | undefined): SerieEvolucao => ({
    id,
    rotulo,
    unidade,
    casas,
    pontos: asc.flatMap((a) => {
      const v = valor(a);
      return typeof v === 'number' ? [{ data: a.data, valor: v }] : [];
    }),
  });
  return [
    serie('peso', 'Peso', 'kg', 1, (a) => a.pesoKg),
    serie('imc', 'IMC', '', 2, (a) => a.imc),
    serie('perc_gordura', '% de gordura', '%', 2, (a) => a.percGordura),
    ...CIRCUNFERENCIAS_DO_APP.map((id) => serie(`circ_${id}`, rotuloDaCircunferenciaNoApp(id), 'cm', 1, (a) => a.circunferencias[id])),
  ].filter((s) => s.pontos.length > 0);
}

/** US-017: "−3,2 kg" (sinal de menos tipográfico), "+1,0 kg", "0,0 kg". */
export function formatarDiferenca(v: number, casas: number, unidade: string): string {
  // arredonda o módulo e aplica o sinal depois: `arredondar` leva meios negativos para +∞ (−2,5 → −2), o que assimetriza.
  const r = arredondar(Math.abs(v), casas);
  const sinal = r === 0 ? '' : v < 0 ? '−' : '+';
  return `${sinal}${formatarDecimal(r, casas)}${unidade ? ` ${unidade}` : ''}`;
}

/** Primeiro × último registro de cada série com 2 pontos ou mais. */
export function diferencas(series: SerieEvolucao[]): Diferenca[] {
  return series
    .filter((s) => s.pontos.length >= 2)
    .map((s) => {
      const primeiro = s.pontos[0];
      const ultimo = s.pontos[s.pontos.length - 1];
      return { rotulo: s.rotulo, casas: s.casas, unidade: s.unidade, primeiro, ultimo, texto: formatarDiferenca(ultimo.valor - primeiro.valor, s.casas, s.unidade) };
    });
}
