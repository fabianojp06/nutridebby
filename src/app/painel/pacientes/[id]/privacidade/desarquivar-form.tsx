'use client';

import { useActionState } from 'react';
import type { DesarquivarState } from './actions';

/** Desarquivar com o aviso do limite do plano (E1-04): o estado da action mostra `MENSAGEM_LIMITE_PACIENTES` na aba. */
export function DesarquivarForm({ acao }: { acao: (prev: DesarquivarState, formData: FormData) => Promise<DesarquivarState> }) {
  const [state, action, pendente] = useActionState<DesarquivarState, FormData>(acao, {});
  return (
    <form action={action} className="space-y-2">
      <button disabled={pendente} className="inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha">
        Desarquivar paciente
      </button>
      {state.aviso && (
        <p role="alert" className="text-erro">
          {state.aviso}
        </p>
      )}
    </form>
  );
}
