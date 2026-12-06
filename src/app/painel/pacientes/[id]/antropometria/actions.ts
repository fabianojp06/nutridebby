'use server';

import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import {
  AntropometriaError,
  AvaliacaoNaoEncontradaError,
  editarAntropometria,
  entradaDoFormulario,
  excluirAntropometria,
  registrarAntropometria,
} from '@/modules/pacientes/antropometria';
import { MSG_CADASTRO_INCOMPLETO, PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';

export type AntropometriaState = {
  erros?: Record<string, string>;
  valores?: Record<string, string>;
  aviso?: string | null;
  /** RN-335, RN-356: a soma das massas e a população da fórmula (não bloqueiam). */
  avisos?: string[];
  ok?: boolean;
  /** Muda a cada resposta: o formulário se remonta com os valores de volta (erro) ou vazio (sucesso). */
  envio?: number;
};

const textos = (f: FormData) => Object.fromEntries([...f.entries()].filter((e): e is [string, string] => typeof e[1] === 'string'));
const lista = (patientId: string) => `/painel/pacientes/${patientId}/antropometria`;

export async function registrarAntropometriaAction(patientId: string, _prev: AntropometriaState, formData: FormData): Promise<AntropometriaState> {
  const { ctx, tenant } = await requireNutri(lista(patientId));
  const valores = textos(formData);
  try {
    const r = await registrarAntropometria(ctx, tenant, patientId, entradaDoFormulario(valores));
    revalidatePath(`/painel/pacientes/${patientId}`, 'layout');
    return { ok: true, aviso: r.aviso, avisos: r.avisos, envio: Date.now() };
  } catch (e) {
    if (e instanceof AntropometriaError) return { erros: e.erros, valores, envio: Date.now() };
    if (e instanceof PacienteBloqueadoError) return { erros: { geral: e.message }, valores, envio: Date.now() };
    if (e instanceof PacienteNaoEncontradoError) notFound();
    throw e;
  }
}

/**
 * US-337, RN-342: grava a versão e a alteração; o sucesso redireciona ao detalhe com `?ok=alterada` (e `recalculado` com a
 * versão das fórmulas, quando o %G foi recalculado com outra), onde um `role="status"` sempre montado dá a mensagem.
 */
export async function editarAntropometriaAction(patientId: string, avaliacaoId: string, _prev: AntropometriaState, formData: FormData): Promise<AntropometriaState> {
  const { ctx, tenant } = await requireNutri(`${lista(patientId)}/${avaliacaoId}/editar`);
  const valores = textos(formData);
  let recalculado: number | null;
  let incompleto = false;
  try {
    const r = await editarAntropometria(ctx, tenant, patientId, avaliacaoId, { ...entradaDoFormulario(valores), justificativa: valores.justificativa, updatedAt: valores.updatedAt });
    recalculado = r.recalculadoComVersao;
    incompleto = r.avisos.includes(MSG_CADASTRO_INCOMPLETO);
  } catch (e) {
    if (e instanceof AntropometriaError) return { erros: e.erros, valores, envio: Date.now() };
    if (e instanceof PacienteBloqueadoError) return { erros: { geral: e.message }, valores, envio: Date.now() };
    if (e instanceof PacienteNaoEncontradoError || e instanceof AvaliacaoNaoEncontradaError) notFound();
    throw e;
  }
  revalidatePath(`/painel/pacientes/${patientId}`, 'layout');
  // fora do try: o redirect lança
  redirect(`${lista(patientId)}/${avaliacaoId}?ok=alterada${recalculado !== null ? `&recalculado=${recalculado}` : ''}${incompleto ? '&cadastro=incompleto' : ''}`);
}

/**
 * RN-350: exclui e volta à lista com `?ok=excluida`; sem nada excluído (outro paciente, id inválido), sem a mensagem. O
 * bloqueio do paciente (inclusive no meio da exclusão, entre os arquivos — cada um sai na sua transação) não é engolido
 * (revisão da T6, T6-01): volta à página de origem com `?erro=bloqueado`, que mostra `MSG_BLOQUEADO` no `role="alert"`
 * sempre montado. `origem`: de onde veio o pedido ("detalhe" ou a lista).
 */
export async function excluirAntropometriaAction(patientId: string, id: string, origem?: unknown): Promise<void> {
  const { ctx } = await requireNutri(lista(patientId));
  let excluida = false;
  try {
    excluida = await excluirAntropometria(ctx, patientId, id);
  } catch (e) {
    if (e instanceof PacienteNaoEncontradoError) notFound();
    if (!(e instanceof PacienteBloqueadoError)) throw e;
    revalidatePath(`/painel/pacientes/${patientId}`, 'layout');
    redirect(`${origem === 'detalhe' ? `${lista(patientId)}/${id}` : lista(patientId)}?erro=bloqueado`);
  }
  revalidatePath(`/painel/pacientes/${patientId}`, 'layout');
  redirect(excluida ? `${lista(patientId)}?ok=excluida` : lista(patientId));
}
