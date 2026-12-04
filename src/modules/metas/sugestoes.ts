import type { CategoriaMeta, LembreteSugerido } from '@/db/schema/questionarios-metas';

/**
 * Plano 27 (spec §6.3, RN-545): as 6 metas do botão "Incluir sugestões" — texto nosso, geral (a dica fixa da biblioteca pede
 * para ajustar cada uma ao paciente antes de atribuir), sem "Como fazer". Sem import de servidor.
 */
export type SugestaoDeMeta = { titulo: string; categoria: CategoriaMeta; lembreteSugerido: LembreteSugerido | null };

export const SUGESTOES_DE_METAS: readonly SugestaoDeMeta[] = [
  { titulo: 'Beber 2 L de água por dia', categoria: 'agua', lembreteSugerido: 'agua' },
  { titulo: 'Comer 3 porções de fruta por dia', categoria: 'alimentacao', lembreteSugerido: null },
  { titulo: 'Incluir verduras e legumes no almoço e no jantar', categoria: 'alimentacao', lembreteSugerido: 'refeicoes' },
  { titulo: 'Movimentar-se pelo menos 30 minutos por dia', categoria: 'atividade', lembreteSugerido: null },
  { titulo: 'Dormir pelo menos 7 horas', categoria: 'sono', lembreteSugerido: null },
  { titulo: 'Fazer as refeições sem celular ou TV', categoria: 'habitos', lembreteSugerido: null },
];
