'use client';

import { useActionState, useState } from 'react';
import { Campo } from '@/components/campo';
import { Botao } from '@/components/ui/botao';
import { semResetAutomatico } from '@/lib/form-sem-reset';
import { CATEGORIAS_META, COMO_FAZER_MAX, LEMBRETES_SUGERIDOS, MSG_METAS, ROTULO_CATEGORIA, ROTULO_LEMBRETE, TITULO_META } from '@/modules/metas/constantes';
import type { ModeloMetaState } from './actions';

const M = MSG_METAS.modelos;
type Valores = { titulo: string; comoFazer: string; categoria: string; lembreteSugerido: string };

const CLASSE_CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';
const descritoPor = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;

/**
 * US-527: o editor do modelo de meta. Controlado: o React 19 limpa o campo não controlado depois da action, e o erro do
 * servidor apagaria o que foi digitado. Cada erro fica junto do campo (`role="alert"`, ligado por `aria-describedby`).
 */
export function ModeloMetaForm({ acao, inicial }: { acao: (s: ModeloMetaState, fd: FormData) => Promise<ModeloMetaState>; inicial: Valores }) {
  const [state, action, pendente] = useActionState(acao, {});
  const [v, setV] = useState<Valores>(inicial);
  const e = state.erros ?? {};
  const muda = (campo: keyof Valores) => (ev: { target: { value: string } }) => setV((x) => ({ ...x, [campo]: ev.target.value }));
  return (
    <form ref={semResetAutomatico} action={action} className="max-w-2xl space-y-4" noValidate>
      {e.geral && <p role="alert" className="text-erro">{e.geral}</p>}
      <Campo id="meta-titulo" name="titulo" rotulo={M.meta} required maxLength={TITULO_META.max} value={v.titulo} onChange={muda('titulo')} erro={e.titulo} />
      <div className="space-y-1">
        <label htmlFor="meta-como-fazer" className="block font-medium">{M.comoFazer}</label>
        <textarea
          id="meta-como-fazer"
          name="comoFazer"
          rows={3}
          maxLength={COMO_FAZER_MAX}
          value={v.comoFazer}
          onChange={muda('comoFazer')}
          aria-invalid={e.comoFazer ? true : undefined}
          aria-describedby={descritoPor(e.comoFazer && 'meta-como-fazer-erro')}
          className={CLASSE_CAMPO}
        />
        {e.comoFazer && <p id="meta-como-fazer-erro" role="alert" className="text-sm text-erro">{e.comoFazer}</p>}
      </div>
      <div className="space-y-1">
        <label htmlFor="meta-categoria" className="block font-medium">{M.categoria}</label>
        <select
          id="meta-categoria"
          name="categoria"
          required
          value={v.categoria}
          onChange={muda('categoria')}
          aria-invalid={e.categoria ? true : undefined}
          aria-describedby={descritoPor(e.categoria && 'meta-categoria-erro')}
          className={CLASSE_CAMPO}
        >
          <option value="">{M.escolhaCategoria}</option>
          {CATEGORIAS_META.map((c) => <option key={c} value={c}>{ROTULO_CATEGORIA[c]}</option>)}
        </select>
        {e.categoria && <p id="meta-categoria-erro" role="alert" className="text-sm text-erro">{e.categoria}</p>}
      </div>
      <div className="space-y-1">
        <label htmlFor="meta-lembrete" className="block font-medium">{M.sugerirLembrete}</label>
        <select
          id="meta-lembrete"
          name="lembreteSugerido"
          value={v.lembreteSugerido}
          onChange={muda('lembreteSugerido')}
          aria-invalid={e.lembreteSugerido ? true : undefined}
          aria-describedby={descritoPor(e.lembreteSugerido && 'meta-lembrete-erro')}
          className={CLASSE_CAMPO}
        >
          <option value="">{M.nenhum}</option>
          {LEMBRETES_SUGERIDOS.map((l) => <option key={l} value={l}>{ROTULO_LEMBRETE[l]}</option>)}
        </select>
        {e.lembreteSugerido && <p id="meta-lembrete-erro" role="alert" className="text-sm text-erro">{e.lembreteSugerido}</p>}
      </div>
      <Botao type="submit" disabled={pendente}>{M.salvar}</Botao>
    </form>
  );
}
