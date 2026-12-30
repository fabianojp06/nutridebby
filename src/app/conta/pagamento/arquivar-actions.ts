'use server';

import { redirect } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { PAGAMENTO_PATH } from '@/modules/assinatura/acesso';
import { idValido, PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { arquivarPaciente } from '@/modules/pacientes/lgpd';

/**
 * E3-03 (§12.8): "Arquivar" na lista do Essencial da tela de pagamento. A sessão `nutri` conferida antes de tudo (com o DPA
 * pendente, como a página); o paciente vem do `.bind` da página e é conferido de novo pelo `arquivarPaciente` (RLS e
 * `carregarPacienteParaEscrita`). Paciente que não existe ou já saiu da lista: a página de novo, com a lista atual.
 */
export async function arquivarPacienteAction(patientId: string): Promise<void> {
  const { ctx } = await requireNutri(PAGAMENTO_PATH, { permitirDpaPendente: true });
  if (idValido(patientId)) {
    try {
      await arquivarPaciente(ctx, patientId);
    } catch (e) {
      if (!(e instanceof PacienteNaoEncontradoError || e instanceof PacienteBloqueadoError)) throw e;
    }
  }
  redirect(PAGAMENTO_PATH);
}
