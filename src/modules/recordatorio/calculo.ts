import { arredondar } from '@/lib/numero';
import type { Nutrientes100 } from '@/modules/alimentos/busca';
import type { ChaveNutriente } from '@/modules/alimentos/nutrientes';
import {
  distribuicaoMacros, indicadorMeta, kcalTexto, nutrientesDoItem, totalDosItens, totalMicros, ZERO,
  type ItemCalculo, type MicrosPorCem, type Nutrientes,
} from '@/modules/plano-alimentar/calculo';
import { MSG_RECORDATORIO } from './constantes';

/**
 * Plano 27, Tarefa 9a (RN-541 a RN-543, QP-D13, CS-522): a conta do recordatório é a do plano alimentar — este arquivo só
 * monta a entrada das funções puras de `plano-alimentar/calculo.ts` (nenhuma regra de arredondamento é repetida aqui) e
 * conta o que fica de fora. Puro (sem banco, sem React): o editor (cliente), o servidor e o PDF usam a mesma função.
 */

/** `porCem` nulo = "Item sem cadastro" (só descrição, sem cálculo); `quantidadeG` nulo = a quantidade em erro no editor. */
export type ItemDoRecordatorio = { id: string; quantidadeG: number | null; porCem: Nutrientes100 | null; micros: MicrosPorCem | null };
export type RefeicaoDoRecordatorio = { itens: ItemDoRecordatorio[] };

const CAMPOS = ['kcal', 'proteinaG', 'carboidratoG', 'lipidioG', 'fibraG'] as const;

/** RN-542: o item com alimento e quantidade entra na conta; sem cadastro (ou sem quantidade válida) fica fora e é contado. */
const calculavel = (i: ItemDoRecordatorio): i is ItemDoRecordatorio & { porCem: Nutrientes100; quantidadeG: number } => i.porCem !== null && i.quantidadeG !== null;

const paraOPlano = (itens: ItemDoRecordatorio[]): ItemCalculo[] =>
  itens.filter(calculavel).map((i) => ({ id: i.id, quantidadeG: i.quantidadeG, porCem: i.porCem, substituiItemId: null }));

export type TotalDoRecordatorio = {
  total: Nutrientes;
  /** Itens sem cadastro (ou sem quantidade): fora do total. */
  semCalculo: number;
  /** Itens calculados a que falta o valor na tabela, por nutriente (contam 0, como no plano; RN-230). */
  semValor: Record<keyof Nutrientes, number>;
};

/** RN-542: soma dos nutrientes de todos os itens (no recordatório não há substituição). Os mesmos itens e gramas dão o mesmo `Nutrientes` do plano (CS-522). */
export function totalDoRecordatorio(itens: ItemDoRecordatorio[]): TotalDoRecordatorio {
  const semValor = Object.fromEntries(CAMPOS.map((c) => [c, 0])) as Record<keyof Nutrientes, number>;
  for (const i of itens.filter(calculavel)) for (const c of nutrientesDoItem(i.porCem, i.quantidadeG).semValor) semValor[c] += 1;
  return { total: totalDosItens(paraOPlano(itens)), semCalculo: itens.filter((i) => !calculavel(i)).length, semValor };
}

/** O total de cada refeição, na ordem recebida (o total do dia é `totalDoRecordatorio` de todos os itens). */
export const porRefeicao = (refeicoes: RefeicaoDoRecordatorio[]): TotalDoRecordatorio[] => refeicoes.map((r) => totalDoRecordatorio(r.itens));

/** RN-235/RN-236: os micros do dia pelo catálogo do Plano 19; `semValor` = itens calculados sem o valor do nutriente. */
export function microsDoRecordatorio<C extends ChaveNutriente>(itens: ItemDoRecordatorio[], chaves: readonly C[]): Record<C, { total: number; semValor: number }> {
  const calc = itens.filter(calculavel);
  return totalMicros([{ itens: calc.map((i) => ({ id: i.id, quantidadeG: i.quantidadeG, porCem: i.porCem, substituiItemId: null, micros: i.micros })) }], chaves);
}

export { distribuicaoMacros, kcalTexto, ZERO };

/** "{n} item sem cálculo" / "{n} itens sem cálculo", ou nulo sem nenhum. */
export const avisoSemCalculo = (n: number): string | null => (n > 0 ? MSG_RECORDATORIO.itensSemCalculo(n) : null);

const sinal = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '');

/**
 * RN-543: "Meta do plano: {kcal} kcal · {rótulo} ({desvio})" e "Último gasto energético: {kcal} kcal ({diferença} kcal)".
 * Sem meta do plano publicado ou sem cálculo de GET, a linha some (nulo). Não é gravada (o recordatório não guarda a comparação).
 */
export function comparacaoDoRecordatorio(totalKcal: number, metaKcal: number | null, getKcal: number | null): { meta: string | null; get: string | null; faixa: 'verde' | 'amarelo' | 'vermelho' | null } {
  const ind = indicadorMeta(totalKcal, metaKcal);
  const dif = getKcal === null ? null : arredondar(totalKcal, 0) - arredondar(getKcal, 0);
  return {
    meta: ind && metaKcal !== null ? MSG_RECORDATORIO.comparacao.meta(kcalTexto(metaKcal), ind.rotulo, ind.texto) : null,
    get: getKcal !== null && dif !== null ? MSG_RECORDATORIO.comparacao.get(kcalTexto(getKcal), `${sinal(dif)}${kcalTexto(Math.abs(dif))}`) : null,
    faixa: ind?.faixa ?? null,
  };
}
