'use client';

import { useActionState } from 'react';
import { Campo } from '@/components/campo';
import type { ConsultaState } from '../../actions';

/**
 * US-033: cancelar pela nutricionista, com motivo opcional (só ela vê) e confirmação antes. Plano 26 (RN-509, RE-D44): a recepção
 * cancela "pelo consultório", sem o campo de motivo.
 */
export function CancelarForm({ acao, semMotivo = false }: { acao: (prev: ConsultaState, fd: FormData) => Promise<ConsultaState>; semMotivo?: boolean }) {
  const [state, action, pendente] = useActionState<ConsultaState, FormData>(acao, {});
  const e = state.erros ?? {};
  return (
    <form action={action} className="max-w-xl space-y-3" onSubmit={(ev) => { if (!window.confirm('Cancelar esta consulta? O paciente recebe um aviso por e-mail.')) ev.preventDefault(); }}>
      {!semMotivo && <Campo id="motivo" rotulo="Motivo do cancelamento (opcional)" maxLength={300} defaultValue={state.valores?.motivo} erro={e.motivo} dica="Só você vê." />}
      {e.geral && <p role="alert" className="text-erro">{e.geral}</p>}
      <button disabled={pendente} className="rounded border border-erro px-4 py-2 text-erro">Cancelar consulta</button>
    </form>
  );
}
