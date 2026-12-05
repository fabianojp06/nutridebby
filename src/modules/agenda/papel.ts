import type { TenantContext } from '@/db/tenant';

/**
 * Plano 26 (RN-509, RE-D58): a troca de `ctx.role === 'nutri'` por "nutricionista ou recepção" fica num lugar só. Só as
 * funções de `FUNCOES_DA_RECEPCAO` chamam `exigirEquipe`; todas as outras do módulo da agenda continuam só da nutricionista
 * (`exigirNutri` de cada arquivo). O teste de fonte (`recepcao.test.ts`) fecha as duas listas: quem chama `exigirEquipe` está
 * aqui, quem está aqui chama `exigirEquipe`, e nenhuma delas lê tabela negada à recepção (RE-D62: vazio calado não é recusa).
 */
export function exigirEquipe(ctx: Pick<TenantContext, 'role'>, mensagem = 'agenda: só a sessão nutri ou recepcao'): void {
  if (ctx.role !== 'nutri' && ctx.role !== 'recepcao') throw new Error(mensagem); // RN-400, antes de abrir a transação
}

/**
 * As funções do módulo da agenda que a recepção chama (RN-509), pelo arquivo (a partir de `src/modules/agenda`) e o nome.
 * Só acrescentar (T10 e outros planos); a guarda de fonte compara com as chamadas de `exigirEquipe`.
 */
export const FUNCOES_DA_RECEPCAO: readonly string[] = [
  'locais.ts#locaisParaFiltro',
  'consultas.ts#consultasDoPaciente',
  'locais.ts#locaisDoPainel',
  'disponibilidade.ts#haBloqueioNoHorario',
  'visoes.ts#agendaDoPeriodo',
  'cancelamento.ts#cancelarConsulta',
  'consultas.ts#agendarPelaNutri',
  'consultas.ts#moverConsulta',
  'presenca.ts#registrarPresenca',
  'solicitacoes.ts#listarSolicitacoes',
  'solicitacoes.ts#abaDeSolicitacoes',
  'solicitacoes.ts#aceitarSolicitacao',
  'solicitacoes.ts#recusarSolicitacao',
  'impressao.ts#agendaParaImprimir',
];
