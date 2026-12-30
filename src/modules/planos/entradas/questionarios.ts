import type { EntradaDoPlano } from '../catalogo';

/** Pontos de entrada conferidos por `pontos-de-entrada.test.ts` (trilha 3C: questionários antes da consulta). */
export const ENTRADAS: readonly EntradaDoPlano[] = [
  { arquivo: 'src/modules/questionarios/envios.ts', recurso: 'questionarios_pre_consulta' },
  { arquivo: 'src/modules/questionarios/modelos.ts', recurso: 'questionarios_pre_consulta' },
  { arquivo: 'src/modules/questionarios/automatico-job.ts', recurso: 'questionarios_pre_consulta' },
  { arquivo: 'src/app/painel/pacientes/[id]/anamnese/questionarios/actions.ts', recurso: 'questionarios_pre_consulta' },
  { arquivo: 'src/app/painel/pacientes/[id]/anamnese/questionarios/page.tsx', recurso: 'questionarios_pre_consulta' },
  { arquivo: 'src/app/painel/questionarios/actions.ts', recurso: 'questionarios_pre_consulta' },
  { arquivo: 'src/app/painel/questionarios/page.tsx', recurso: 'questionarios_pre_consulta' },
  { arquivo: 'src/app/painel/questionarios/novo/page.tsx', recurso: 'questionarios_pre_consulta' },
  { arquivo: 'src/app/painel/questionarios/[modeloId]/page.tsx', recurso: 'questionarios_pre_consulta' },
  { arquivo: 'src/app/painel/agenda/consultas/[id]/questionario-da-consulta.tsx', recurso: 'questionarios_pre_consulta' },
];
