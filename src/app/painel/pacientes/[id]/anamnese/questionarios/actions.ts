'use server';

import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { TEXTO_FORA_DO_PLANO_API } from '@/modules/planos/catalogo';
import { podeUsar } from '@/modules/planos/recursos';
import { PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { cancelarEnvio, EnvioError, EnvioNaoEncontradoError, enviarQuestionario, reenviar } from '@/modules/questionarios/envios';
import { codigoDoErro } from './avisos';

/**
 * Plano 27, Tarefa 3 (US-521, RN-523, RN-525, RN-539): enviar, cancelar e reenviar o questionário pela ficha (Anamnese ›
 * Questionários) e pelo bloco da consulta (`consultaId`). O módulo confere tudo de novo (sessão nutri, paciente, modelo,
 * consulta); a URL de volta leva só códigos curtos (`avisos.ts`), nunca texto nem nome de modelo.
 */
const daFicha = (patientId: string) => `/painel/pacientes/${patientId}/anamnese/questionarios`;
const daConsulta = (consultaId: string) => `/painel/agenda/consultas/${consultaId}`;

export type EnviarState = { erros?: Record<string, string>; envio?: number };

function naoEncontrado(e: unknown): never {
  if (e instanceof PacienteNaoEncontradoError || e instanceof EnvioNaoEncontradoError) notFound();
  throw e;
}

/** "Enviar questionário": pela ficha (modelo e consulta do formulário) ou pela consulta (a consulta é a da página). */
export async function enviarQuestionarioAction(patientId: string, consultaId: string | null, _prev: EnviarState, formData: FormData): Promise<EnviarState> {
  const volta = consultaId ? daConsulta(consultaId) : daFicha(patientId);
  const { ctx, tenant } = await requireNutri(volta);
  // fora do plano (a aba aberta antes da troca): o aviso do plano no formulário, nunca a página de erro
  if (!podeUsar(tenant, 'questionarios_pre_consulta')) return { erros: { geral: TEXTO_FORA_DO_PLANO_API }, envio: Date.now() };
  try {
    await enviarQuestionario(ctx, patientId, { modeloId: String(formData.get('modeloId') ?? ''), appointmentId: consultaId ?? String(formData.get('appointmentId') ?? '') });
  } catch (e) {
    if (e instanceof EnvioError) return { erros: e.erros, envio: Date.now() };
    naoEncontrado(e);
  }
  revalidatePath(daFicha(patientId));
  if (consultaId) revalidatePath(volta);
  redirect(consultaId ? `${volta}?questionario=enviado#questionario-pre-consulta` : `${volta}?ok=enviado`);
}

/** "Cancelar envio" (com confirmação): na tela do envio ou no bloco da consulta. */
export async function cancelarEnvioAction(patientId: string, envioId: string, consultaId: string | null): Promise<void> {
  const volta = consultaId ? daConsulta(consultaId) : `${daFicha(patientId)}/${envioId}`;
  const { ctx } = await requireNutri(volta);
  let codigo: string = 'cancelado';
  try {
    await cancelarEnvio(ctx, patientId, envioId);
  } catch (e) {
    if (!(e instanceof EnvioError)) naoEncontrado(e);
    codigo = codigoDoErro(e.erros);
  }
  revalidatePath(daFicha(patientId));
  revalidatePath(volta);
  redirect(consultaId ? `${volta}?questionario=${codigo}#questionario-pre-consulta` : `${volta}?${codigo === 'cancelado' ? 'ok' : 'erro'}=${codigo}`);
}

/**
 * "Reenviar" (de cancelado ou vencido): envio novo; da ficha, volta à lista com a mensagem do envio. Do bloco da consulta,
 * volta à consulta só se o envio novo ficou ligado a ela; se saiu sem consulta (ela passou ou foi cancelada depois de a
 * página abrir), volta à lista da ficha, onde o envio novo aparece.
 */
export async function reenviarAction(patientId: string, envioId: string, consultaId: string | null): Promise<void> {
  const volta = consultaId ? daConsulta(consultaId) : `${daFicha(patientId)}/${envioId}`;
  const { ctx, tenant } = await requireNutri(volta);
  if (!podeUsar(tenant, 'questionarios_pre_consulta')) redirect(volta); // a página mostra o convite do plano
  let erro: string | null = null;
  let ligadoAConsulta = false;
  try {
    const novo = await reenviar(ctx, patientId, envioId);
    ligadoAConsulta = consultaId !== null && novo.appointmentId === consultaId;
  } catch (e) {
    if (!(e instanceof EnvioError)) naoEncontrado(e);
    erro = codigoDoErro(e.erros);
  }
  revalidatePath(daFicha(patientId));
  if (consultaId && (erro || ligadoAConsulta)) {
    revalidatePath(volta);
    redirect(`${volta}?questionario=${erro ?? 'enviado'}#questionario-pre-consulta`);
  }
  redirect(erro ? `${volta}?erro=${erro}` : `${daFicha(patientId)}?ok=enviado`);
}
