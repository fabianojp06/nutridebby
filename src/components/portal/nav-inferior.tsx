import Link from 'next/link';
import type { ReactNode } from 'react';
import type { SecaoPortal } from '@/app/p/navegacao';
import { MSG_G } from './textos';

const SVG = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const ICONES: Record<string, ReactNode> = {
  '/p/inicio': <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />,
  '/p/jornada': (
    <>
      <circle cx="6" cy="18" r="2" />
      <circle cx="18" cy="6" r="2" />
      <path d="M8 18h5a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h5" />
    </>
  ),
  '/p/plano': <path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10M17 3c-2 2-3 5-3 8h3v10" />,
  '/p/exames': <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3" />,
  '/p/perfil': (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
};

/**
 * Proposta B (Hoje e as outras quatro seções, PR 3: RN-225): as mesmas cinco seções (RN-190; quatro sem "Exames", RN-192) numa barra fixa embaixo, com ícone,
 * rótulo escrito e alvo de 44 px ou mais. A atual leva `aria-current="page"`, a pílula e o rótulo em negrito: o estado não
 * depende só de cor. Servidor, sem JavaScript. `data-guia="secao-eu"` continua em "Eu" (o foco ao fechar o tour). Nenhuma URL muda (C-195).
 */
export function NavInferior({ secoes, atual }: { secoes: readonly SecaoPortal[]; atual: string }) {
  return (
    <nav aria-label={MSG_G.navSecoes} data-nav-inferior="" className="sticky bottom-0 mt-auto border-t border-borda bg-cartao px-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
      <ul className={`grid gap-1 ${secoes.length === 5 ? 'grid-cols-5' : 'grid-cols-4'}`}>
        {secoes.map((s) => {
          const ativa = s.href === atual;
          return (
            <li key={s.href} className="min-w-0">
              <Link
                href={s.href}
                aria-current={ativa ? 'page' : undefined}
                data-guia={s.href === '/p/perfil' ? 'secao-eu' : undefined}
                className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 text-center text-xs hyphens-auto wrap-break-word ${ativa ? 'font-bold text-link' : 'text-suave'}`}
              >
                <span className={`flex h-7 w-14 items-center justify-center rounded-full ${ativa ? 'bg-p-clara' : ''}`}>
                  <svg {...SVG}>{ICONES[s.href]}</svg>
                </span>
                {s.rotulo}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
