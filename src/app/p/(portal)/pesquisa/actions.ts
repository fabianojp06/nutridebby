'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requirePaciente } from '@/lib/paciente-session';
import { textoDoForm } from '@/lib/texto-da-requisicao';
import { MOTIVO_MAX, MSG_NPS, TELA_DA_PESQUISA } from '@/modules/nps/constantes';
import { dispensarPesquisa, responderPesquisa } from '@/modules/nps/paciente';
import type { CampoDaResposta } from '@/modules/nps/regras';

/**
 * PD-135 (RN-NPS-06, RN-NPS-08): as ações da pesquisa de satisfação no app. O paciente vem da sessão (`requirePaciente`,
 * sempre com conta), nunca do formulário; o id da pesquisa vem do formulário e a RLS e o UPDATE condicional conferem que é
 * dele e está aberta. A recusa volta como estado, sem o texto digitado na mensagem (regra 3); o que foi digitado fica no
 * formulário (campos controlados). No sucesso, a tela com o retorno da lista fechada (`?ok=`).
 */
export type PesquisaState = { erros?: Partial<Record<CampoDaResposta | 'geral', string>> };

/** O motivo do formulário, sem o NUL; o corte é bem acima do limite (o módulo recusa, nunca corta em silêncio). */
const motivoDoForm = (fd: FormData) => textoDoForm(fd, 'motivo', MOTIVO_MAX * 4);

export async function responderPesquisaAction(_prev: PesquisaState, fd: FormData): Promise<PesquisaState> {
  const { ctx } = await requirePaciente(TELA_DA_PESQUISA);
  const r = await responderPesquisa(ctx, fd.get('envioId'), { nota: textoDoForm(fd, 'nota', 4), motivo: motivoDoForm(fd) });
  if (!r.ok) return r.motivo === 'pedido' ? { erros: r.erros } : { erros: { geral: MSG_NPS.paciente.fechada } };
  revalidatePath('/p/inicio');
  redirect(`${TELA_DA_PESQUISA}?ok=respondida`);
}

export async function dispensarPesquisaAction(_prev: PesquisaState, fd: FormData): Promise<PesquisaState> {
  const { ctx } = await requirePaciente(TELA_DA_PESQUISA);
  const r = await dispensarPesquisa(ctx, fd.get('envioId'));
  if (!r.ok) return { erros: { geral: MSG_NPS.paciente.fechada } };
  revalidatePath('/p/inicio');
  redirect(`${TELA_DA_PESQUISA}?ok=dispensada`);
}
