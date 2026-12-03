'use client';
import { useActionState } from 'react';
import { despublicarConteudoAction, type ConteudoState } from './actions';

/**
 * D17 / US-053: "Publicar" (com "Avisar pacientes") no rascunho; "Despublicar" no publicado.
 * A action chama `revalidatePath`: o refresh rende a página de novo já com `publicado = true`, e o estado do
 * `useActionState` continua (mesmo componente, mesma posição). Por isso o `role="status"` fica FORA dos dois ramos —
 * senão "Conteúdo publicado. Aviso enviado para N pacientes." (D5) nunca aparece. Só mostra o `ok` no ramo publicado:
 * depois de "Despublicar", o "Conteúdo publicado." antigo não volta no ramo do rascunho.
 */
export function PublicarForm({
  id,
  acao,
  publicado,
}: {
  id: string;
  /** SUS-128: a action já ligada, na página (servidor) — `.bind` no render deste componente cliente pendurava o POST sem JS. */
  acao: (anterior: ConteudoState, dados: FormData) => Promise<ConteudoState>;
  publicado: boolean;
}) {
  const [s, publicar, enviando] = useActionState<ConteudoState, FormData>(acao, {});
  const erro = s.erros?.geral ?? s.erros?.visibilidade;
  return (
    <div className="space-y-2">
      {!publicado && erro && <p role="alert" className="text-erro">{erro}</p>}
      <p role="status">{publicado ? s.ok : undefined}</p>
      {publicado ? (
        <form action={despublicarConteudoAction.bind(null, id)}>
          <button className="inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha">Despublicar</button>
        </form>
      ) : (
        <form action={publicar} className="space-y-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="avisar" />
            Avisar pacientes
          </label>
          <button disabled={enviando} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95 disabled:opacity-50">Publicar</button>
        </form>
      )}
    </div>
  );
}
