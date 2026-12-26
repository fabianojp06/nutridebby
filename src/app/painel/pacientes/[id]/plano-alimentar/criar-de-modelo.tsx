'use client';

import { useActionState } from 'react';
import type { ModeloState } from '@/app/painel/planos/modelos/actions';
import { Carregando } from '@/components/ui/carregando';
import { MSG_CRIANDO } from '@/modules/plano-alimentar/constantes';

export function CriarDeModelo({ acao, modelos }: { acao: (s: ModeloState, fd: FormData) => Promise<ModeloState>; modelos: { id: string; titulo: string }[] }) {
  const [state, action, pendente] = useActionState(acao, {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <div className="space-y-1">
        <label htmlFor="modelo" className="block text-sm">Modelo</label>
        <select id="modelo" name="modelo" className="rounded-xl border border-campo bg-cartao p-2 text-texto">
          {modelos.map((m) => <option key={m.id} value={m.id}>{m.titulo}</option>)}
        </select>
      </div>
      <button disabled={pendente} data-carga-propria aria-busy={pendente || undefined} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha disabled:opacity-60">{pendente ? <><Carregando />{MSG_CRIANDO.daModelo}</> : 'Criar a partir de modelo'}</button>
      <span aria-live="polite" className="sr-only">{pendente ? MSG_CRIANDO.daModelo : ''}</span>
      {state.erro && <p role="alert" className="w-full text-sm text-erro">{state.erro}</p>}
    </form>
  );
}
