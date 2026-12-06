import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Plano 28 (revisão de interface da T5): o texto de uma região viva que anuncia também a mesma mensagem duas vezes
 * seguidas ("Movido para a posição 2 de 3.", "Endereço copiado."). A região esvazia e o texto volta 100 ms depois, como em
 * `retorno.tsx`: um texto igual ao anterior não muda o DOM e o leitor de tela não o repete. Só para componentes cliente.
 */
export function useAnuncio(): [string, (texto: string) => void] {
  const [texto, setTexto] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const anunciar = useCallback((novo: string) => {
    clearTimeout(timer.current);
    setTexto('');
    if (novo) timer.current = setTimeout(() => setTexto(novo), 100);
  }, []);
  return [texto, anunciar];
}
