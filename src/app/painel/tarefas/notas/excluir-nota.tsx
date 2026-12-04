'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { DialogoConfirmar } from '@/components/dialogo';
import { Botao } from '@/components/ui/botao';
import { MSG_NOTAS } from '@/modules/tarefas/constantes';
import { excluirNotaAction } from './actions';

const M = MSG_NOTAS;

/**
 * "Excluir nota" (US-602): a confirmação "Excluir esta nota? Não dá para desfazer." no `DialogoConfirmar` compartilhado
 * (`perigo`: o foco começa em "Cancelar"; `ocupado` enquanto a action corre). Deu certo → a lista com "Nota excluída.";
 * recusado → o texto junto do botão, com o foco. Fora do `<form>` da nota (contrato do diálogo). Molde de `ExcluirTarefa`.
 */
export function ExcluirNota({ id, idDoTitulo }: { id: string; idDoTitulo: string }) {
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState('');
  const [pendente, iniciar] = useTransition();
  const aviso = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (erro) aviso.current?.focus();
  }, [erro]);
  return (
    <div className="flex flex-col items-start gap-1">
      <Botao type="button" variante="secundario" aria-describedby={erro ? 'erro-excluir-nota' : undefined} onClick={() => setAberto(true)}>
        {M.excluir}
      </Botao>
      {erro && (
        <p ref={aviso} id="erro-excluir-nota" role="alert" tabIndex={-1} className="text-sm text-erro">
          {erro}
        </p>
      )}
      <DialogoConfirmar
        aberto={aberto}
        titulo={M.excluir}
        texto={M.confirmarExcluir}
        confirmar={M.excluir}
        perigo
        ocupado={pendente}
        aoFechar={() => setAberto(false)}
        aoConfirmar={() =>
          iniciar(async () => {
            const r = await excluirNotaAction(id);
            setAberto(false);
            setErro(r.erros?.geral ?? '');
          })
        }
        focoAoFechar={() => document.getElementById(idDoTitulo)}
      />
    </div>
  );
}
