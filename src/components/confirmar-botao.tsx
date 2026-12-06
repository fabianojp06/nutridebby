'use client';

import type { ReactNode } from 'react';

/**
 * Botão de envio que pede confirmação antes (ações que derrubam acesso ou apagam registro). `className`: o visual (padrão:
 * link). `disabled`: a ação já está em curso (opcional; sem ele, como sempre foi).
 */
export function ConfirmarBotao({ mensagem, children, rotulo, className = 'text-link underline', disabled }: { mensagem: string; children: ReactNode; rotulo?: string; className?: string; disabled?: boolean }) {
  return (
    <button className={className} aria-label={rotulo} disabled={disabled} onClick={(e) => { if (!window.confirm(mensagem)) e.preventDefault(); }}>
      {children}
    </button>
  );
}
