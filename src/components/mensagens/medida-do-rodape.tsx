'use client';
import { useEffect } from 'react';

/** Folga entre o fim do item focado e o topo do rodapé (o anel de foco não encosta na borda do rodapé). */
export const FOLGA_DO_RODAPE = 8;

/**
 * Onda final do PR 3 (revisor-interface I2; WCAG 2.4.11): grava em `--rodape`, no contêiner, a altura real do rodapé
 * `sticky` da conversa (mais a folga) e a atualiza a cada mudança de tamanho (o erro, a faixa da dúvida, a prévia do anexo,
 * o horário). Os itens da conversa usam `scroll-mb-(--rodape)`: o item que recebe o foco termina acima do rodapé. Sem JS,
 * vale a reserva da classe do contêiner (`[--rodape:24rem]`). Devolve a função que desliga e limpa.
 */
export function observarRodape(rodape: HTMLElement, conteiner: HTMLElement, Observador: typeof ResizeObserver = ResizeObserver): () => void {
  const gravar = () => conteiner.style.setProperty('--rodape', `${Math.ceil(rodape.getBoundingClientRect().height) + FOLGA_DO_RODAPE}px`);
  gravar();
  const o = new Observador(gravar);
  o.observe(rodape);
  return () => {
    o.disconnect();
    conteiner.style.removeProperty('--rodape');
  };
}

/** Fica dentro do rodapé (`#rodape-da-conversa`) e mede-o; o contêiner é o `<main>` da conversa. Não desenha nada. */
export function MedidaDoRodape() {
  useEffect(() => {
    const rodape = document.getElementById('rodape-da-conversa');
    const conteiner = rodape?.closest('main');
    if (!rodape || !conteiner || typeof ResizeObserver === 'undefined') return;
    return observarRodape(rodape, conteiner);
  }, []);
  return null;
}
