import type { ReactNode } from 'react';
import type { ItemDoMural } from '@/modules/portal/mural-regras';

const CAMINHOS: Record<Exclude<ItemDoMural['tipo'], 'opiniao'>, ReactNode> = {
  refeicao: <path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10" />,
  registro: <path d="M4 8h3l2-3h6l2 3h3v11H4zM12 11.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />,
  comentario: <path d="M4 5h16v11H9l-5 4z" />,
  exame: <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" />,
  consulta: <path d="M5 6h14v14H5zM5 10h14M9 3v4M15 3v4" />,
  plano: <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11" />,
  conteudo: <path d="M7 4h10v16l-5-4-5 4z" />,
  documentos: <path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5" />,
};

/**
 * Proposta B: a miniatura à esquerda do cartão do mural. Ícone em SVG (decorativo: o tipo já está no texto do cartão),
 * sobre o fundo `p-clara`; a consulta, que pede uma ação, usa o fundo de aviso.
 */
export function IconeDoMural({ tipo }: { tipo: Exclude<ItemDoMural['tipo'], 'opiniao'> }) {
  const aviso = tipo === 'consulta';
  return (
    <span aria-hidden="true" className={`flex size-14 shrink-0 items-center justify-center rounded-2xl ${aviso ? 'bg-aviso-fundo text-aviso' : 'bg-p-clara text-link'}`}>
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {CAMINHOS[tipo]}
      </svg>
    </span>
  );
}
