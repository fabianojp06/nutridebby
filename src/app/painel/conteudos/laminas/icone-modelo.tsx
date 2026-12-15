import type { Icone } from '@/modules/conteudo/lamina-modelos';

/** O ícone decorativo do modelo (o mesmo desenho do PDF), na cor do texto em volta; escondido do leitor de tela. */
export function IconeDoModelo({ icone, className = 'size-10' }: { icone: Icone; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      {icone.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
