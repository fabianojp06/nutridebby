import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import { MSG_NOTAS } from '@/modules/tarefas/constantes';

/*
 * Plano 29 (§4.1, US-602): os endereços e as mensagens da lista de Notas
 * (`/painel/tarefas/notas?ok=criada|salva|excluida|fixada|desafixada&erro=fixadas&nota=<id>&envio=<n>`). Puro: a página lê
 * os parâmetros e as actions montam os destinos. O texto vem sempre de `MSG_NOTAS` (nada da URL vai para a tela como veio).
 */

export const LISTA_DE_NOTAS = '/painel/tarefas/notas';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Valor = string | string[] | undefined;
export type OkDaNota = keyof typeof MSG_NOTAS.ok;

/** `?ok=` conhecido → o texto da §6.2; qualquer outra coisa, nada. */
export function textoDoOkDaNota(v: Valor): string {
  return typeof v === 'string' && Object.hasOwn(MSG_NOTAS.ok, v) ? MSG_NOTAS.ok[v as OkDaNota] : '';
}

/**
 * `?erro=`: `fixadas` (a 11ª fixada, TN-D58) com a nota do cartão (`?nota=`, só com cara de id), ou `falha` (erro
 * inesperado ao fixar, sem JavaScript). Desconhecido → nada.
 */
export function erroDaLista(erro: Valor, nota: Valor): { texto: string; nota: string | null } | null {
  if (erro === 'fixadas') return { texto: MSG_NOTAS.fixar.limite, nota: typeof nota === 'string' && UUID.test(nota) ? nota : null };
  if (erro === 'falha') return { texto: MSG_NOTAS.erroGeral, nota: null };
  return null;
}

const comEnvio = (base: string, envio: number) => `${base}${base.includes('?') ? '&' : '?'}envio=${envio}`;

/** A lista com a mensagem e o marcador do foco (`?envio=`, para a mesma ação repetida focar de novo). */
export const listaComOk = (ok: OkDaNota, envio: number) => comEnvio(`${LISTA_DE_NOTAS}?ok=${ok}`, envio);

/** A lista com o limite de fixadas junto do cartão (`nota` já é um id conferido pelo módulo). */
export const listaComLimite = (nota: string, envio: number) => comEnvio(`${LISTA_DE_NOTAS}?erro=fixadas&nota=${encodeURIComponent(nota)}`, envio);

export const listaComFalha = (envio: number) => comEnvio(`${LISTA_DE_NOTAS}?erro=falha`, envio);

/** "Atualizada em {dd/mm/aaaa} às {HH:mm}", no fuso do consultório (RN-06), nunca o relógio UTC do servidor. */
export function textoDaAtualizacao(instante: string, fuso: string): string {
  const hora = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instante));
  return MSG_NOTAS.atualizada(formatarDataNoFuso(instante, fuso), hora);
}
