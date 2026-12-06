/**
 * Plano 26 (RN-513, RE-D15, RE-D16): lista fechada do que a recepção abre no painel — negação por padrão no app. Só as
 * entradas daqui chamam `requireEquipe`/`requireApiEquipe` (src/lib/tenant-session.ts); todo o resto chama
 * `requireNutri`/`requireApiNutri`, que não mudam. Guarda de fonte: rotas-da-recepcao.test.ts (por página, rota da API e
 * cada action exportada de todo arquivo com 'use server').
 *
 * Formato: a rota da página (`/painel/ajuda`, segmentos dinâmicos como no arquivo: `/painel/cadastro/[id]`), a rota da
 * API (`/api/painel/relatorios/csv`) ou a action, pelo arquivo a partir de src/app e o nome
 * (`/painel/preferencias/actions.ts#alternarTemaAction`). Só acrescentar no fim (arquivo disputado com o PR 3).
 *
 * PR 2: o Início (a versão da recepção, T8), as telas de aviso, o manual e as duas actions de preferências do cabeçalho
 * (`escolherTemaAction`, das Configurações, continua só da nutricionista). O PR 3 acrescenta pacientes, cadastro, agenda,
 * Financeiro e Relatórios.
 */
export const ROTAS_DA_RECEPCAO: readonly string[] = [
  '/painel',
  '/painel/sem-permissao',
  '/painel/contrato-pendente',
  '/painel/ajuda',
  '/painel/preferencias/actions.ts#alternarTemaAction',
  '/painel/preferencias/actions.ts#marcarGuiaAction',
  // PR 3, T9: pacientes e cadastro
  '/painel/pacientes',
  '/painel/pacientes/novo',
  '/painel/cadastro/[id]',
  '/painel/cadastro/[id]/consultas',
  '/painel/pacientes/actions.ts#criarPacienteAction',
  '/painel/pacientes/actions.ts#atualizarPacienteAction',
  // PR 3, T10: agenda (a Cobrança da consulta, `cobranca-actions.ts`, continua só da nutricionista, RE-D61)
  '/painel/agenda',
  '/painel/agenda/nova',
  '/painel/agenda/consultas/[id]',
  '/painel/agenda/pendencias',
  '/painel/agenda/solicitacoes',
  '/painel/agenda/imprimir',
  '/painel/agenda/actions.ts#agendarAction',
  '/painel/agenda/actions.ts#moverAction',
  '/painel/agenda/actions.ts#cancelarAction',
  '/painel/agenda/actions.ts#presencaAction',
  '/painel/agenda/solicitacoes/actions.ts#aceitarAction',
  '/painel/agenda/solicitacoes/actions.ts#recusarAction',
  // PR 3, T11b: Financeiro (com `financeiro: true`, menos `configuracoes`) e Relatórios (a seção decide, RN-480)
  '/painel/financeiro',
  '/painel/financeiro/lancamentos',
  '/painel/financeiro/lancamentos/novo',
  '/painel/financeiro/lancamentos/[id]',
  '/painel/financeiro/pendencias',
  '/painel/financeiro/pendencias/[patientId]',
  '/painel/financeiro/relatorios',
  '/painel/financeiro/lancamentos/actions.ts#criarLancamentoAction',
  '/painel/financeiro/lancamentos/actions.ts#editarLancamentoAction',
  '/painel/financeiro/lancamentos/actions.ts#receberLancamentoAction',
  '/painel/financeiro/lancamentos/actions.ts#desfazerRecebimentoAction',
  '/painel/financeiro/lancamentos/actions.ts#cancelarLancamentoAction',
  '/api/painel/financeiro/lancamentos.csv',
  '/api/painel/financeiro/fluxo-de-caixa.csv',
  '/painel/relatorios',
  '/painel/relatorios/atendimentos',
  '/painel/relatorios/planos',
  '/painel/relatorios/agenda',
  '/painel/relatorios/financeiro',
  '/painel/relatorios/ranking',
  '/painel/relatorios/imprimir',
  '/api/painel/relatorios/csv',
  // Plano 28, T10b (RN-596): a busca do cabeçalho — a página de resultados e a rota das sugestões
  '/painel/busca',
  '/api/painel/busca',
];

/**
 * RE-D67: fora do painel não há `requireEquipe`; estas rotas aceitam a recepção pela lista de papéis de
 * `requireUser`/`requireApiUser`/`lerSessaoApi` (guarda de fonte: src/app/papeis-fora-do-painel.test.ts, com a decisão de
 * cada arquivo de src/app fora do painel). A regra "toda entrada chama requireEquipe" não vale aqui. A action, pelo arquivo a
 * partir de src/app e o nome, como em `ROTAS_DA_RECEPCAO`.
 */
export const FORA_DO_PAINEL: readonly string[] = [
  '/conta/seguranca',
  '/conta/acesso-desativado',
  '/inicio',
  '/conta/outro-papel',
  '/api/sessao/ativa',
  // revisão do code review do PR 2 (RN-500): o aceite da versão em vigor do termo de confidencialidade, na página do aviso
  '/conta/acesso-desativado/actions.ts#aceitarTermoAction',
];
