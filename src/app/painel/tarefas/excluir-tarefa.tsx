'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { DialogoConfirmar } from '@/components/dialogo';
import { Botao } from '@/components/ui/botao';
import { MSG_TAREFAS } from '@/modules/tarefas/constantes';
import { excluirTarefaAction } from './actions';

const M = MSG_TAREFAS;

/**
 * "Excluir tarefa" (RN-603, US-600): a confirmação "Excluir esta tarefa? Não dá para desfazer." no `DialogoConfirmar`
 * compartilhado (`perigo`: o foco começa em "Cancelar"; `ocupado` enquanto a action corre). Deu certo → a lista com "Tarefa
 * excluída."; recusado → o texto junto do botão, com o foco. Fora do `<form>` da tarefa (contrato do diálogo).
 */
export function ExcluirTarefa({ id, idDoTitulo }: { id: string; idDoTitulo: string }) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState('');
  const [pendente, iniciar] = useTransition();
  const aviso = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (erro) aviso.current?.focus();
  }, [erro]);
  return (
    <div className="flex flex-col items-start gap-1">
      <Botao type="button" variante="secundario" aria-describedby={erro ? 'erro-excluir-tarefa' : undefined} onClick={() => setAberto(true)}>
        {M.acoes.excluir}
      </Botao>
      {erro && (
        <p ref={aviso} id="erro-excluir-tarefa" role="alert" tabIndex={-1} className="text-sm text-erro">
          {erro}
        </p>
      )}
      <DialogoConfirmar
        aberto={aberto}
        titulo={M.acoes.excluir}
        texto={M.confirmarExcluir}
        confirmar={M.acoes.excluir}
        perigo
        ocupado={pendente}
        aoFechar={() => setAberto(false)}
        aoConfirmar={() =>
          iniciar(async () => {
            const r = await excluirTarefaAction(id);
            setAberto(false);
            setErro(r.erros?.geral ?? '');
          })
        }
        focoAoFechar={() => document.getElementById(idDoTitulo)}
      />
    </div>
  );
}
