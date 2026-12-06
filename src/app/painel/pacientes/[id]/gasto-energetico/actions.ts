'use server';

import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { GastoError, salvarCalculo } from '@/modules/pacientes/gasto-energetico';

export type CalculoState = { erros?: Record<string, string>; ok?: { tmb: number | null; get: number; objetivo?: number | null } };

/** Campos repetidos do formulário (`getAll`): sem JavaScript também chegam, na ordem da tela. */
const lista = (formData: FormData, nome: string) => formData.getAll(nome);

/**
 * US-014, US-343 a US-345. O formulário só manda o que a nutricionista digitou e os ids ocultos das avaliações; o servidor
 * confere tudo (MLG calculada lá, MET e faixas da lista dele, fase pela avaliação mais recente, AF-D49). A leitura do
 * `FormData` não confia em tipo: o que não é texto vira ausente. Atividades: três listas paralelas (id, minutos, dias).
 */
export async function salvarCalculoAction(patientId: string, _prev: CalculoState, formData: FormData): Promise<CalculoState> {
  const { ctx, tenant } = await requireNutri(`/painel/pacientes/${patientId}/gasto-energetico`);
  const t = (nome: string) => {
    const v = formData.get(nome);
    return typeof v === 'string' ? v : null;
  };
  const ids = lista(formData, 'atividadeId');
  const minutos = lista(formData, 'atividadeMinutos');
  const dias = lista(formData, 'atividadeDias');
  const atividades = ids.map((id, i) => ({ id, minutosDia: minutos[i] ?? null, diasSemana: dias[i] ?? null }));
  try {
    const r = await salvarCalculo(ctx, tenant, patientId, {
      formula: t('formula'),
      pesoKg: t('pesoKg'),
      alturaCm: t('alturaCm'),
      fator: t('fator'),
      nivel: t('nivel'),
      anthropometryId: t('anthropometryId'),
      mlgAnthropometryId: t('mlgAnthropometryId'),
      atividades,
      injuria: t('injuriaLigada') === 'on' ? { motivo: t('injuriaMotivo'), fator: t('injuriaFator') } : null,
      objetivo: { pesoDesejadoKg: t('pesoDesejadoKg'), prazoDias: t('prazoDias') },
    });
    revalidatePath(`/painel/pacientes/${patientId}/gasto-energetico`);
    return { ok: { tmb: r.tmb, get: r.get, objetivo: r.objetivo } };
  } catch (e) {
    if (e instanceof GastoError) return { erros: e.erros };
    if (e instanceof PacienteBloqueadoError) return { erros: { geral: e.message } };
    if (e instanceof PacienteNaoEncontradoError) notFound();
    throw e;
  }
}
