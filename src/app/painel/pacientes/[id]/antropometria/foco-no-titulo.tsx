'use client';

import { useEffect } from 'react';

/**
 * Plano 21 (spec §7): depois de editar ou excluir a avaliação (a action redireciona com `?ok=…`), o foco vai ao h2 da página
 * de destino (`tabIndex={-1}`), e a mensagem fica no `role="status"` sempre montado. Sem `chave`, não faz nada.
 */
export function FocoNoTitulo({ alvo, chave }: { alvo: string; chave: string | null }) {
  useEffect(() => {
    if (chave) document.getElementById(alvo)?.focus();
  }, [alvo, chave]);
  return null;
}
