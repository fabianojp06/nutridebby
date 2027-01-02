'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/** Botão ou link dentro do `MenuSuspenso`: uma ação por linha. */
export const ITEM_DO_MENU = 'flex min-h-11 w-full items-center rounded-xl px-3 text-left text-texto hover:bg-linha disabled:opacity-50';

/**
 * O "⋯": as ações menos usadas, uma por linha. É um botão que mostra e esconde um painel (`aria-expanded`), não um
 * `role="menu"`: o painel pode ter campo (o nome do modelo) e o Tab segue a ordem da página. Fecha com Esc (o foco volta
 * ao botão), com um toque fora ou quando o foco sai dele. O conteúdo só é montado
 * aberto, salvo com `manter`: o menu com campo ou resposta de uma ação guarda o que foi digitado e a mensagem ao fechar.
 * `largo`: abaixo de 1024 px o painel se alinha ao bloco `relative` de fora (o alto do plano), para não sair da tela.
 */
export function MenuSuspenso({ rotulo, largo = false, manter = false, children }: { rotulo: string; largo?: boolean; manter?: boolean; children: (m: { fechar: () => void; gatilho: () => HTMLElement | null }) => ReactNode }) {
  const id = useId();
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: Event) => {
      if (e.target instanceof Node && !raiz.current?.contains(e.target)) setAberto(false);
    };
    document.addEventListener('pointerdown', fora);
    document.addEventListener('focusin', fora);
    return () => {
      document.removeEventListener('pointerdown', fora);
      document.removeEventListener('focusin', fora);
    };
  }, [aberto]);
  return (
    <div
      ref={raiz}
      className={largo ? 'lg:relative' : 'relative'}
      onKeyDown={(e) => {
        // o Esc de um diálogo aberto pelo menu é do diálogo
        if (e.key !== 'Escape' || !aberto || (e.target instanceof Element && e.target.closest('dialog'))) return;
        e.stopPropagation();
        setAberto(false);
        botao.current?.focus();
      }}
    >
      <button
        ref={botao}
        id={`${id}-botao`}
        type="button"
        aria-label={rotulo}
        aria-expanded={aberto}
        aria-controls={aberto || manter ? id : undefined}
        onClick={() => setAberto((a) => !a)}
        className="inline-flex size-11 items-center justify-center rounded-full text-texto hover:bg-linha"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" width="20" height="20" fill="currentColor"><circle cx="4" cy="10" r="1.75" /><circle cx="10" cy="10" r="1.75" /><circle cx="16" cy="10" r="1.75" /></svg>
      </button>
      {(aberto || manter) && (
        <div id={id} data-menu-suspenso hidden={!aberto} className={`absolute top-full z-20 mt-1 space-y-1 rounded-2xl border border-borda bg-cartao p-2 shadow-lg ${largo ? 'right-4 w-80 max-w-[calc(100%-2rem)] lg:right-0 lg:max-w-none' : 'right-0 w-64'}`}>
          {children({ fechar: () => setAberto(false), gatilho: () => document.getElementById(`${id}-botao`) })}
        </div>
      )}
    </div>
  );
}
