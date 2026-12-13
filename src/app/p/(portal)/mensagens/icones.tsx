import type { ReactNode } from 'react';

/** Ícones SVG inline do layout B da conversa (sem emoji, sem biblioteca): decorativos, o texto vizinho nomeia a ação. */
function Icone({ tamanho = 18, tracado = 2, children }: { tamanho?: number; tracado?: number; children: ReactNode }) {
  return (
    <svg aria-hidden="true" focusable="false" width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={tracado} strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      {children}
    </svg>
  );
}
export const IconeVisto = () => (
  <Icone tamanho={16} tracado={2.4}>
    <path d="M3 12l5 5 5-7M12 17l9-11" />
  </Icone>
);
export const IconeEnviada = () => (
  <Icone tamanho={16} tracado={2.4}>
    <path d="M5 12l5 5 9-11" />
  </Icone>
);
export const IconeMais = () => (
  <Icone tamanho={22} tracado={2.2}>
    <path d="M12 5v14M5 12h14" />
  </Icone>
);
export const IconeCamera = () => (
  <Icone tamanho={22} tracado={1.8}>
    <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
    <circle cx="12" cy="13" r="3" />
  </Icone>
);
export const IconeEnviar = () => (
  <Icone tamanho={20}>
    <path d="M4 12l16-8-6 16-3-7z" />
  </Icone>
);
export const IconeRecado = () => (
  <Icone>
    <path d="M4 10v4h3l7 4V6l-7 4zM18 9a4 4 0 0 1 0 6" />
  </Icone>
);
export const IconeImagem = () => (
  <Icone tamanho={22} tracado={1.8}>
    <path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4" />
    <circle cx="9" cy="9" r="1.2" />
  </Icone>
);
export const IconeRelogio = () => (
  <Icone>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Icone>
);
