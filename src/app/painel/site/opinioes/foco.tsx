'use client';

import { useEffect } from 'react';

/**
 * Plano 28 (§7.3): depois de "Publicar no site", "Não publicar", "Salvar resposta" ou "Apagar resposta", o foco vai para a
 * próxima opinião da lista (`#opiniao-{id}`, `tabIndex={-1}`) ou, se a lista esvaziou, para o título. Só com JS; sem ele, a
 * página recarrega no topo e a mensagem fica logo abaixo do título. `marcador` muda a cada ação.
 */
export function FocoDaLista({ alvo, marcador }: { alvo: string; marcador: string }) {
  useEffect(() => {
    if (!marcador) return;
    const el = (alvo && document.getElementById(`opiniao-${alvo}`)) || document.getElementById('opinioes-titulo');
    el?.focus();
  }, [alvo, marcador]);
  return null;
}
