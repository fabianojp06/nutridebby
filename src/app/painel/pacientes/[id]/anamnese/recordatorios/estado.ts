import { arredondar, formatarDecimal, lerDecimal } from '@/lib/numero';
import type { MedidaDoItem } from '@/db/schema';
import type { AlimentoEncontrado, Nutrientes100 } from '@/modules/alimentos/busca';
import type { Fonte } from '@/modules/alimentos/fontes';
import { gramasDaMedida, QTD_MEDIDA_MAX } from '@/modules/alimentos/medidas-constantes';
import { lerQuantidade, type MicrosPorCem } from '@/modules/plano-alimentar/calculo';
import type { ItemDoRecordatorio } from '@/modules/recordatorio/calculo';
import { MSG_RECORDATORIO as M } from '@/modules/recordatorio/constantes';
import type { RecordatorioAberto } from '@/modules/recordatorio/recordatorios';

/**
 * Plano 27, Tarefa 9b (spec §7): o estado do editor do recordatório — controlado (o React 19 limpa o campo não controlado
 * depois do erro da action, e a nutricionista não pode perder o digitado). Puro: sem React, para o teste e o cliente.
 */
export type MedidaEscolhida = { nome: string; plural: string; gramas: number };
export type ItemEd = {
  id: string;
  /** Nulo = "Item sem cadastro" (só a descrição, sem cálculo). */
  foodId: string | null;
  nome: string;
  fonte: Fonte | null;
  porCem: Nutrientes100 | null;
  micros: MicrosPorCem | null;
  medidas: MedidaEscolhida[];
  medida: MedidaEscolhida | null;
  qtdTexto: string;
  quantidadeTexto: string;
  /** Sem cadastro: o item. */
  descricao: string;
  preparo: string;
};
export type RefeicaoEd = { id: string; refeicao: string; refeicaoNome: string; horario: string; local: string; itens: ItemEd[] };
export type EstadoEd = { diaRelatado: string; diaAtipico: boolean; observacao: string; refeicoes: RefeicaoEd[] };

const numTexto = (n: number): string => String(n).replace('.', ',');

/** Gramas do item como a tela os mostra: pela medida (quantidade × gramas da medida) ou digitados; nulo = erro. */
export function gramasDoItem(i: ItemEd): number | null {
  if (i.foodId === null) return null;
  if (!i.medida) return lerQuantidade(i.quantidadeTexto);
  const q = lerDecimal(i.qtdTexto);
  if (q === null || Number.isNaN(q) || q <= 0 || q > QTD_MEDIDA_MAX) return null;
  return lerQuantidade(gramasDaMedida(q, i.medida.gramas));
}

export const novoId = (): string => crypto.randomUUID();

export function itemDoAlimento(a: AlimentoEncontrado, id: string = novoId()): ItemEd {
  return {
    id, foodId: a.id, nome: a.nome, fonte: a.fonte, porCem: a.porCem, micros: a.micros,
    medidas: a.medidas.map((m) => ({ nome: m.nome, plural: m.plural, gramas: m.gramas })),
    medida: null, qtdTexto: '1', quantidadeTexto: '100', descricao: '', preparo: '',
  };
}

export const itemSemCadastro = (id: string = novoId()): ItemEd => ({
  id, foodId: null, nome: '', fonte: null, porCem: null, micros: null, medidas: [], medida: null, qtdTexto: '1', quantidadeTexto: '', descricao: '', preparo: '',
});

export const refeicaoVazia = (refeicao = 'Café da manhã', id: string = novoId()): RefeicaoEd => ({ id, refeicao, refeicaoNome: '', horario: '', local: '', itens: [] });

/** O recordatório aberto (ou um em branco com o dia relatado) como o editor o edita. */
export function estadoInicial(a: RecordatorioAberto | null, diaPadrao: string): EstadoEd {
  if (!a) return { diaRelatado: diaPadrao, diaAtipico: false, observacao: '', refeicoes: [refeicaoVazia()] };
  return {
    diaRelatado: a.diaRelatado,
    diaAtipico: a.diaAtipico,
    observacao: a.observacao ?? '',
    refeicoes: a.refeicoes.map((r) => ({
      id: novoId(),
      refeicao: r.refeicao,
      refeicaoNome: r.refeicaoNome ?? '',
      horario: r.horario ?? '',
      local: r.local ?? '',
      itens: r.itens.map((i): ItemEd => {
        const c = i.congelado;
        const m: MedidaDoItem | null = i.medida;
        return {
          id: i.id,
          foodId: i.foodId,
          nome: i.alimentoNome ?? '',
          fonte: c?.fonte ?? null,
          porCem: c ? { kcal: c.kcal, proteinaG: c.proteinaG, carboidratoG: c.carboidratoG, lipidioG: c.lipidioG, fibraG: c.fibraG } : null,
          micros: c?.micros ?? null,
          medidas: [],
          medida: m ? { nome: m.nome, plural: m.plural, gramas: m.gramas } : null,
          qtdTexto: m ? numTexto(m.qtd) : '1',
          quantidadeTexto: i.quantidadeG === null ? '' : numTexto(i.quantidadeG),
          descricao: i.foodId ? '' : (i.descricao ?? ''),
          preparo: i.foodId ? (i.descricao ?? '') : '',
        };
      }),
    })),
  };
}

/** A entrada das funções puras de cálculo (o total é recalculado no cliente enquanto digita). */
export const paraCalculo = (e: EstadoEd): ItemDoRecordatorio[] =>
  e.refeicoes.flatMap((r) => r.itens.map((i) => ({ id: i.id, quantidadeG: gramasDoItem(i), porCem: i.foodId ? i.porCem : null, micros: i.micros })));

/** O corpo que `salvarRecordatorio` valida (a mesma forma do teste do módulo). */
export function paraEnvio(e: EstadoEd) {
  return {
    diaRelatado: e.diaRelatado,
    diaAtipico: e.diaAtipico,
    observacao: e.observacao,
    refeicoes: e.refeicoes.map((r) => ({
      refeicao: r.refeicao,
      refeicaoNome: r.refeicaoNome,
      horario: r.horario,
      local: r.local,
      itens: r.itens.map((i) =>
        i.foodId === null
          ? { id: i.id, foodId: null, descricao: i.descricao }
          : {
              id: i.id,
              foodId: i.foodId,
              quantidadeG: i.medida ? null : i.quantidadeTexto,
              medida: i.medida ? { ...i.medida, qtd: lerDecimal(i.qtdTexto) } : null,
              preparo: i.preparo,
            },
      ),
    })),
  };
}

/** "{Refeição} · {horário}" (a `legend` do bloco); "Outro" mostra o nome digitado. */
export const rotuloDaRefeicao = (r: RefeicaoEd): string => {
  const nome = r.refeicao === 'Outro' ? r.refeicaoNome.trim() || 'Outro' : r.refeicao;
  return r.horario ? `${nome} · ${r.horario}` : nome;
};

/** Quantidade do item para a tela: "2 unidades · 100 g" ou "100 g"; nulo com a quantidade em erro. */
export const quantidadeNaTela = (i: ItemEd): string | null => {
  const g = gramasDoItem(i);
  return g === null ? null : `${formatarDecimal(arredondar(g, 2), g % 1 === 0 ? 0 : 1)} g`;
};

/** O id de DOM do campo de uma chave de erro do servidor (`item:{id}:quantidadeG` → `c-item-{id}-quantidadeG`). */
export const idDoCampo = (chave: string): string => `c-${chave.replaceAll(':', '-')}`;

/** Chaves de erro que dependem da posição (`refeicao:{n}:…`) viram o id da refeição do estado atual. */
export function errosParaOEstado(erros: Record<string, string>, e: EstadoEd): Record<string, string> {
  return Object.fromEntries(Object.entries(erros).map(([k, v]) => [k.replace(/^refeicao:(\d+)/, (_, n: string) => `refeicao:${e.refeicoes[Number(n)]?.id ?? n}`), v]));
}

/** Resumo do topo (§6.2): "Corrija {n} campo para salvar." */
export const resumoDosErros = (n: number): string => M.resumoErros(n);
