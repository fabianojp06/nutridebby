'use server';

import { notFound, redirect } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { usarNoPaciente } from '@/modules/biblioteca/usar';
import { PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { listarPlanosDoPaciente } from '@/modules/plano-alimentar/carregar';
import { MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { PlanoError } from '@/modules/plano-alimentar/erros';
import type { AcaoPlanoState } from '../actions';

/** "Usar neste paciente" (com `useActionState`, `BotaoAcao`): cria o rascunho e abre o editor. */
export async function usarNoPacienteAction(patientId: string, bibliotecaId: string): Promise<AcaoPlanoState> {
  const { ctx, tenant } = await requireNutri(`/painel/pacientes/${patientId}/plano-alimentar`);
  let id: string;
  try {
    ({ id } = await usarNoPaciente(ctx, { id: bibliotecaId }, patientId, tenant.fuso));
  } catch (e) {
    // rascunho que já existe ou plano retirado entre a prévia e o clique: a tela fica e mostra o motivo
    if (e instanceof PlanoError) {
      const erro = Object.values(e.erros)[0];
      // corrida com outra aba: o botão continua na tela, então o caminho até o rascunho vai junto
      const rascunho = (await listarPlanosDoPaciente(ctx, patientId)).find((p) => p.status === 'rascunho');
      return rascunho ? { erro, continuar: { href: `/painel/pacientes/${patientId}/plano-alimentar/${rascunho.id}`, rotulo: MSG_PLANO.continuarRascunho(rascunho.versao) } } : { erro };
    }
    if (e instanceof PacienteBloqueadoError) return { erro: e.message };
    if (e instanceof PacienteNaoEncontradoError) notFound();
    throw e;
  }
  redirect(`/painel/pacientes/${patientId}/plano-alimentar/${id}`);
}
