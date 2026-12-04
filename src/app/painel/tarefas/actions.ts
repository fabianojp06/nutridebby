'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { DbError } from '@/db/errors';
import { logger } from '@/lib/logger';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_TAREFAS } from '@/modules/tarefas/constantes';
import { atualizarTarefa, concluirTarefa, criarTarefa, excluirTarefa, reabrirTarefa, TarefaError } from '@/modules/tarefas/tarefas';
import { destinoDaAcao, LISTA } from './url';

type CampoDoFormulario = 'titulo' | 'detalhes' | 'prazo' | 'paciente';

/**
 * Erro: os erros por campo (textos da §6.2, nunca o digitado — regra 3) e o que foi digitado (`valores`, só para a tela
 * remontar o formulário com ele); `envio` muda a cada resposta (`key` do formulário e foco no primeiro erro).
 */
export type TarefaState = {
  erros?: Partial<Record<CampoDoFormulario | 'geral', string>>;
  valores?: Record<CampoDoFormulario, string>;
  envio?: number;
};

const CAMPOS: readonly CampoDoFormulario[] = ['titulo', 'detalhes', 'prazo', 'paciente'];
const texto = (fd: FormData, campo: string) => {
  const v = fd.get(campo);
  return typeof v === 'string' ? v : '';
};
const valoresDe = (fd: FormData) => Object.fromEntries(CAMPOS.map((c) => [c, texto(fd, c)])) as Record<CampoDoFormulario, string>;
/** Sempre diferente do envio anterior, mesmo com duas respostas no mesmo milissegundo. */
const proximoEnvio = (prev: TarefaState = {}) => Math.max(Date.now(), (prev.envio ?? 0) + 1);

/**
 * RN-606: o contador do menu mora no layout, que não refaz na navegação pelo cliente — toda ação que muda tarefa revalida
 * o layout do painel (e, com ele, as telas de baixo: a lista, a tela da tarefa e a ficha).
 */
const revalidar = () => revalidatePath('/painel', 'layout');

/**
 * A recusa do módulo (`TarefaError`, com os textos da §6.2) vai para a tela como está. Qualquer outro erro (o banco fora, um
 * conflito de transação) vira "Não foi possível salvar a tarefa. Tente de novo." e um log só com o consultório, a ação e o
 * SQLSTATE — nunca o título, os detalhes nem a mensagem do erro (regra 3).
 */
function falhou(e: unknown, tenantId: string, acao: string, prev: TarefaState, valores?: Record<CampoDoFormulario, string>): TarefaState {
  const envio = proximoEnvio(prev);
  if (e instanceof TarefaError) return { erros: e.erros, ...(valores ? { valores } : {}), envio };
  logger.error({ tenantId, acao, codigo: e instanceof DbError ? (e.code ?? undefined) : undefined }, 'tarefas: falha ao gravar');
  return { erros: { geral: MSG_TAREFAS.erroGeral }, ...(valores ? { valores } : {}), envio };
}

/** US-600: "Salvar tarefa" na tarefa nova. Deu certo → a lista com "Tarefa criada.". */
export async function criarTarefaAction(prev: TarefaState, fd: FormData): Promise<TarefaState> {
  const { ctx } = await requireNutri(LISTA);
  const valores = valoresDe(fd);
  try {
    await criarTarefa(ctx, valores);
  } catch (e) {
    return falhou(e, ctx.tenantId, 'criar', prev, valores);
  }
  revalidar();
  redirect(`${LISTA}?ok=criada&envio=${proximoEnvio(prev)}`);
}

/** US-600/US-601: "Salvar tarefa" na tela da tarefa (título, detalhes, prazo e paciente). Deu certo → a lista com "Tarefa salva.". */
export async function salvarTarefaAction(prev: TarefaState, fd: FormData): Promise<TarefaState> {
  const { ctx } = await requireNutri(LISTA);
  const valores = valoresDe(fd);
  try {
    await atualizarTarefa(ctx, texto(fd, 'id'), valores);
  } catch (e) {
    return falhou(e, ctx.tenantId, 'salvar', prev, valores);
  }
  revalidar();
  redirect(`${LISTA}?ok=salva&envio=${proximoEnvio(prev)}`);
}

/** "Concluir" (RN-602): volta para onde estava (a lista com o filtro e a página, ou a tela da tarefa) com "Tarefa concluída.". */
export async function concluirTarefaAction(prev: TarefaState, fd: FormData): Promise<TarefaState> {
  const { ctx } = await requireNutri(LISTA);
  try {
    await concluirTarefa(ctx, texto(fd, 'id'));
  } catch (e) {
    return falhou(e, ctx.tenantId, 'concluir', prev);
  }
  revalidar();
  redirect(destinoDaAcao(texto(fd, 'volta'), 'concluida', proximoEnvio(prev)));
}

/** "Reabrir" (RN-602): como "Concluir", com "Tarefa reaberta.". */
export async function reabrirTarefaAction(prev: TarefaState, fd: FormData): Promise<TarefaState> {
  const { ctx } = await requireNutri(LISTA);
  try {
    await reabrirTarefa(ctx, texto(fd, 'id'));
  } catch (e) {
    return falhou(e, ctx.tenantId, 'reabrir', prev);
  }
  revalidar();
  redirect(destinoDaAcao(texto(fd, 'volta'), 'reaberta', proximoEnvio(prev)));
}

/** "Excluir tarefa" (RN-603), depois da confirmação no diálogo. Deu certo → a lista com "Tarefa excluída.". */
export async function excluirTarefaAction(id: string): Promise<TarefaState> {
  const { ctx } = await requireNutri(LISTA);
  try {
    await excluirTarefa(ctx, typeof id === 'string' ? id : '');
  } catch (e) {
    return falhou(e, ctx.tenantId, 'excluir', {});
  }
  revalidar();
  redirect(`${LISTA}?ok=excluida&envio=${proximoEnvio()}`);
}
