import type { EntradaDoPlano } from '../catalogo';

/** Pontos de entrada conferidos por `pontos-de-entrada.test.ts` (trilha 3A da E1-03): um item por arquivo de produção que confere o recurso. */
export const ENTRADAS: readonly EntradaDoPlano[] = [
  { arquivo: 'src/modules/ia/tarefas.ts', recurso: 'ia_leitura_laudos' },
  { arquivo: 'src/modules/ia/bioimpedancia/pedido.ts', recurso: 'ia_leitura_laudos' },
  { arquivo: 'src/app/painel/pacientes/[id]/plano-alimentar/rascunho-ia/actions.ts', recurso: 'ia_rascunho_plano' },
  { arquivo: 'src/app/painel/pacientes/[id]/plano-alimentar/rascunho-ia/page.tsx', recurso: 'ia_rascunho_plano' },
  { arquivo: 'src/app/painel/pacientes/[id]/resumo-ia/actions.ts', recurso: 'ia_resumo_historico' },
  { arquivo: 'src/app/painel/pacientes/[id]/resumo-ia/page.tsx', recurso: 'ia_resumo_historico' },
  { arquivo: 'src/app/painel/pacientes/[id]/exames/actions.ts', recurso: 'ia_leitura_laudos' },
  { arquivo: 'src/app/painel/pacientes/[id]/exames/page.tsx', recurso: 'ia_leitura_laudos' },
  { arquivo: 'src/app/painel/exames-recebidos/[id]/actions.ts', recurso: 'ia_leitura_laudos' },
  { arquivo: 'src/app/painel/exames-recebidos/[id]/page.tsx', recurso: 'ia_leitura_laudos' },
  { arquivo: 'src/app/api/painel/pacientes/[id]/avaliacoes/importacoes/route.ts', recurso: 'ia_leitura_laudos' },
  { arquivo: 'src/app/painel/pacientes/[id]/antropometria/actions.ts', recurso: 'ia_leitura_laudos' },
  { arquivo: 'src/app/painel/pacientes/[id]/antropometria/page.tsx', recurso: 'ia_leitura_laudos' },
  { arquivo: 'src/app/painel/pacientes/[id]/ia-assistente.ts', recurso: 'ia_resumo_historico' },
];
