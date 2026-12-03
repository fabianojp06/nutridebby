'use server';

import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { atribuirMeta, editarMeta, encerrarMeta, MetaError, MetaNaoEncontradaError, type EntradaMeta } from '@/modules/metas/equipe';
import { MSG_METAS } from '@/modules/metas/constantes';
import { PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';

/**
 * Plano 27, Tarefa 7b (US-528, RN-546): as actions da seção Metas da aba Plano alimentar e do registro da meta. O módulo
 * confere tudo de novo (sessão nutri, paciente travado, datas, limite). A URL de volta leva só códigos curtos (`?meta=` na
 * seção, `?ok=`/`?erro=` no registro), nunca texto nem o título da meta (RN-551).
 */
const aba = (patientId: string) => `/painel/pacientes/${patientId}/plano-alimentar`;
const registro = (patientId: string, metaId: string) => `${aba(patientId)}/metas/${metaId}`;

export type FormMetaState = { erros?: Record<string, string>; envio?: number };

/** Os campos do formulário como o módulo os recebe; o que não veio no FormData fica `undefined` (com modelo, vem dele). */
function entradaDo(fd: FormData): EntradaMeta {
  const campo = (k: string) => {
    const v = fd.get(k);
    return v === null ? undefined : String(v);
  };
  return { modeloId: campo('modeloId'), titulo: campo('titulo'), comoFazer: campo('comoFazer'), categoria: campo('categoria'), inicio: campo('inicio'), fim: campo('fim') };
}

/** Recusas do módulo como erros do formulário; não encontrado → 404; o resto sobe. */
function comoErros(e: unknown): FormMetaState {
  if (e instanceof MetaError) return { erros: e.erros, envio: Date.now() };
  if (e instanceof PacienteBloqueadoError) return { erros: { geral: MSG_METAS.painel.bloqueado }, envio: Date.now() };
  if (e instanceof PacienteNaoEncontradoError || e instanceof MetaNaoEncontradaError) notFound();
  throw e;
}

/** "Adicionar meta": sucesso volta à seção com "Meta adicionada." (o foco no título da seção). */
export async function atribuirMetaAction(patientId: string, _prev: FormMetaState, formData: FormData): Promise<FormMetaState> {
  const { ctx, tenant } = await requireNutri(aba(patientId));
  try {
    await atribuirMeta(ctx, patientId, entradaDo(formData), tenant);
  } catch (e) {
    return comoErros(e);
  }
  revalidatePath(aba(patientId));
  redirect(`${aba(patientId)}?meta=adicionada#metas-titulo`);
}

/** "Editar" (no registro da meta): sucesso volta ao registro com "Meta salva.". */
export async function editarMetaAction(patientId: string, metaId: string, _prev: FormMetaState, formData: FormData): Promise<FormMetaState> {
  const { ctx, tenant } = await requireNutri(registro(patientId, metaId));
  try {
    await editarMeta(ctx, patientId, metaId, entradaDo(formData), tenant);
  } catch (e) {
    return comoErros(e);
  }
  revalidatePath(aba(patientId));
  revalidatePath(registro(patientId, metaId));
  redirect(`${registro(patientId, metaId)}?ok=salva`);
}

/** O código da recusa de "Encerrar" na URL (o texto volta pela tela: `AvisoDaMeta`/página do registro). */
const codigoDe = (e: unknown): 'nao_ativa' | 'bloqueado' => {
  if (e instanceof MetaError) return 'nao_ativa';
  if (e instanceof PacienteBloqueadoError) return 'bloqueado';
  if (e instanceof PacienteNaoEncontradoError || e instanceof MetaNaoEncontradaError) notFound();
  throw e;
};

/**
 * "Encerrar" com "Alcançada" ou "Encerrada sem alcançar" (com confirmação). `volta`: a seção (`?meta=` e o foco no título)
 * ou o registro da meta (`?ok=`/`?erro=`).
 */
export async function encerrarMetaAction(patientId: string, metaId: string, como: 'alcancada' | 'encerrada', volta: 'secao' | 'registro'): Promise<void> {
  const destino = volta === 'registro' ? registro(patientId, metaId) : aba(patientId);
  const { ctx } = await requireNutri(destino);
  let codigo: 'encerrada' | 'nao_ativa' | 'bloqueado' = 'encerrada';
  try {
    await encerrarMeta(ctx, patientId, metaId, como);
  } catch (e) {
    codigo = codigoDe(e);
  }
  revalidatePath(aba(patientId));
  if (volta === 'registro') {
    revalidatePath(destino);
    redirect(`${destino}?${codigo === 'encerrada' ? 'ok' : 'erro'}=${codigo}`);
  }
  redirect(`${destino}?meta=${codigo}#metas-titulo`);
}
