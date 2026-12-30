import type { EntradaDoPlano } from '../catalogo';

/** Pontos de entrada conferidos por `pontos-de-entrada.test.ts` (Task 3D: site profissional). */
export const ENTRADAS: readonly EntradaDoPlano[] = [
  { arquivo: 'src/modules/site/site.ts', recurso: 'site_profissional' },
  { arquivo: 'src/modules/site/publico.ts', recurso: 'site_profissional' },
  { arquivo: 'src/modules/site/opinioes.ts', recurso: 'site_profissional' },
  { arquivo: 'src/app/painel/site/page.tsx', recurso: 'site_profissional' },
  { arquivo: 'src/app/painel/site/actions.ts', recurso: 'site_profissional' },
  { arquivo: 'src/app/painel/site/previa/page.tsx', recurso: 'site_profissional' },
  { arquivo: 'src/app/painel/site/opinioes/page.tsx', recurso: 'site_profissional' },
  { arquivo: 'src/app/painel/site/opinioes/actions.ts', recurso: 'site_profissional' },
  { arquivo: 'src/app/api/painel/site/foto/route.ts', recurso: 'site_profissional' },
];
