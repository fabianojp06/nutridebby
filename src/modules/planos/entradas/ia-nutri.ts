import type { EntradaDoPlano } from '../catalogo';

/** Pontos de entrada conferidos por `pontos-de-entrada.test.ts` (preenchido pela trilha da E1-03/E1-04). */
export const ENTRADAS: readonly EntradaDoPlano[] = [
  { arquivo: 'src/modules/ia/nutri-paciente/estado.ts', recurso: 'ia_nutri_paciente' },
  { arquivo: 'src/modules/ia/nutri-paciente/participacao.ts', recurso: 'ia_nutri_paciente' },
  { arquivo: 'src/app/painel/configuracoes/actions.ts', recurso: 'ia_nutri_paciente' },
  { arquivo: 'src/app/painel/pacientes/[id]/ia-nutri/actions.ts', recurso: 'ia_nutri_paciente' },
  { arquivo: 'src/app/painel/pacientes/[id]/ia-nutri/page.tsx', recurso: 'ia_nutri_paciente' },
];
