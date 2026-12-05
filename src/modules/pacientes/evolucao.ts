import { eq } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { lerAvaliacoes } from './antropometria';
import { FASES, type Fase } from './antropometria-constantes';
import { arquivosPorAvaliacao } from './avaliacao-arquivos';
import { idValido } from './base';
import { agruparMarcadores, lerExames, type SerieMarcador } from './exames';
import { diferencas, seriesDasAvaliacoes, seriesDaFase, type AvaliacaoParaSeries, type Diferenca, type Ponto, type SerieEvolucao } from './evolucao-regras';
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
    const fase = faseDaAvaliacao(a, nascimento);
    porFase[fase] += 1;
    return {
      data: a.data,
      createdAt: a.createdAt,
      circunferencias: a.circunferencias,
      pesoKg: a.pesoKg,
      imc: a.imc,
      percGordura: a.percGordura,
      metodo: metodoDaAvaliacao(a),
      fase,
      pesoEstimado: a.pesoEstimado,
      alturaEstimada: a.alturaEstimada,
    };
  });
  const todas = seriesDasAvaliacoes(avaliacoes);
  const series = o.fase ? seriesDaFase(todas, o.fase) : todas;
  return { avaliacoes: avaliacoes.length, porFase, series, diferencas: diferencas(series), marcadores: agruparMarcadores(exames), temFoto };
}
