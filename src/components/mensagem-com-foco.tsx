'use client';

import { useEffect, useRef } from 'react';

const ESTILO = {
  ok: 'rounded-2xl border border-ok bg-ok-fundo p-3 text-ok',
  erro: 'rounded-2xl border border-erro bg-erro-fundo p-3 text-erro',
} as const;

/**
 * Plano 29 (RNF-605, TN-D51, spec §7 "Mensagem depois do redirect"): a região `role="status"` do `?ok=`/`?erro=`, sempre
 * montada no mesmo lugar (acima da lista ou do formulário), com `tabIndex={-1}`. Com mensagem, ela recebe o foco ao montar —
 * quem usa leitor de tela ouve "Tarefa concluída." e não só o título da página — e de novo a cada `marcador` novo (o
 * `?envio=` que a action põe junto do `?ok=`: a mesma ação repetida leva à mesma URL a menos dele, e o componente não
 * remonta). Sem mensagem, o foco segue o padrão da página. Molde de `GerandoModelos` e da `fitoterapia-form`; o
 * `FocoNaAncora` continua sendo o caminho de quem chega por âncora. O texto vem só de listas fechadas (nada da URL vai para
 * a tela como veio). `id` (Plano 29, T4): quando a mensagem descreve um botão (`aria-describedby`), como o limite de notas
 * fixadas junto do cartão.
 */
export function MensagemComFoco({ texto, tipo = 'ok', marcador = '', id }: { texto: string; tipo?: keyof typeof ESTILO; marcador?: string; id?: string }) {
  const regiao = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (texto) regiao.current?.focus();
  }, [texto, marcador]);
  return (
    <p ref={regiao} id={id} role="status" tabIndex={-1} className={texto ? ESTILO[tipo] : undefined}>
      {texto}
    </p>
  );
}
