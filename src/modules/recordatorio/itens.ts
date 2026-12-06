import type { MedidaDoItem, recordatorioItens } from '@/db/schema';
import { lerCongelados, type Congelado } from '@/modules/plano-alimentar/congelados';
import type { ItemDoRecordatorio } from './calculo';

/**
 * Plano 27, Tarefa 9 (RN-541): o item do recordatório como a tela, a exportação e o PDF o leem — o congelado por 100 g já no
 * formato do plano (`lerCongelados`). Sem banco: só a forma da linha.
 */
/** O item como a tela e o PDF o leem: o congelado (por 100 g) já no formato do plano. `congelado` nulo = item sem cadastro. */
export type ItemAberto = {
  id: string;
  foodId: string | null;
  /** Item com alimento: o nome copiado ao salvar; sem cadastro: nulo (o texto está em `descricao`). */
  alimentoNome: string | null;
  quantidadeG: number | null;
  medida: MedidaDoItem | null;
  medidaCaseiraTxt: string | null;
  /** Sem cadastro: o item; com alimento: o preparo. */
  descricao: string | null;
  congelado: Congelado | null;
};
export type RefeicaoAberta = { refeicao: string; refeicaoNome: string | null; horario: string | null; local: string | null; itens: ItemAberto[] };

const comoCalculo = (i: ItemAberto): ItemDoRecordatorio => ({
  id: i.id,
  quantidadeG: i.quantidadeG,
  porCem: i.congelado ? { kcal: i.congelado.kcal, proteinaG: i.congelado.proteinaG, carboidratoG: i.congelado.carboidratoG, lipidioG: i.congelado.lipidioG, fibraG: i.congelado.fibraG } : null,
  micros: i.congelado?.micros ?? null,
});
/** A entrada das funções puras de `calculo.ts` a partir do que o banco devolveu (o editor e o PDF usam a mesma). */
export const itensParaCalculo = (itens: ItemAberto[]): ItemDoRecordatorio[] => itens.map(comoCalculo);

export function comoItem(i: typeof recordatorioItens.$inferSelect): ItemAberto {
  return {
    id: i.id,
    foodId: i.foodId,
    alimentoNome: i.alimentoNome,
    quantidadeG: i.quantidadeG,
    medida: i.medida ?? null,
    medidaCaseiraTxt: i.medidaCaseiraTxt,
    descricao: i.descricao,
    congelado: i.foodId && i.nutrientes ? lerCongelados(i.nutrientes) : null,
  };
}

/** Agrupa os itens (já na ordem gravada) em refeições: itens seguidos com a mesma refeição, nome, horário e local. */
export function agruparRefeicoes(linhas: (typeof recordatorioItens.$inferSelect)[]): RefeicaoAberta[] {
  const out: RefeicaoAberta[] = [];
  for (const l of [...linhas].sort((a, b) => a.ordem - b.ordem)) {
    const horario = l.horario?.slice(0, 5) ?? null;
    const ultima = out[out.length - 1];
    if (ultima && ultima.refeicao === l.refeicao && ultima.refeicaoNome === l.refeicaoNome && ultima.horario === horario && ultima.local === l.local) ultima.itens.push(comoItem(l));
    else out.push({ refeicao: l.refeicao, refeicaoNome: l.refeicaoNome, horario, local: l.local, itens: [comoItem(l)] });
  }
  return out;
}

