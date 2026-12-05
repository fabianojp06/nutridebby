import { getDb, type Db } from '@/db/client';
import type { TenantContext } from '@/db/tenant';
import { listarAntropometrias } from './antropometria';
import { diferencas, seriesDasAvaliacoes, type Ponto } from './evolucao-regras';
import { marcadoresDoPaciente, type SerieMarcador } from './exames';

// Plano 21 (AF-D76): as regras puras moram em evolucao-regras.ts (o portal importa só de lá); aqui fica o painel.
export {
  diferencas,
  formatarDiferenca,
  MSG_POUCOS_DADOS,
  seriesDasAvaliacoes,
  type AvaliacaoParaSeries,
  type Diferenca,
  type Ponto,
  type SerieEvolucao,
} from './evolucao-regras';

/** Casas para exibir um marcador de exame: o maior número de decimais digitado nos pontos, com teto de 3 (a aba Exames mostra o valor exato). */
export function casasDoMarcador(pontos: Ponto[]): number {
  return Math.min(3, Math.max(0, ...pontos.map((p) => (String(p.valor).split('.')[1] ?? '').length)));
}

/** Tudo o que a aba Evolução mostra. As leituras (antropometria, exames) são auditadas pelos serviços de origem. */
export async function evolucaoDoPaciente(ctx: TenantContext, patientId: string, db: Db = getDb()) {
  const [avaliacoes, marcadores] = await Promise.all([listarAntropometrias(ctx, patientId, db), marcadoresDoPaciente(ctx, patientId, db)]);
  const series = seriesDasAvaliacoes(avaliacoes);
  return { avaliacoes: avaliacoes.length, series, diferencas: diferencas(series), marcadores: marcadores as SerieMarcador[] };
}
