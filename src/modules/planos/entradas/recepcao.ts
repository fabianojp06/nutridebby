import type { EntradaDoPlano } from '../catalogo';

/** Pontos de entrada conferidos por `pontos-de-entrada.test.ts` (E1-03, trilha 3E: recepção). */
export const ENTRADAS: readonly EntradaDoPlano[] = [
  { arquivo: 'src/lib/session.ts', recurso: 'recepcao' },
  { arquivo: 'src/lib/api-auth.ts', recurso: 'recepcao' },
  { arquivo: 'src/app/conta/acesso-desativado/page.tsx', recurso: 'recepcao' },
  { arquivo: 'src/modules/plataforma/equipe.ts', recurso: 'recepcao' },
  { arquivo: 'src/modules/plataforma/convites.ts', recurso: 'recepcao' },
  { arquivo: 'src/app/painel/configuracoes/equipe/page.tsx', recurso: 'recepcao' },
  { arquivo: 'src/app/painel/configuracoes/equipe/actions.ts', recurso: 'recepcao' },
];
