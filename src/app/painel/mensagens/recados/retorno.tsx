'use client';
import { useEffect, useRef } from 'react';

/**
 * A região viva de Recados, sempre montada (só o texto muda): "Recado enviado para {n} pacientes." no retorno `?ok=` — e o
 * foco vai para ela (o redirect da action deixaria o foco no `body`). O marcador `r` de cada envio refoca. Vazia, sem margem
 * (rodada da T10, M4).
 */
export function RetornoDeRecados({ texto, marcador }: { texto: string; marcador: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (texto) ref.current?.focus({ preventScroll: true });
  }, [texto, marcador]);
  return (
    <p ref={ref} role="status" tabIndex={-1} className="empty:m-0 focus-visible:outline-offset-2">
      {texto}
    </p>
  );
}
