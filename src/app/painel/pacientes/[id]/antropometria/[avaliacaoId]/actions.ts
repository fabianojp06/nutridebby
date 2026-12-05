'use server';

import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { excluirArquivoDaAvaliacao } from '@/modules/pacientes/avaliacao-arquivos';
import { PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';

export type ExcluirArquivoState = {
  /** O texto do `role="status"` fixo da seção "Fotos e anexos". */
  ok?: string;
  /** O bloqueio do paciente (a mensagem de `carregarPacienteParaEscrita`), em `role="alert"`. */
  erro?: string;
};

/**
 * US-338 "Excluir" (RN-350): exclui a foto ou o anexo `arquivoId` da avaliação e do paciente da URL. Sucesso → "Foto
 * excluída." / "Anexo excluído." (o `tipo` do formulário só escolhe o texto); arquivo que já saiu ou de outra avaliação →
 * nenhuma mensagem; paciente bloqueado → o erro, sem engolir; paciente de outro consultório → 404.
 */
export async function excluirArquivoAction(patientId: string, avaliacaoId: string, _prev: ExcluirArquivoState, formData: FormData): Promise<ExcluirArquivoState> {
  const { ctx } = await requireNutri(`/painel/pacientes/${patientId}/antropometria/${avaliacaoId}`);
  const arquivoId = formData.get('arquivoId');
  const foto = formData.get('tipo') === 'foto';
  let excluido = false;
  try {
    excluido = await excluirArquivoDaAvaliacao(ctx, patientId, avaliacaoId, typeof arquivoId === 'string' ? arquivoId : '');
  } catch (e) {
    if (e instanceof PacienteBloqueadoError) return { erro: e.message };
    if (e instanceof PacienteNaoEncontradoError) notFound();
    throw e;
  }
  revalidatePath(`/painel/pacientes/${patientId}`, 'layout');
  return { ok: excluido ? (foto ? MSG_ANTROPO.fotoExcluida : MSG_ANTROPO.anexoExcluido) : '' };
}
