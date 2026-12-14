'use server';

import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { excluirArquivoDaAvaliacao } from '@/modules/pacientes/avaliacao-arquivos';
import { PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { pedirRelatorioDeComposicao } from '@/modules/pacientes/relatorio-composicao-pedido';
import { MSG_RELATORIO } from '@/modules/pacientes/relatorio-composicao-regras';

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

export type GerarRelatorioState = {
  /** O texto do `role="status"` do bloco (pedido recebido / já gerando). */
  ok?: string;
  /** A recusa (orientação grande demais, sem dados, paciente bloqueado), em `role="alert"`. */
  erro?: string;
  /** De que campo é o erro (`aria-invalid` só nele). */
  campo?: 'orientacao';
  /** O que a nutricionista digitou: o React 19 limpa o formulário depois da action (SUS-108), a tela devolve estes valores. */
  valores?: { orientacao: string; incluirGordura: boolean };
};

/**
 * "Gerar relatório em PDF" (Entrega 2): só a nutricionista. O paciente e a avaliação vêm da URL (outro consultório → 404);
 * o `pedirRelatorioDeComposicao` confere o bloqueio, a orientação (1500 caracteres, texto seguro), a opção do consultório
 * para o % de gordura e grava o `ler` da avaliação antes de enfileirar. O PDF nasce no worker; a tela acompanha o estado.
 */
export async function gerarRelatorioAction(patientId: string, avaliacaoId: string, _prev: GerarRelatorioState, formData: FormData): Promise<GerarRelatorioState> {
  const { ctx } = await requireNutri(`/painel/pacientes/${patientId}/antropometria/${avaliacaoId}`);
  const orientacao = formData.get('orientacao');
  const valores = { orientacao: typeof orientacao === 'string' ? orientacao : '', incluirGordura: formData.get('incluirGordura') === 'on' };
  let r;
  try {
    r = await pedirRelatorioDeComposicao(ctx, patientId, avaliacaoId, { incluirGordura: valores.incluirGordura, orientacao });
  } catch (e) {
    if (e instanceof PacienteBloqueadoError) return { erro: MSG_RELATORIO.bloqueado, valores };
    if (e instanceof PacienteNaoEncontradoError) notFound();
    throw e;
  }
  if (!r.ok) {
    if (r.motivo === 'nao_encontrado') notFound();
    return { erro: r.erro, valores, ...(r.motivo === 'orientacao' ? { campo: 'orientacao' as const } : {}) };
  }
  revalidatePath(`/painel/pacientes/${patientId}/antropometria/${avaliacaoId}`);
  return { ok: r.jaGerando ? MSG_RELATORIO.jaGerando : MSG_RELATORIO.pedido, valores };
}
