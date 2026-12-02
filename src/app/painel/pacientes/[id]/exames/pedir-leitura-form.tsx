'use client';

import { useActionState } from 'react';
import { Botao } from '@/components/ui/botao';
import type { PedidoState } from './actions';

export function PedirLeituraForm({
  acao,
  examId,
  titulo,
}: {
  /** SUS-128: a action já ligada, na página (servidor) — `.bind` no render deste componente cliente pendurava o POST sem JS. */
  acao: (anterior: PedidoState, dados: FormData) => Promise<PedidoState>;
  examId: string;
  titulo: string;
}) {
  const [state, action, pendente] = useActionState<PedidoState, FormData>(acao, {});
  const idErro = `ia-erro-${examId}`;
  return (
    <form action={action} className="space-y-1">
      <Botao variante="secundario" disabled={pendente} aria-describedby={state.erro ? idErro : undefined}>
        Ler valores com IA<span className="sr-only">{` do exame ${titulo}`}</span>
      </Botao>
      {state.erro && <p id={idErro} role="alert" className="text-sm text-erro">{state.erro}</p>}
    </form>
  );
}
