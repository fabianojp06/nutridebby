'use server';

import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { MSG_RECORDATORIO as M } from '@/modules/recordatorio/constantes';
import { RecordatorioError, RecordatorioNaoEncontradoError, salvarRecordatorio } from '@/modules/recordatorio/recordatorios';

/**
 * Plano 27, Tarefa 9b (US-526, RN-540): "Salvar recordatório". O módulo valida tudo de novo (sessão nutri, paciente, dia,
 * itens, alimento visível ao consultório); o retorno leva só os erros por campo (textos da spec) ou o id — nunca o digitado.
 */
export type SalvarResultado = { ok: true; id: string } | { ok: false; erros: Record<string, string> };

export async function salvarRecordatorioAction(patientId: string, id: string | null, entrada: unknown): Promise<SalvarResultado> {
  const base = `/painel/pacientes/${patientId}/anamnese/recordatorios`;
  const { ctx, tenant } = await requireNutri(id ? `${base}/${id}` : `${base}/novo`);
  try {
    const r = await salvarRecordatorio(ctx, patientId, id, entrada, { fuso: tenant.fuso });
    revalidatePath(base);
    revalidatePath(`${base}/${r.id}`);
    revalidatePath(`/painel/pacientes/${patientId}`);
    return { ok: true, id: r.id };
  } catch (e) {
    if (e instanceof RecordatorioError) return { ok: false, erros: e.erros };
    if (e instanceof PacienteBloqueadoError) return { ok: false, erros: { geral: M.bloqueado } };
    if (e instanceof PacienteNaoEncontradoError || e instanceof RecordatorioNaoEncontradoError) notFound();
    throw e;
  }
}
