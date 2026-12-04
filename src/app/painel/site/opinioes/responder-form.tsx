'use client';

import { useActionState } from 'react';
import { Aviso } from '@/components/ui/aviso';
import { Botao } from '@/components/ui/botao';
import { COMENTARIO_OPINIAO_MAX, MSG_OPINIOES } from '@/modules/site/constantes';
import { responderAction, type RespostaState } from './actions';

/**
 * Plano 28 (RN-581, US-567): "Responder" / "Editar resposta". O erro e o que foi digitado voltam no estado da ação (nunca na
 * URL, regra 3). Funciona sem JS (`<details>` e formulário nativos).
 */
export function ResponderForm({ id, versao, proxima, filtro, mais, resposta }: { id: string; versao: number; proxima: string; filtro: string; mais: string; resposta: string | null }) {
  const [estado, acao, enviando] = useActionState<RespostaState, FormData>(responderAction, {});
  const meu = estado.id === id ? estado : null;
  return (
    <details open={Boolean(meu?.erro)} className="rounded-2xl border border-borda p-3">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold">{resposta ? MSG_OPINIOES.editarResposta : MSG_OPINIOES.responder}</summary>
      <form action={acao} className="mt-2 space-y-2">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="versao" value={versao} />
        <input type="hidden" name="proxima" value={proxima} />
        <input type="hidden" name="situacao" value={filtro} />
        <input type="hidden" name="mais" value={mais} />
        <label htmlFor={`resposta-${id}`} className="block font-medium">
          {MSG_OPINIOES.rotuloDaResposta}
        </label>
        <textarea
          id={`resposta-${id}`}
          name="texto"
          rows={3}
          required
          maxLength={COMENTARIO_OPINIAO_MAX}
          defaultValue={meu?.texto ?? resposta ?? ''}
          aria-describedby={`resposta-ajuda-${id}`}
          {...(meu?.erro ? { 'aria-invalid': true as const } : {})}
          className="w-full rounded-xl border border-campo bg-cartao p-2"
        />
        <p id={`resposta-ajuda-${id}`} className="text-sm text-suave">
          {MSG_OPINIOES.ajudaDaResposta}
        </p>
        {meu?.erro && <Aviso tipo="erro">{meu.erro}</Aviso>}
        <Botao type="submit" disabled={enviando}>
          {MSG_OPINIOES.salvarResposta}
        </Botao>
      </form>
    </details>
  );
}
