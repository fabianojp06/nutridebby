/**
 * Plano 28 (T1, SP-D55): os títulos dos cartões do Início da nutricionista, num lugar só. O texto é o de antes da
 * refatoração (US-570 "Cartões de hoje sem mudança"); o teste de `cartoes.test.ts` guarda a lista.
 */
export const MSG_INICIO_CARTOES = {
  proxima: 'Próxima consulta',
  hoje: 'Hoje',
  diarios: 'Diários para ver',
  agendaDoDia: 'Agenda do dia',
  appSemana: 'Pacientes no app esta semana',
  agendaResumo: 'Agenda',
  criterios: 'Critérios de sucesso',
  pedidosTitular: 'Pedidos do titular',
  documentosAguardando: 'Documentos aguardando assinatura',
  atalhos: 'Atalhos',
} as const;

/**
 * Plano 28 (T10c, spec §6.2 "Início"): os cartões que os Planos 25 e 29 penduram no registro. Só números: nunca nome de
 * paciente, texto de mensagem nem título de tarefa. O texto "Nenhuma conversa com mensagem não lida" (conversa liberada, sem
 * não lida) é novo, fora da §6.2: vai para a tabela de textos e para o revisor-interface (T11).
 */
export const MSG_INICIO_OUTROS = {
  mensagens: {
    titulo: 'Mensagens',
    contagem: (n: number) => (n === 0 ? 'Nenhuma conversa com mensagem não lida' : n === 1 ? '1 conversa com mensagem não lida' : `${n} conversas com mensagem não lida`),
    abrir: 'Abrir Mensagens',
  },
  tarefas: {
    titulo: 'Tarefas de hoje',
    hoje: (n: number) => (n === 0 ? 'Nenhuma para hoje' : `${n} para hoje`),
    atrasadas: (m: number) => (m === 0 ? '' : m === 1 ? ' · 1 atrasada' : ` · ${m} atrasadas`),
    ver: 'Ver tarefas',
  },
} as const;
