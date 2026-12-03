'use client';

import { useEffect } from 'react';

type Doc = { getElementById(id: string): { closest(sel: string): { open: boolean } | null; focus(): void } | null };

/**
 * Plano 27 (§7): com o endereço terminando em `#{id}` (o "Adicionar" do Início leva a `plano-alimentar#nova-meta`), abre o
 * `details` que contém o elemento e põe o foco nele (o `summary`). Sem a âncora, ou com outra, não faz nada. Separado do
 * componente para o teste (ambiente `node`, sem DOM).
 */
export function abrirPeloHash(id: string, hash: string, doc: Doc): boolean {
  let alvo: string;
  try {
    alvo = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return false; // âncora malformada (ex.: "#%")
  }
  if (alvo !== id) return false;
  const el = doc.getElementById(id);
  if (!el) return false;
  const details = el.closest('details');
  if (details) details.open = true;
  el.focus();
  return true;
}

/** O `details` do `#{id}` aberto ao chegar pela âncora e a cada troca de âncora na mesma página (`FocoNaAncora` só foca). */
export function AbrirPeloHash({ id }: { id: string }) {
  useEffect(() => {
    const abrir = () => abrirPeloHash(id, window.location.hash, document);
    abrir();
    window.addEventListener('hashchange', abrir);
    return () => window.removeEventListener('hashchange', abrir);
  }, [id]);
  return null;
}
