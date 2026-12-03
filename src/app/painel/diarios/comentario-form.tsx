'use client';
import { useActionState } from 'react';
import { maxLengthPorCaracteres } from '@/lib/text';
import { COMENTARIO_MAX } from '@/modules/portal/diario-constantes';
import type { ComentarioState } from './actions';

export function ComentarioForm({
  acao,
  atual,
}: {
  /** SUS-128: a action já ligada, na página (servidor) — `.bind` no render deste componente cliente pendurava o POST sem JS. */
  acao: (anterior: ComentarioState, dados: FormData) => Promise<ComentarioState>;
  atual: string | null;
}) {
  const [s, enviar, enviando] = useActionState<ComentarioState, FormData>(acao, {});
  return (
    <form action={enviar} className="space-y-2">
      <label htmlFor="comentario" className="block font-medium">Comentar</label>
      <textarea id="comentario" name="comentario" rows={3} maxLength={maxLengthPorCaracteres(COMENTARIO_MAX)} defaultValue={s.valor ?? atual ?? ''} aria-invalid={s.erro ? true : undefined} aria-describedby={s.erro ? 'comentario-erro' : undefined} className="w-full rounded-xl border border-campo bg-cartao p-2 text-texto" />
      {s.erro && <p id="comentario-erro" role="alert" className="text-sm text-erro">{s.erro}</p>}
      {s.ok && <p role="status">{s.ok}</p>}
      <button disabled={enviando} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95">Salvar comentário</button>
    </form>
  );
}
