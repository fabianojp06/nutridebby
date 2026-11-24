import { FILTROS_DE_TAREFAS, MSG_TAREFAS, type FiltroDeTarefas } from '@/modules/tarefas/constantes';

/*
 * Plano 29 (§4.1): os endereços da lista de Tarefas. Puro (sem `'use client'` nem `'use server'`): a página monta os links
 * e o `volta` dos formulários, e as actions conferem o `volta` antes de redirecionar.
 */

export const LISTA = '/painel/tarefas';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TELA_DA_TAREFA = /^\/painel\/tarefas\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

type Valor = string | string[] | undefined;
export type ParametrosDaLista = { filtro: FiltroDeTarefas; pagina: number; paciente?: string };

/** `?filtro=` conhecido; o resto (ausente, repetido, desconhecido) cai em "Abertas" (RN-605). */
export function filtroDaUrl(v: Valor): FiltroDeTarefas {
  return typeof v === 'string' && (FILTROS_DE_TAREFAS as readonly string[]).includes(v) ? (v as FiltroDeTarefas) : 'abertas';
}

/** `?pagina=` inteiro de 1 a 9999; o resto, 1 (o módulo ainda leva a página fora da faixa para a mais próxima). */
export function paginaDaUrl(v: Valor): number {
  return typeof v === 'string' && /^[1-9]\d{0,3}$/.test(v) ? Number(v) : 1;
}

/** `?paciente=` só com cara de id; se não for paciente visível, o módulo o ignora (lista sem filtro). */
export function pacienteDaUrl(v: Valor): string | undefined {
  return typeof v === 'string' && UUID.test(v) ? v : undefined;
}

/** `?envio=<n>` que a action põe junto do `?ok=`: só dígitos, usado como marcador do foco, nunca como texto na tela. */
export function marcadorDaUrl(v: Valor): string {
  return typeof v === 'string' && /^\d{1,20}$/.test(v) ? v : '';
}

/** `?ok=` conhecido → o texto da §6.2; qualquer outra coisa, nada. */
export function textoDoOk(v: Valor): string {
  return typeof v === 'string' && Object.hasOwn(MSG_TAREFAS.ok, v) ? MSG_TAREFAS.ok[v as keyof typeof MSG_TAREFAS.ok] : '';
}

/** A lista com o filtro, a página e o paciente; sem os valores padrão ("Abertas", página 1), para o link ficar curto. */
export function hrefDaLista(p: Partial<ParametrosDaLista>): string {
  const q = new URLSearchParams();
  if (p.filtro && p.filtro !== 'abertas') q.set('filtro', p.filtro);
  if (p.pagina && p.pagina > 1) q.set('pagina', String(p.pagina));
  if (p.paciente) q.set('paciente', p.paciente);
  const s = q.toString();
  return s ? `${LISTA}?${s}` : LISTA;
}

const ORIGEM = 'http://tarefas.invalid';

/**
 * Para onde "Concluir"/"Reabrir" voltam (§4.1: a lista com o mesmo filtro e página): o `volta` do formulário só vale se for
 * a lista (dela, só o filtro, a página e o paciente conferidos) ou a tela de uma tarefa, no mesmo site. Senão, a lista.
 * Sempre com o `ok=` e o `envio=` (a mensagem e o foco, mesmo que a linha saia da lista).
 */
export function destinoDaAcao(volta: string, ok: keyof typeof MSG_TAREFAS.ok, envio: number): string {
  let u: URL | null;
  try {
    u = new URL(volta, ORIGEM);
  } catch {
    u = null;
  }
  const mesmoSite = !!u && u.origin === ORIGEM;
  const tela = mesmoSite ? TELA_DA_TAREFA.exec(u!.pathname) : null;
  const base =
    tela
      ? `${LISTA}/${tela[1]}`
      : mesmoSite && u!.pathname === LISTA
        ? hrefDaLista({ filtro: filtroDaUrl(u!.searchParams.get('filtro') ?? undefined), pagina: paginaDaUrl(u!.searchParams.get('pagina') ?? undefined), paciente: pacienteDaUrl(u!.searchParams.get('paciente') ?? undefined) })
        : LISTA;
  return `${base}${base.includes('?') ? '&' : '?'}ok=${ok}&envio=${envio}`;
}
