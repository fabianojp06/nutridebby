import type { DiaDaSemana } from '@/modules/plano-alimentar/dias';
import { gramasDoItem, type RefeicaoEstado } from './estado';

/** Os três painéis do rodapé da refeição aberta. A chave de cada um na tela é `<refeição>:<painel>`. */
export type PainelDaRefeicao = 'dados' | 'receita' | 'obs';
export const chaveDoPainel = (refeicaoId: string, p: PainelDaRefeicao) => `${refeicaoId}:${p}`;

/** Evento do link de um erro de campo (`BotaoPublicar`): o editor abre o que esconde o campo e leva o foco a ele. */
export const EVENTO_MOSTRAR_CAMPO = 'plano:mostrar-campo';

const PAINEL_DO_CAMPO: Record<string, PainelDaRefeicao> = { nome: 'dados', horario: 'dados', dias: 'dados', receita: 'receita', obs: 'obs' };

/** Abre ou fecha a refeição. `umaPorVez` (celular): abrir uma fecha as outras, para a página não crescer. */
export function alternarRefeicao(abertas: ReadonlySet<string>, id: string, umaPorVez: boolean): ReadonlySet<string> {
  if (abertas.has(id)) return new Set([...abertas].filter((x) => x !== id));
  return new Set(umaPorVez ? [id] : [...abertas, id]);
}

/** O que é preciso abrir para o campo (`<refeição>-obs`, `<item>-g`, `titulo`…) aparecer; null = campo sempre à vista. */
export function ondeFicaOCampo(
  idDoCampo: string,
  refeicoes: { id: string; itens: { id: string }[] }[],
): { tipo: 'configurar' } | { tipo: 'refeicao'; id: string; painel: PainelDaRefeicao | null } | null {
  if (['titulo', 'meta', 'macros'].includes(idDoCampo)) return { tipo: 'configurar' };
  const m = /^([0-9a-f-]{36})-(\w+)/i.exec(idDoCampo);
  const r = m && refeicoes.find((x) => x.id === m[1] || x.itens.some((i) => i.id === m[1]));
  return r ? { tipo: 'refeicao', id: r.id, painel: r.id === m[1] ? (PAINEL_DO_CAMPO[m[2]] ?? null) : null } : null;
}

/** O item tem erro do servidor ou quantidade que não dá para calcular: nunca fica escondido. */
export const itemComErro = (i: RefeicaoEstado['itens'][number], erros: Record<string, string>): boolean =>
  gramasDoItem(i) === null || Object.keys(erros).some((k) => k.startsWith(`item:${i.id}:`));

/** Algum erro na refeição (dela, de um item, ou sem dia nenhum): ela fica aberta enquanto o erro existir. */
export const refeicaoComErro = (r: RefeicaoEstado, livre: boolean, erros: Record<string, string>): boolean =>
  r.diasSemana.length === 0 || Object.keys(erros).some((k) => k.startsWith(`refeicao:${r.id}:`)) || (!livre && r.itens.some((i) => itemComErro(i, erros)));

/** Os painéis do rodapé com erro (ou com o aviso de que a refeição não vale no dia filtrado): não ficam escondidos. */
export function paineisComErro(r: Pick<RefeicaoEstado, 'id' | 'diasSemana'>, erros: Record<string, string>, filtroDia: DiaDaSemana | null): PainelDaRefeicao[] {
  const erro = (campo: string) => Boolean(erros[`refeicao:${r.id}:${campo}`]);
  const paineis: PainelDaRefeicao[] = [];
  if (erro('nome') || erro('horario') || erro('dias') || r.diasSemana.length === 0 || (filtroDia !== null && !r.diasSemana.includes(filtroDia))) paineis.push('dados');
  if (erro('receita')) paineis.push('receita');
  if (erro('observacao')) paineis.push('obs');
  return paineis;
}

/** O conjunto com o que falta; o mesmo objeto quando não falta nada (dá para usar no render sem repetir). */
export function comTodos(atual: ReadonlySet<string>, precisa: string[]): ReadonlySet<string> {
  return precisa.every((x) => atual.has(x)) ? atual : new Set([...atual, ...precisa]);
}
