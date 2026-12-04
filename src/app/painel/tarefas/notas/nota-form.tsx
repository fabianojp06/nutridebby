'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Campo } from '@/components/campo';
import { focarPrimeiroErro } from '@/components/focar-primeiro-erro';
import { Botao } from '@/components/ui/botao';
import { MSG_NOTAS, NOTA_TEXTO_MAX, NOTA_TITULO_MAX } from '@/modules/tarefas/constantes';
import { criarNotaAction, salvarNotaAction, type NotaState } from './actions';
import { AvisoDasNotas } from './aviso';

const M = MSG_NOTAS;
const CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';

type Valores = { titulo: string; texto: string };

/**
 * US-602 (§7, D8 do Plano 18): o formulário da nota, em página — o aviso no topo (TN-D57), "Título" e "Texto" com os
 * limites na ajuda (o `maxLength` corta a digitação; a ajuda evita o corte sem aviso) e "Salvar nota". Sem "Fixar" (TN-D58:
 * fixar só no cartão da lista, para não descartar uma edição). `noValidate`: as mensagens são as do módulo, junto do campo
 * (`role="alert"`, aria-describedby), com o foco no primeiro erro. Campos não controlados: depois de um erro o formulário
 * remonta (`key`) com o que foi digitado — no React 19 os campos voltam ao padrão depois da action (SUS-108).
 */
export function NotaForm({ id, inicial }: { id?: string; inicial: Valores }) {
  const [state, action, pendente] = useActionState<NotaState, FormData>(id ? salvarNotaAction : criarNotaAction, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.erros) focarPrimeiroErro(form.current);
  }, [state]);
  const v: Valores = { ...inicial, ...state.valores };
  const e = state.erros ?? {};
  return (
    <form ref={form} key={state.envio} action={action} noValidate className="max-w-3xl space-y-4 rounded-3xl border border-borda bg-cartao p-5">
      <AvisoDasNotas />
      {id && <input type="hidden" name="id" value={id} />}
      {e.geral && (
        <p role="alert" tabIndex={-1} className="text-sm text-erro">
          {e.geral}
        </p>
      )}
      <Campo id="titulo" rotulo={M.campos.titulo} dica={M.campos.ajudaTitulo} erro={e.titulo} maxLength={NOTA_TITULO_MAX} autoComplete="off" defaultValue={v.titulo} />
      <div className="space-y-1">
        <label htmlFor="texto" className="block font-medium">
          {M.campos.texto}
        </label>
        <textarea
          id="texto"
          name="texto"
          rows={12}
          maxLength={NOTA_TEXTO_MAX}
          aria-invalid={e.texto ? true : undefined}
          aria-describedby={['texto-dica', e.texto ? 'texto-erro' : null].filter(Boolean).join(' ')}
          className={`${CAMPO} whitespace-pre-wrap break-words`}
          defaultValue={v.texto}
        />
        <p id="texto-dica" className="text-sm text-suave">
          {M.campos.ajudaTexto}
        </p>
        {e.texto && (
          <p id="texto-erro" role="alert" className="text-sm text-erro">
            {e.texto}
          </p>
        )}
      </div>
      <Botao type="submit" disabled={pendente}>
        {M.salvar}
      </Botao>
    </form>
  );
}
