import type { ItemDaBusca, ResultadoDaBusca } from '@/modules/busca/busca';
import { MSG_BUSCA } from '@/modules/busca/textos';

/**
 * Plano 28 (T3, RN-594, RN-595): a parte pura do campo de busca do cabeçalho — a lista achatada na ordem de tela, o texto da
 * região viva, a navegação por setas e o atalho. O componente (`busca-cabecalho.tsx`) só liga isto aos eventos.
 */
export type GrupoDaBusca = 'pacientes' | 'telas' | 'conteudos' | 'modelos';
export const ORDEM_DOS_GRUPOS: readonly GrupoDaBusca[] = ['pacientes', 'telas', 'conteudos', 'modelos'];

export type OpcaoDaBusca = ItemDaBusca & { opcaoId: string; grupo: GrupoDaBusca | 'todos' };
export type GrupoComOpcoes = { chave: GrupoDaBusca; titulo: string; tituloId: string; opcoes: OpcaoDaBusca[] };

/** Os grupos com o que mostrar, e a lista achatada (a ordem das setas) com o "Ver todos os resultados" no fim. */
export function organizar(r: ResultadoDaBusca, termo: string): { grupos: GrupoComOpcoes[]; opcoes: OpcaoDaBusca[] } {
  let i = 0;
  const grupos: GrupoComOpcoes[] = [];
  for (const chave of ORDEM_DOS_GRUPOS) {
    if (!r[chave].length) continue;
    grupos.push({
      chave,
      titulo: MSG_BUSCA.grupos[chave],
      tituloId: `busca-grupo-${chave}`,
      opcoes: r[chave].map((item) => ({ ...item, opcaoId: `busca-opcao-${i++}`, grupo: chave })),
    });
  }
  const opcoes = grupos.flatMap((g) => g.opcoes);
  if (opcoes.length) opcoes.push({ rotulo: MSG_BUSCA.verTodos, detalhe: '', href: `/painel/busca?q=${encodeURIComponent(termo)}`, opcaoId: `busca-opcao-${i}`, grupo: 'todos' });
  return { grupos, opcoes };
}

/** O texto da região viva (`role="status"`): sempre montada; só o texto muda (RN-594). */
export function textoDoStatus(estado: 'ocioso' | 'buscando' | 'ok' | 'erro', termo: string, total: number): string {
  if (estado === 'buscando') return MSG_BUSCA.buscando;
  if (estado === 'erro') return MSG_BUSCA.erro;
  if (estado === 'ok') return total > 0 ? MSG_BUSCA.resultados(total) : MSG_BUSCA.nada(termo);
  return '';
}

/** Seta para baixo/cima: percorre as opções em volta (sem opção ativa, baixo vai à primeira e cima à última). */
export function proximoAtivo(atual: number, total: number, tecla: 'ArrowDown' | 'ArrowUp'): number {
  if (total <= 0) return -1;
  if (atual < 0) return tecla === 'ArrowDown' ? 0 : total - 1;
  return tecla === 'ArrowDown' ? (atual + 1) % total : (atual - 1 + total) % total;
}

/** SP-D52: o único atalho é Ctrl+K / Cmd+K — nenhuma tecla sozinha (WCAG 2.1.4). */
export function ehAtalhoDaBusca(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): boolean {
  return e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
}

/** RN-588 no cliente: o termo só vai à rota com pelo menos 2 caracteres depois do `trim`. */
export const termoDigitado = (q: string): string | null => {
  const t = q.replace(/\s+/g, ' ').trim();
  return Array.from(t).length >= 2 ? t : null;
};
