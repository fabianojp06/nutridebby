'use client';

import { useActionState } from 'react';
import { MSG_AUTORIZACAO } from '@/modules/ia/constantes';
import { MSG_ENVIO_DE_LINK } from '@/modules/pacientes/envio-de-link';
import type { PedidoIaState } from './actions';

const BOTAO = 'inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha';

/**
 * US-105: o botão, ou — com um pedido aberto — "Já há um pedido por e-mail válido até…"; o retorno ("Pedido enviado. O link
 * vale por 7 dias.") numa região role="status" que existe desde o início (RNF-10) e continua montada depois do revalidatePath.
 */
export function PedidoIaForm({ acao, aberto, email }: { acao: (prev: PedidoIaState, fd: FormData) => Promise<PedidoIaState>; aberto: string | null; email: string }) {
  const [state, action, pendente] = useActionState<PedidoIaState, FormData>(acao, {});
  return (
    <form action={action} className="space-y-2">
      {aberto ? (
        <p>{aberto}</p>
      ) : (
        // Plano 26 (RE-D60): o e-mail aparece antes de o pedido sair
        <button
          disabled={pendente}
          className={BOTAO}
          onClick={(e) => {
            if (!window.confirm(MSG_ENVIO_DE_LINK.link(email))) e.preventDefault();
          }}
        >
          {MSG_AUTORIZACAO.enviarPedido}
        </button>
      )}
      <p role="status">{state.ok ?? ''}</p>
      {state.erro && (
        <p role="alert" className="text-erro">
          {state.erro}
        </p>
      )}
    </form>
  );
}
