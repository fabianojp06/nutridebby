'use client';

import { useActionState } from 'react';
import { Botao } from '@/components/ui/botao';
import { pedirModelosAction, type PedirModelosState } from './actions';

/**
 * US-123 "Gerar", um por área (24/12/2026): o botão do cartão da área. A área vai escondida (lista fechada no servidor,
 * `pedirModelos` valida) o texto visível é curto (`rotulo`: "Gerar modelos") e o nome acessível (`nome`, que o contém: WCAG 2.5.3) diz de que área é ("Gerar modelos de Diabetes"). `desligado`: outro pacote
 * está em preparo (um por consultório, RN-103); o motivo fica escrito logo abaixo, não só no botão apagado.
 */
export function GerarAreaForm({ area, rotulo, nome, principal, desligado }: { area: string; rotulo: string; nome: string; principal: boolean; desligado: string | null }) {
  const [state, action, pendente] = useActionState<PedirModelosState, FormData>(pedirModelosAction, {});
  const idErro = `modelos-ia-erro-${area}`;
  const idMotivo = `modelos-ia-motivo-${area}`;
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="area" value={area} />
      <Botao
        variante={principal ? 'primario' : 'secundario'}
        aria-label={nome}
        disabled={pendente || desligado !== null}
        aria-describedby={state.erro ? idErro : desligado ? idMotivo : undefined}
      >
        {rotulo}
      </Botao>
      {desligado && !state.erro && <p id={idMotivo} className="text-sm text-suave">{desligado}</p>}
      {state.erro && <p id={idErro} role="alert" className="text-erro">{state.erro}</p>}
    </form>
  );
}
