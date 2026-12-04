'use client';

import { useEffect, useState } from 'react';

/**
 * Plano 28 (§7.1): a mensagem de retorno das ações (`?ok=`) numa região `role="status"` sempre montada logo abaixo do h1
 * (molde `configuracoes/ia-nutri-secao.tsx`). Depois de mostrada, o `?ok=` sai da URL (`history.replaceState`, que o
 * roteador do Next acompanha sem pedir a página de novo), para não voltar ao recarregar; o texto fica na tela. O
 * `marcador` (`envio=` ou `n=`) muda a cada ação: a mesma mensagem duas vezes também é anunciada (a região esvazia por um
 * instante, como em `financeiro/mensagens.tsx`).
 */
export function RetornoDoSite({ texto, marcador }: { texto: string; marcador: string }) {
  const [mostrado, setMostrado] = useState(texto);
  const [visto, setVisto] = useState(marcador);
  const [vazia, setVazia] = useState(false);
  if (texto && marcador !== visto) {
    setVisto(marcador);
    setMostrado(texto);
    setVazia(true);
  }
  useEffect(() => {
    if (!vazia) return;
    const t = setTimeout(() => setVazia(false), 100);
    return () => clearTimeout(t);
  }, [vazia]);
  useEffect(() => {
    if (!texto) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('ok');
    url.searchParams.delete('envio');
    url.searchParams.delete('n');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [texto, marcador]);
  const t = vazia ? '' : mostrado;
  return (
    <p role="status" className={t ? 'rounded-2xl border border-ok bg-ok-fundo p-3 text-ok' : undefined}>
      {t}
    </p>
  );
}
