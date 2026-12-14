import { eq } from 'drizzle-orm';
import { formatarDecimal } from '@/lib/numero';
import { getDb, type Db } from '@/db/client';
import { patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { lerAvaliacoes } from './antropometria';
import type { AnthropometryRow } from '@/db/schema';
import { FASES, type Fase } from './antropometria-constantes';
import { CARTOES_DA_COMPOSICAO, MSG_COMPOSICAO, unidadeDaDiferenca, type CampoDaComposicao } from './composicao-corporal';
import { arquivosPorAvaliacao } from './avaliacao-arquivos';
import { idValido } from './base';
import { agruparMarcadores, lerExames, type SerieMarcador } from './exames';
import { diferencas, formatarDiferenca, seriesDasAvaliacoes, seriesDaFase, type AvaliacaoParaSeries, type Diferenca, type Ponto, type SerieEvolucao } from './evolucao-regras';
import { faseDaAvaliacao, metodoDaAvaliacao } from './ferramentas-avaliacao';

// Plano 21 (AF-D76): as regras puras moram em evolucao-regras.ts (o portal importa só de lá); aqui fica o painel.
export {
  diferencas,
  formatarDiferenca,
  MSG_POUCOS_DADOS,
  seriesDasAvaliacoes,
  seriesDaFase,
  seriesDisponiveis,
  type AvaliacaoParaSeries,
  type Diferenca,
  type GrupoDeSerie,
  type Ponto,
  type SerieEvolucao,
} from './evolucao-regras';

/** Casas para exibir um marcador de exame: o maior número de decimais digitado nos pontos, com teto de 3 (a aba Exames mostra o valor exato). */
export function casasDoMarcador(pontos: Ponto[]): number {
  return Math.min(3, Math.max(0, ...pontos.map((p) => (String(p.valor).split('.')[1] ?? '').length)));
}

/** O filtro "Fase" da Evolução (`?fase=`): só os valores de `FASES`; qualquer outro (ou nenhum) é "Todas". */
export function faseDoFiltro(v: unknown): Fase | null {
  return typeof v === 'string' && (FASES as readonly string[]).includes(v) ? (v as Fase) : null;
}

/** A linha do banco como `AvaliacaoParaSeries`, pelos helpers da RN-338 (`metodoDaAvaliacao`, `faseDaAvaliacao`, AF-D64). */
function paraSeries(a: AnthropometryRow, nascimento: string | null): AvaliacaoParaSeries {
  return {
    data: a.data,
    createdAt: a.createdAt,
    circunferencias: a.circunferencias,
    pesoKg: a.pesoKg,
    imc: a.imc,
    percGordura: a.percGordura,
    metodo: metodoDaAvaliacao(a),
    fase: faseDaAvaliacao(a, nascimento),
    pesoEstimado: a.pesoEstimado,
    alturaEstimada: a.alturaEstimada,
  };
}

export type EvolucaoDoPaciente = {
  avaliacoes: number;
  /** Avaliações por fase (o filtro "Fase" sem avaliação mostra "Nenhuma avaliação desta fase."). */
  porFase: Record<Fase, number>;
  /** As séries da fase do filtro (ou todas), com a fase e a marca de cada ponto (RN-355). */
  series: SerieEvolucao[];
  diferencas: Diferenca[];
  marcadores: SerieMarcador[];
  /** "Comparar fotos" só com avaliação com foto (US-340). */
  temFoto: boolean;
};

/**
 * Tudo o que a aba Evolução mostra, numa transação (RNF-331): as avaliações (auditadas por `lerAvaliacoes`), o nascimento
 * (a fase das linhas legadas, RN-338), as contagens de fotos (uma consulta, sem `auditRead`: só diz se há foto) e os exames
 * (auditados por `lerExames`). Cada linha vira `AvaliacaoParaSeries` pelos helpers (`metodoDaAvaliacao`,
 * `faseDaAvaliacao`, AF-D64) — a linha crua nunca chega às séries. Com `fase`, as séries e a diferença só dessa fase.
 */
export async function evolucaoDoPaciente(ctx: TenantContext, patientId: string, db: Db = getDb(), o: { fase?: Fase | null } = {}): Promise<EvolucaoDoPaciente> {
  const porFase: Record<Fase, number> = { adulto: 0, idoso: 0, gestante: 0 };
  if (!idValido(patientId)) return { avaliacoes: 0, porFase, series: [], diferencas: [], marcadores: [], temFoto: false };
  const { linhas, nascimento, temFoto, exames } = await withTenant(
    ctx,
    async (tx) => {
      const linhas = await lerAvaliacoes(tx, patientId);
      const [p] = linhas.length ? await tx.select({ nascimento: patients.dataNascimento }).from(patients).where(eq(patients.id, patientId)) : [];
      const arquivos = linhas.length ? await arquivosPorAvaliacao(tx, patientId) : new Map<string, { fotos: number }>();
      return { linhas, nascimento: p?.nascimento ?? null, temFoto: [...arquivos.values()].some((a) => a.fotos > 0), exames: await lerExames(tx, patientId) };
    },
    db,
  );
  const avaliacoes = linhas.map((a): AvaliacaoParaSeries => {
    const mapeada = paraSeries(a, nascimento);
    porFase[mapeada.fase] += 1;
    return mapeada;
  });
  const todas = seriesDasAvaliacoes(avaliacoes);
  const series = o.fase ? seriesDaFase(todas, o.fase) : todas;
  return { avaliacoes: avaliacoes.length, porFase, series, diferencas: diferencas(series), marcadores: agruparMarcadores(exames), temFoto };
}

// ---------------------------------------------------------------------------------------------------------------------
// Composição corporal (proposta de 14/12/2026, entrega 1): só o painel da nutricionista. Nada daqui vai ao app do paciente.

/** A avaliação como a aba "Composição" a lê: as de séries, mais o id e a bioimpedância digitada (chaves de `CAMPOS_BIA`). */
export type AvaliacaoParaComposicao = AvaliacaoParaSeries & { id: string; bioimpedancia: Record<string, number | string | boolean> };

const ordemCronologica = (a: { data: string; createdAt: Date }, b: { data: string; createdAt: Date }) => a.data.localeCompare(b.data) || a.createdAt.getTime() - b.createdAt.getTime();

/** O valor numérico de um campo: `perc_gordura` é a coluna; o resto, chave de `bioimpedancia` (texto e booleano não contam). */
function valorDoCampo(a: AvaliacaoParaComposicao, id: string): number | null {
  const v = id === 'perc_gordura' ? a.percGordura : a.bioimpedancia[id];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Casas como digitadas (as gravadas têm até 2). */
const casasDoValor = (v: number) => Math.min(3, (String(v).split('.')[1] ?? '').length);

/**
 * Série nova: massa gorda e massa magra em kg por avaliação, só as de método `bioimpedancia` (RN-354: os métodos não se
 * comparam), em ordem cronológica e com a fase em cada ponto (o filtro por fase é `seriesDaFase`, RN-338). Campo ausente
 * (ou que não é número) não gera ponto; série sem ponto some. Casas = as digitadas, com teto de 2.
 */
export function seriesDeComposicao(avaliacoes: readonly AvaliacaoParaComposicao[]): SerieEvolucao[] {
  const asc = avaliacoes.filter((a) => a.metodo === 'bioimpedancia').sort(ordemCronologica);
  return (
    [
      { id: 'massa_gorda_kg', rotulo: 'Massa gorda' },
      { id: 'massa_magra_kg', rotulo: 'Massa magra' },
    ] as const
  )
    .map(({ id, rotulo }): SerieEvolucao => {
      const pontos = asc.flatMap((a) => {
        const v = valorDoCampo(a, id);
        return v === null ? [] : [{ data: a.data, valor: v, fase: a.fase }];
      });
      return { id, rotulo, unidade: 'kg', casas: Math.min(2, Math.max(0, ...pontos.map((p) => casasDoValor(p.valor)))), grupo: 'composicao', pontos };
    })
    .filter((s) => s.pontos.length > 0);
}

export type LinhaDoCartao = { id: string; sufixo: string; texto: string };
export type CartaoDaUltima = { id: string; titulo: string; linhas: LinhaDoCartao[] };
export type LinhaDeDiferenca = { id: string; rotulo: string; ultima: string; anterior: string | null; primeira: string | null };
export type PontoEmpilhado = { data: string; magra: number; gorda: number };
export type ComposicaoDoPaciente = {
  /** Avaliações com bioimpedância (qualquer fase). Zero → o estado vazio. */
  comBia: number;
  ultima: { id: string; data: string; fase: Fase; equipamento: string | null; cartoes: CartaoDaUltima[] } | null;
  /** Avaliações com bioimpedância da MESMA fase da última (a base da diferença e dos gráficos). */
  naFase: number;
  /** Há avaliação com bioimpedância de outra fase (fica fora da comparação). */
  outrasFases: boolean;
  anterior: { data: string } | null;
  primeira: { data: string } | null;
  diferencas: LinhaDeDiferenca[];
  empilhado: PontoEmpilhado[];
  /** Casas do gráfico empilhado: as digitadas nas massas (teto 2). */
  casasEmpilhado: number;
  /** Os gráficos de % de gordura por método (`seriesDasAvaliacoes`, sem regra paralela), da fase da última. */
  gordura: SerieEvolucao[];
};

const rotuloDoCampo = (id: string, unidade: string) => `${CARTOES_DA_COMPOSICAO.find((c) => c.campos.some((f) => f.id === id))?.titulo ?? id}${unidade === 'kg' || unidade === '%' ? ` (${unidade})` : unidade === 'anos' ? ' (anos)' : ' (nível)'}`;

/** Junta a massa gorda e a magra do mesmo registro: pela data, na ordem (duas avaliações no mesmo dia casam uma a uma). */
function empilhar(gorda: SerieEvolucao | undefined, magra: SerieEvolucao | undefined): PontoEmpilhado[] {
  if (!gorda || !magra) return [];
  const livres = [...magra.pontos];
  return gorda.pontos.flatMap((g) => {
    const i = livres.findIndex((m) => m.data === g.data);
    if (i < 0) return [];
    const [m] = livres.splice(i, 1);
    return [{ data: g.data, gorda: g.valor, magra: m.valor }];
  });
}

/**
 * O modelo da aba "Composição" (pura). A última avaliação com bioimpedância (qualquer fase) vira os cartões; a diferença
 * para a anterior e para a primeira só entre avaliações de bioimpedância da MESMA fase da última (RN-354, RN-338: o método
 * e a fase já vêm de `metodoDaAvaliacao` e `faseDaAvaliacao`); o gráfico empilhado e os de %G, da mesma fase.
 */
export function composicaoDasAvaliacoes(avaliacoes: readonly AvaliacaoParaComposicao[]): ComposicaoDoPaciente {
  const bia = avaliacoes.filter((a) => a.metodo === 'bioimpedancia').sort(ordemCronologica);
  const u = bia.at(-1);
  if (!u) return { comBia: 0, ultima: null, naFase: 0, outrasFases: false, anterior: null, primeira: null, diferencas: [], empilhado: [], casasEmpilhado: 0, gordura: [] };
  const daFase = bia.filter((a) => a.fase === u.fase);
  const anterior = daFase.length >= 2 ? daFase[daFase.length - 2] : null;
  const primeira = daFase.length >= 2 ? daFase[0] : null;
  const equipamento = typeof u.bioimpedancia.equipamento === 'string' && u.bioimpedancia.equipamento.trim() ? u.bioimpedancia.equipamento : null;
  const texto = (v: number, unidade: string) => `${formatarDecimal(v, casasDoValor(v))}${unidade ? ` ${unidade}` : ''}`;
  /** kg e % levam a unidade; a idade metabólica, "anos"; o nível do equipamento, "Nível 7" (sem classificação). */
  const exibido = (v: number, unidade: CampoDaComposicao['unidade']) => (unidade === 'nivel' ? `Nível ${texto(v, '')}` : texto(v, unidade === 'kg' || unidade === '%' || unidade === 'anos' ? unidade : ''));
  const cartoes = CARTOES_DA_COMPOSICAO.flatMap((c): CartaoDaUltima[] => {
    const linhas = c.campos.flatMap((f): LinhaDoCartao[] => {
      const v = valorDoCampo(u, f.id);
      return v === null ? [] : [{ id: f.id, sufixo: f.sufixo, texto: exibido(v, f.unidade) }];
    });
    return linhas.length ? [{ id: c.id, titulo: c.titulo, linhas }] : [];
  });
  const diferenca = (de: AvaliacaoParaComposicao | null, id: string, v: number, unidade: string): string | null => {
    if (!de) return null;
    const antes = valorDoCampo(de, id);
    if (antes === null) return MSG_COMPOSICAO.semDadoNaOutra;
    return formatarDiferenca(v - antes, Math.max(casasDoValor(v), casasDoValor(antes)), unidadeDaDiferenca(unidade as CampoDaComposicao['unidade']));
  };
  const linhasDeDiferenca = CARTOES_DA_COMPOSICAO.flatMap((c) => c.campos).flatMap((f): LinhaDeDiferenca[] => {
    const v = valorDoCampo(u, f.id);
    if (v === null) return [];
    return [
      {
        id: f.id,
        rotulo: rotuloDoCampo(f.id, f.unidade),
        ultima: exibido(v, f.unidade),
        anterior: diferenca(anterior, f.id, v, f.unidade),
        primeira: diferenca(primeira, f.id, v, f.unidade),
      },
    ];
  });
  const kgs = seriesDaFase(seriesDeComposicao(avaliacoes), u.fase);
  // as únicas séries do grupo `composicao` de `seriesDasAvaliacoes` são as de %G por método
  const gordura = seriesDaFase(seriesDasAvaliacoes(avaliacoes).filter((s) => s.grupo === 'composicao'), u.fase);
  return {
    comBia: bia.length,
    ultima: { id: u.id, data: u.data, fase: u.fase, equipamento, cartoes },
    naFase: daFase.length,
    outrasFases: bia.some((a) => a.fase !== u.fase),
    anterior: anterior ? { data: anterior.data } : null,
    primeira: primeira ? { data: primeira.data } : null,
    diferencas: linhasDeDiferenca,
    empilhado: empilhar(
      kgs.find((s) => s.id === 'massa_gorda_kg'),
      kgs.find((s) => s.id === 'massa_magra_kg'),
    ),
    casasEmpilhado: Math.max(0, ...kgs.map((s) => s.casas)),
    gordura,
  };
}

/**
 * A aba "Composição" (só leitura): as avaliações numa transação, com o `auditRead` de `lerAvaliacoes` (como a Evolução) e o
 * nascimento para a fase das linhas legadas (RN-338). Nenhuma gravação.
 */
export async function composicaoDoPaciente(ctx: TenantContext, patientId: string, db: Db = getDb()): Promise<ComposicaoDoPaciente> {
  if (!idValido(patientId)) return composicaoDasAvaliacoes([]);
  const { linhas, nascimento } = await withTenant(
    ctx,
    async (tx) => {
      const linhas = await lerAvaliacoes(tx, patientId);
      const [p] = linhas.length ? await tx.select({ nascimento: patients.dataNascimento }).from(patients).where(eq(patients.id, patientId)) : [];
      return { linhas, nascimento: p?.nascimento ?? null };
    },
    db,
  );
  return composicaoDasAvaliacoes(linhas.map((a) => ({ ...paraSeries(a, nascimento), id: a.id, bioimpedancia: a.bioimpedancia })));
}
