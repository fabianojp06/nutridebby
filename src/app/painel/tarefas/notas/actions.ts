'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { DbError } from '@/db/errors';
import { logger } from '@/lib/logger';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_NOTAS } from '@/modules/tarefas/constantes';
import { atualizarNota, criarNota, excluirNota, fixarNota, NotaError } from '@/modules/tarefas/notas';
import { LISTA_DE_NOTAS, listaComFalha, listaComLimite, listaComOk } from './url';

type CampoDoFormulario = 'titulo' | 'texto';

/**
 * Erro: os erros por campo (textos da §6.2, nunca o digitado — regra 3) e o que foi digitado (`valores`, só para a tela
 * remontar o formulário com ele); `envio` muda a cada resposta (`key` do formulário e foco no primeiro erro).
 */
export type NotaState = {
  erros?: Partial<Record<CampoDoFormulario | 'fixar' | 'geral', string>>;
  valores?: Record<CampoDoFormulario, string>;
  envio?: number;
};

const texto = (fd: FormData, campo: string) => {
  const v = fd.get(campo);
  return typeof v === 'string' ? v : '';
};
const valoresDe = (fd: FormData): Record<CampoDoFormulario, string> => ({ titulo: texto(fd, 'titulo'), texto: texto(fd, 'texto') });
/** Sempre diferente do envio anterior, mesmo com duas respostas no mesmo milissegundo. */
const proximoEnvio = (prev: NotaState = {}) => Math.max(Date.now(), (prev.envio ?? 0) + 1);

/**
 * As telas de Notas ficam sob `/painel/tarefas` (o layout das duas abas): revalidar a lista e a tela da nota na volta pelo
 * cliente. As notas não mexem no contador do menu (só as tarefas, RN-606), então o layout do painel fica.
 */
const revalidar = () => revalidatePath('/painel/tarefas', 'layout');

/** Só o consultório, a ação e o SQLSTATE no log — nunca o título, o texto nem a mensagem do erro (regra 3, RNF-606). */
function registrar(e: unknown, tenantId: string, acao: string): void {
  logger.error({ tenantId, acao, codigo: e instanceof DbError ? (e.code ?? undefined) : undefined }, 'notas: falha ao gravar');
}

/** A recusa do módulo (`NotaError`) vai para a tela como está; qualquer outro erro vira `MSG_NOTAS.erroGeral` e o log. */
function falhou(e: unknown, tenantId: string, acao: string, prev: NotaState, valores?: Record<CampoDoFormulario, string>): NotaState {
  const envio = proximoEnvio(prev);
  if (e instanceof NotaError) return { erros: e.erros, ...(valores ? { valores } : {}), envio };
  registrar(e, tenantId, acao);
  return { erros: { geral: MSG_NOTAS.erroGeral }, ...(valores ? { valores } : {}), envio };
}

/** US-602: "Salvar nota" na nota nova. Deu certo → a lista com "Nota criada.". */
export async function criarNotaAction(prev: NotaState, fd: FormData): Promise<NotaState> {
  const { ctx } = await requireNutri(LISTA_DE_NOTAS);
  const valores = valoresDe(fd);
  try {
    await criarNota(ctx, valores);
  } catch (e) {
    return falhou(e, ctx.tenantId, 'criar', prev, valores);
  }
  revalidar();
  redirect(listaComOk('criada', proximoEnvio(prev)));
}

/** US-602: "Salvar nota" na tela da nota. Deu certo → a lista com "Nota salva.". */
export async function salvarNotaAction(prev: NotaState, fd: FormData): Promise<NotaState> {
  const { ctx } = await requireNutri(LISTA_DE_NOTAS);
  const valores = valoresDe(fd);
  try {
    await atualizarNota(ctx, texto(fd, 'id'), valores);
  } catch (e) {
    return falhou(e, ctx.tenantId, 'salvar', prev, valores);
  }
  revalidar();
  redirect(listaComOk('salva', proximoEnvio(prev)));
}

/**
 * RN-610 / TN-D58: "Fixar no topo" (`fixar=1`) e "Desafixar" (qualquer outro valor) do cartão da lista — um formulário POST
 * por cartão, que funciona sem JavaScript. Volta sempre à lista: com "Nota fixada."/"Nota desafixada."; com 10 fixadas,
 * `?erro=fixadas&nota={id}` (o texto junto do cartão); nota que não está mais lá, a lista sem mensagem (o cartão sumiu);
 * erro inesperado, `?erro=falha`.
 */
export async function fixarNotaAction(fd: FormData): Promise<void> {
  const { ctx } = await requireNutri(LISTA_DE_NOTAS);
  const id = texto(fd, 'id');
  const fixar = texto(fd, 'fixar') === '1';
  let destino: string;
  try {
    await fixarNota(ctx, id, fixar);
    revalidar();
    destino = listaComOk(fixar ? 'fixada' : 'desafixada', proximoEnvio());
  } catch (e) {
    if (e instanceof NotaError) destino = e.erros.fixar ? listaComLimite(id, proximoEnvio()) : LISTA_DE_NOTAS;
    else {
      registrar(e, ctx.tenantId, 'fixar');
      destino = listaComFalha(proximoEnvio());
    }
  }
  redirect(destino);
}

/** "Excluir nota" (US-602), depois da confirmação no diálogo. Deu certo → a lista com "Nota excluída.". */
export async function excluirNotaAction(id: string): Promise<NotaState> {
  const { ctx } = await requireNutri(LISTA_DE_NOTAS);
  try {
    await excluirNota(ctx, typeof id === 'string' ? id : '');
  } catch (e) {
    return falhou(e, ctx.tenantId, 'excluir', {});
  }
  revalidar();
  redirect(listaComOk('excluida', proximoEnvio()));
}
