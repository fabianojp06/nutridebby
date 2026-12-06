import type { ReactNode } from 'react';
import { idDaSecao, type SecaoId } from './valores-do-formulario';

/**
 * Plano 21 (spec §7): uma seção do formulário da avaliação num `<details>`, no padrão de `Secao` (`inicio/secao.tsx`): o
 * `<summary>` é `block` (sem flex), com a seta em SVG (`group-open:rotate-90`), o `h3` dentro e `min-h-11`; nada interativo
 * dentro dele (os atalhos "Ir para …" ficam no conteúdo). `aberta` vale só na montagem: depois, quem abre é a pessoa (ou o
 * atalho, o "Usar valor estimado" e o erro, pela propriedade `open` do elemento).
 */
export function SecaoDoFormulario({ id, titulo, aberta, children }: { id: SecaoId; titulo: string; aberta: boolean; children: ReactNode }) {
  return (
    <details id={idDaSecao(id)} open={aberta} className="group border-t border-linha first-of-type:border-t-0">
      <summary className="block min-h-11 cursor-pointer py-2">
        <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-2 inline-block align-[-0.125em] transition-transform group-open:rotate-90">
          <path d="M6 3l5 5-5 5" />
        </svg>
        <h3 className="inline font-semibold">{titulo}</h3>
      </summary>
      <div className="space-y-4 pb-4 sm:pl-6">{children}</div>
    </details>
  );
}
