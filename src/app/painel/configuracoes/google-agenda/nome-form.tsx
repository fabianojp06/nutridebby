'use client';

import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Botao } from '@/components/ui/botao';
import { MSG_GOOGLE } from '@/modules/google-agenda/constantes';
import { salvarNomeAction, type NomeState } from './actions';

/**
 * Plano 29 (RN-615, TN-D47, TN-D52, RNF-607): a caixa "Mostrar o primeiro nome do paciente no Google Agenda", o aviso de três
 * parágrafos e a confirmação. Sem JavaScript, as duas caixas ficam visíveis e o servidor confere a confirmação. Com JavaScript,
 * a confirmação aparece ao marcar a caixa (só na transição desligado → ligado). O aviso fica visível sempre que o nome está
 * ligado e ao marcar, e descreve a caixa (`aria-describedby`). O erro aparece junto da caixa, com o foco nela.
 */
export function NomeForm({ ligado }: { ligado: boolean }) {
  const [state, action, pendente] = useActionState<NomeState, FormData>(salvarNomeAction, {});
  // falso no servidor e na hidratação, verdadeiro no navegador: sem JavaScript, a tela fica com as duas caixas visíveis
  const comJs = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [marcada, setMarcada] = useState(state.valores?.nome ?? ligado);
  const confirmar = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (state.erro) confirmar.current?.focus();
  }, [state]);
  const transicao = marcada && !ligado;
  const mostraConfirmacao = !comJs || transicao;
  const mostraAviso = !comJs || ligado || marcada;
  return (
    <form key={state.envio} action={action} noValidate className="space-y-3">
      <div className="flex min-h-11 items-center gap-3">
        <input
          id="google-nome"
          type="checkbox"
          name="nome"
          className="h-5 w-5"
          defaultChecked={state.valores?.nome ?? ligado}
          onChange={(e) => setMarcada(e.target.checked)}
          aria-describedby={mostraAviso ? 'google-nome-aviso' : undefined}
        />
        <label htmlFor="google-nome" className="font-medium">
          {MSG_GOOGLE.nome}
        </label>
      </div>
      {mostraAviso && (
        <div id="google-nome-aviso" className="space-y-2 rounded-2xl border border-aviso bg-aviso-fundo p-3 text-aviso">
          {MSG_GOOGLE.avisoNome.map((p) => (
            <p key={p} className="break-words">
              {p}
            </p>
          ))}
        </div>
      )}
      {mostraConfirmacao && (
        <div className="space-y-1">
          <div className="flex min-h-11 items-center gap-3">
            <input
              ref={confirmar}
              id="google-confirmar"
              type="checkbox"
              name="confirmar"
              value="sim"
              className="h-5 w-5"
              defaultChecked={state.valores?.confirmar ?? false}
              aria-invalid={state.erro ? true : undefined}
              aria-describedby={state.erro ? 'google-confirmar-erro' : undefined}
            />
            <label htmlFor="google-confirmar">{MSG_GOOGLE.confirmarNome}</label>
          </div>
          {state.erro && (
            <p id="google-confirmar-erro" role="alert" className="text-sm text-erro">
              {state.erro}
            </p>
          )}
        </div>
      )}
      <Botao type="submit" disabled={pendente}>
        {MSG_GOOGLE.secoes.salvar}
      </Botao>
    </form>
  );
}
