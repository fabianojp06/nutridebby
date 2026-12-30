import type { EntradaDoPlano } from '../catalogo';

/** Pontos de entrada conferidos por `pontos-de-entrada.test.ts`: onde o 31º paciente ativo do Essencial vira mensagem (E1-04). */
export const ENTRADAS: readonly EntradaDoPlano[] = [
  { arquivo: 'src/modules/pacientes/pacientes.ts', recurso: 'limite' },
  { arquivo: 'src/modules/pacientes/lgpd.ts', recurso: 'limite' },
  { arquivo: 'src/modules/agenda/agendamento-publico.ts', recurso: 'limite' },
  { arquivo: 'src/app/painel/pacientes/actions.ts', recurso: 'limite' },
  { arquivo: 'src/app/painel/pacientes/[id]/privacidade/actions.ts', recurso: 'limite' },
];
