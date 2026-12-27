'use client';

import { useEffect } from 'react';
import { comecar, ehNavegacaoInterna, LIMITE_NAVEGACAO_MS, terminar } from './logica';

/**
 * Indicador de navegação, montado UMA vez no layout raiz (26/12/2026): ao tocar num link para outra tela, marca `<html>` com
 * `data-navegando` (o CSS desenha a barra no topo). O toque é visto na fase de captura, antes de o `Link` do Next tratá-lo. O fim
 * vem do Next gravar o novo endereço no histórico (a tela nova chegou), de voltar/avançar, de a página ser deixada ou do limite.
 * Só melhoria com JavaScript: sem JS nada disto existe e a navegação é a de sempre.
 */
export function IndicadorDeNavegacao() {
  useEffect(() => {
    const raiz = document.documentElement;
    let limite: number | undefined;
    const fim = () => {
      window.clearTimeout(limite);
      terminar(raiz);
    };
    const aoTocar = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!(a instanceof HTMLAnchorElement)) return;
      if (!ehNavegacaoInterna(e, a, window.location)) return;
      window.clearTimeout(limite);
      comecar(raiz);
      limite = window.setTimeout(fim, LIMITE_NAVEGACAO_MS);
    };
    const { pushState, replaceState } = window.history;
    window.history.pushState = function (...args: Parameters<History['pushState']>) {
      const r = pushState.apply(this, args);
      fim();
      return r;
    };
    window.history.replaceState = function (...args: Parameters<History['replaceState']>) {
      const r = replaceState.apply(this, args);
      fim();
      return r;
    };
    document.addEventListener('click', aoTocar, true);
    window.addEventListener('popstate', fim);
    window.addEventListener('pagehide', fim);
    return () => {
      document.removeEventListener('click', aoTocar, true);
      window.removeEventListener('popstate', fim);
      window.removeEventListener('pagehide', fim);
      window.history.pushState = pushState;
      window.history.replaceState = replaceState;
      fim();
    };
  }, []);
  return null;
}
