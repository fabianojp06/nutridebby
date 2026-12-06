'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Botao } from '@/components/ui/botao';
import { MSG_TAREFAS } from '@/modules/tarefas/constantes';
import { concluirTarefaAction, reabrirTarefaAction, type TarefaState } from './actions';

const A = MSG_TAREFAS.acoes;

/**
 * "Concluir"/"Reabrir" (RN-602), na lista e na tela da tarefa: um formulário POST com a Server Action. O nome acessível é
 * "{ação}: {título}" (começa pelo texto visível; o botão se repete na lista). Deu certo → a action volta ao `volta` com o
 * `?ok=` (a mensagem e o foco na região da tela); recusado ("Tarefa não encontrada.", erro de gravação) → o texto junto do
 * botão, ligado a ele por aria-describedby, com o foco.
 */
export function AcaoDaTarefa({ id, titulo, concluida, volta }: { id: string; titulo: string; concluida: boolean; volta: string }) {
  const [state, action, pendente] = useActionState<TarefaState, FormData>(concluida ? reabrirTarefaAction : concluirTarefaAction, {});
  const erro = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.erros?.geral) erro.current?.focus();
  }, [state]);
  const rotulo = concluida ? A.reabrir : A.concluir;
  const idDoErro = `erro-acao-${id}`;
  return (
    <form action={action} className="flex flex-col items-start gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="volta" value={volta} />
      <Botao
        type="submit"
        variante="secundario"
        aria-label={A.rotulo(rotulo, titulo)}
        aria-describedby={state.erros?.geral ? idDoErro : undefined}
        disabled={pendente}
      >
        {rotulo}
      </Botao>
      {state.erros?.geral && (
        <p ref={erro} id={idDoErro} role="alert" tabIndex={-1} className="text-sm text-erro">
          {state.erros.geral}
        </p>
      )}
    </form>
  );
}
