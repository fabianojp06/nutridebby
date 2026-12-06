import type { ReactNode } from 'react';
import type { EstadoDoDia } from '@/modules/metas/constantes';

const TRACO: Record<EstadoDoDia | 'marcado', ReactNode> = {
  cumpriu: <path d="M3 8.5l3.5 3.5L13 4.5" />,
  marcado: <path d="M3 8.5l3.5 3.5L13 4.5" />,
  nao_cumpriu: <path d="M4 4l8 8M12 4l-8 8" />,
  sem_registro: <circle cx="8" cy="8" r="5" />,
  antes_do_inicio: <path d="M3 8h10" />,
};

/**
 * Plano 27 (RN-548): o ícone do estado do dia da meta (✓, ✗, ○, —) e o ✓ do botão marcado ("Cumpri"/"Não cumpri"), só
 * enfeite: o texto vai junto e o ícone fica escondido do leitor de tela. Em SVG, não em caractere: "✓", "✗" e "○" são
 * símbolos que o axe deixa em "incomplete" no color-contrast (E2E do painel e do portal), como a seta do Início do
 * prontuário (`src/app/painel/pacientes/[id]/inicio/secao.tsx`); o SVG não entra no contraste de texto e pinta com a cor
 * do texto ao lado (`currentColor`). `data-icone` só identifica o desenho (testes).
 */
export function IconeDoDia({ estado, className = 'mr-1' }: { estado: EstadoDoDia | 'marcado'; className?: string }) {
  return (
    <svg aria-hidden="true" data-icone={estado} viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`inline-block shrink-0 align-[-0.125em] ${className}`}>
      {TRACO[estado]}
    </svg>
  );
}
