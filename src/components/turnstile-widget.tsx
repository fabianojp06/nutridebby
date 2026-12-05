'use client';

import Script from 'next/script';
import { useEffect, useRef, useState } from 'react';

type Turnstile = { render(el: HTMLElement, opcoes: Record<string, unknown>): string; remove(id: string): void };
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

/**
 * Largura do widget: o `normal` tem 300 px fixos e estoura o cartão a 320 px (revisor-interface, T6b do Plano 28);
 * abaixo disso, o `compact` (150 × 140 px). Valores do `size` do `turnstile.render`: `normal`, `flexible`, `compact`
 * (developers.cloudflare.com/turnstile, "Widget configurations").
 */
export function tamanhoDoTurnstile(larguraDisponivel: number): 'compact' | 'normal' {
  return larguraDisponivel < 300 ? 'compact' : 'normal';
}

/** Widget do Cloudflare Turnstile (INT-06). O token só vale depois de validado no servidor. */
export function TurnstileWidget(props: { siteKey: string; onToken: (token: string | null) => void; onIndisponivel: () => void }) {
  const alvo = useRef<HTMLDivElement>(null);
  const callbacks = useRef(props);
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    callbacks.current = props; // callbacks sempre atuais sem recriar o widget
  });

  useEffect(() => {
    if (!pronto || !alvo.current || !window.turnstile) return;
    const id = window.turnstile.render(alvo.current, {
      sitekey: props.siteKey,
      language: 'pt-br',
      size: tamanhoDoTurnstile(alvo.current.clientWidth),
      callback: (t: string) => callbacks.current.onToken(t),
      'expired-callback': () => callbacks.current.onToken(null),
      'error-callback': () => {
        callbacks.current.onToken(null);
        callbacks.current.onIndisponivel();
      },
    });
    return () => window.turnstile?.remove(id);
  }, [pronto, props.siteKey]);

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setPronto(true)}
        onError={() => callbacks.current.onIndisponivel()}
      />
      <div ref={alvo} />
    </>
  );
}
