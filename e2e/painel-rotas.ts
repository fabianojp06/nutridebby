/** D25: os ids que as telas com parâmetro precisam (criados pelo caminho real da UI em prepararTelasComId). */
export type IdsDoPainel = {
  paciente: string; consulta: string; alimento: string; modeloAnamnese: string; modeloPlano: string; diario: string;
  anamnese: string; atendimento: string; exportacao: string; plano: string; conteudo: string; documento: string; envio: string;
  /** Plano 15 (US-175): a dúvida enviada direto pela segunda paciente da IA Nutri do seed. */
  duvida: string;
  /** Plano 19 (US-232): o perfil de referência criado pela tela "Novo perfil". */
  referencia: string;
  /** Plano 19 (US-237): a minha refeição salva pelo editor ("Salvar como minha refeição"). */
  minhaRefeicao: string;
  /** Plano 19 (US-238): a lista de substituição criada pela tela "Nova lista". */
  lista: string;
  /** Plano 20 (US-301): a entrada do paciente lançada pela tela "Nova entrada". */
  lancamento: string;
  /** Plano 22 (T3): um exame do catálogo e um modelo de solicitação, criados pela UI. */
  exameCatalogo: string;
  modeloSolicitacao: string;
  /** Plano 22 (T4): um exame do paciente, lançado e editado pela UI (a tela de versões com uma versão). */
  exame: string;
  /** Plano 22 (T5b): um segundo exame do mesmo paciente, lançado pela UI (o comparativo com dois exames). */
  exameComparar: string;
  /** Plano 29 (T3): uma tarefa ligada ao paciente, criada pela tela "Nova tarefa" (a tela da tarefa com o seletor escolhido). */
  tarefa: string;
  /** Plano 29 (T4): uma nota do consultório, criada pela tela "Nova nota". */
  nota: string;
  /** Plano 22 (T10b): um item salvo (Novo item salvo) e um modelo de prescrição (Salvar como modelo, na receita), pela UI. */
  itemSalvo: string;
  modeloPrescricao: string;
  /** Plano 27 (US-520): o "Questionário pré-consulta" que a primeira leitura da lista cria. */
  modeloQuestionario: string;
  /** Plano 27 (US-521): o envio "Enviar questionário" pela ficha (Anamnese › Questionários). */
  envioQuestionario: string;
  /** Plano 27 (US-527): um modelo de meta da biblioteca ("Incluir sugestões" na primeira vez). */
  modeloMeta: string;
  /** Plano 27 (US-528): a meta dada ao paciente pela seção Metas do Plano alimentar ("Adicionar meta"). */
  metaPaciente: string;
  /** Plano 27 (US-526): o recordatório 24 h salvo pelo editor (dois alimentos e um item sem cadastro). */
  recordatorio: string;
  /** Plano 21 (T5): a avaliação física criada pela UI (avaliar). */
  avaliacao: string;
  /** Biblioteca NutriDeby: o id do plano fictício A (muda por banco), que a rota do paciente leva no lugar do código. */
  planoBiblioteca: string;
};

/**
 * RNF-10 (D25): toda tela do painel. A guarda rotas-axe.test.ts compara as chaves com os page.tsx — tela nova sem axe quebra o CI.
 */
export const ROTAS_DO_PAINEL: Record<string, (i: IdsDoPainel) => string> = {
  '/painel': () => '/painel',
  '/painel/agenda': () => '/painel/agenda',
  '/painel/agenda/nova': () => '/painel/agenda/nova',
  '/painel/agenda/horarios': () => '/painel/agenda/horarios',
  '/painel/agenda/pendencias': () => '/painel/agenda/pendencias',
  '/painel/agenda/consultas/[id]': (i) => `/painel/agenda/consultas/${i.consulta}`,
  '/painel/ajuda': () => '/painel/ajuda',
  '/painel/alimentos': () => '/painel/alimentos',
  '/painel/alimentos/novo': () => '/painel/alimentos/novo',
  '/painel/alimentos/[id]': (i) => `/painel/alimentos/${i.alimento}`,
  '/painel/alimentos/[id]/editar': (i) => `/painel/alimentos/${i.alimento}/editar`,
  // Plano 26 (T9, RN-515): o cadastro da recepção; com a conta da nutricionista (axe geral) a rota redireciona ao Perfil, e a conta
  // da recepção a percorre em e2e/recepcao.spec.ts
  '/painel/cadastro/[id]': (i) => `/painel/cadastro/${i.paciente}`,
  '/painel/cadastro/[id]/consultas': (i) => `/painel/cadastro/${i.paciente}/consultas`,
  '/painel/anamnese/modelos': () => '/painel/anamnese/modelos',
  '/painel/anamnese/modelos/novo': () => '/painel/anamnese/modelos/novo',
  '/painel/anamnese/modelos/[modeloId]': (i) => `/painel/anamnese/modelos/${i.modeloAnamnese}`,
  '/painel/configuracoes': () => '/painel/configuracoes',
  '/painel/configuracoes/perfil': () => '/painel/configuracoes/perfil',
  '/painel/conteudos': () => '/painel/conteudos',
  '/painel/conteudos/novo': () => '/painel/conteudos/novo?tipo=video',
  '/painel/conteudos/[id]': (i) => `/painel/conteudos/${i.conteudo}`,
  '/painel/conteudos/[id]/visualizacoes': (i) => `/painel/conteudos/${i.conteudo}/visualizacoes`,
  // PD-136: a galeria das lâminas com a marca e a edição de um modelo (o modelo é da lista fixa, não do banco)
  '/painel/conteudos/laminas': () => '/painel/conteudos/laminas',
  '/painel/conteudos/laminas/[modelo]': () => '/painel/conteudos/laminas/trocas',
  '/painel/diarios': () => '/painel/diarios',
  '/painel/diarios/[id]': (i) => `/painel/diarios/${i.diario}`,
  '/painel/dpa': () => '/painel/dpa',
  '/painel/duvidas': () => '/painel/duvidas', // Plano 15 (US-175)
  '/painel/duvidas/[id]': (i) => `/painel/duvidas/${i.duvida}`,
  '/painel/exames-recebidos': () => '/painel/exames-recebidos',
  '/painel/exames-recebidos/[id]': (i) => `/painel/exames-recebidos/${i.envio}`,
  '/painel/financeiro': () => '/painel/financeiro', // Plano 20 (a semente deixa o Financeiro configurado)
  '/painel/financeiro/configuracoes': () => '/painel/financeiro/configuracoes',
  '/painel/financeiro/lancamentos': () => '/painel/financeiro/lancamentos',
  '/painel/financeiro/lancamentos/novo': () => '/painel/financeiro/lancamentos/novo?tipo=entrada',
  '/painel/financeiro/lancamentos/[id]': (i) => `/painel/financeiro/lancamentos/${i.lancamento}`,
  '/painel/financeiro/pendencias': () => '/painel/financeiro/pendencias',
  '/painel/financeiro/pendencias/[patientId]': (i) => `/painel/financeiro/pendencias/${i.paciente}`, // o paciente do lançamento
  '/painel/financeiro/relatorios': () => '/painel/financeiro/relatorios',
  '/painel/pacientes': () => '/painel/pacientes',
  '/painel/pacientes/novo': () => '/painel/pacientes/novo',
  '/painel/pacientes/[id]': (i) => `/painel/pacientes/${i.paciente}`, // a aba Início (Plano 18; era o Resumo)
  '/painel/pacientes/[id]/perfil': (i) => `/painel/pacientes/${i.paciente}/perfil`, // Plano 18 (D12): cadastro, Acesso ao app e Etiquetas
  '/painel/pacientes/[id]/app': (i) => `/painel/pacientes/${i.paciente}/app`, // Plano 18 (D16, US-264): "No app do paciente"
  '/painel/pacientes/[id]/anamnese': (i) => `/painel/pacientes/${i.paciente}/anamnese`,
  '/painel/pacientes/[id]/anamnese/nova': (i) => `/painel/pacientes/${i.paciente}/anamnese/nova`,
  '/painel/pacientes/[id]/anamnese/[anamneseId]': (i) => `/painel/pacientes/${i.paciente}/anamnese/${i.anamnese}`,
  '/painel/pacientes/[id]/antropometria': (i) => `/painel/pacientes/${i.paciente}/antropometria`,
  '/painel/pacientes/[id]/atendimentos': (i) => `/painel/pacientes/${i.paciente}/atendimentos`,
  '/painel/pacientes/[id]/atendimentos/[atendimentoId]': (i) => `/painel/pacientes/${i.paciente}/atendimentos/${i.atendimento}`,
  '/painel/pacientes/[id]/composicao': (i) => `/painel/pacientes/${i.paciente}/composicao`,
  '/painel/pacientes/[id]/documentos': (i) => `/painel/pacientes/${i.paciente}/documentos`,
  '/painel/pacientes/[id]/documentos/[docId]': (i) => `/painel/pacientes/${i.paciente}/documentos/${i.documento}`,
  '/painel/pacientes/[id]/evolucao': (i) => `/painel/pacientes/${i.paciente}/evolucao`,
  '/painel/pacientes/[id]/exames': (i) => `/painel/pacientes/${i.paciente}/exames`,
  '/painel/pacientes/[id]/exportacoes/[exportId]': (i) => `/painel/pacientes/${i.paciente}/exportacoes/${i.exportacao}`,
  '/painel/pacientes/[id]/gasto-energetico': (i) => `/painel/pacientes/${i.paciente}/gasto-energetico`,
  '/painel/pacientes/[id]/historico': (i) => `/painel/pacientes/${i.paciente}/historico`,
  '/painel/pacientes/[id]/ia-nutri': (i) => `/painel/pacientes/${i.paciente}/ia-nutri`, // Plano 15 (US-170, US-175)
  '/painel/pacientes/[id]/plano-alimentar': (i) => `/painel/pacientes/${i.paciente}/plano-alimentar`,
  '/painel/pacientes/[id]/plano-alimentar/[planId]': (i) => `/painel/pacientes/${i.paciente}/plano-alimentar/${i.plano}`, // o editor
  // Biblioteca NutriDeby no paciente: a semente carrega os planos fictícios (BB-13)
  '/painel/pacientes/[id]/plano-alimentar/biblioteca': (i) => `/painel/pacientes/${i.paciente}/plano-alimentar/biblioteca`,
  '/painel/pacientes/[id]/plano-alimentar/biblioteca/[bibliotecaId]': (i) => `/painel/pacientes/${i.paciente}/plano-alimentar/biblioteca/${i.planoBiblioteca}`,
  '/painel/pacientes/[id]/plano-alimentar/rascunho-ia': (i) => `/painel/pacientes/${i.paciente}/plano-alimentar/rascunho-ia`, // Plano 14B (US-121)
  '/painel/pacientes/[id]/privacidade': (i) => `/painel/pacientes/${i.paciente}/privacidade`,
  '/painel/pacientes/[id]/privacidade/termo-ia': (i) => `/painel/pacientes/${i.paciente}/privacidade/termo-ia`,
  '/painel/pacientes/[id]/resumo-ia': (i) => `/painel/pacientes/${i.paciente}/resumo-ia`, // Plano 14B (US-120)
  // Biblioteca NutriDeby: a busca e a prévia de um plano fictício da semente
  '/painel/planos/biblioteca': () => '/painel/planos/biblioteca',
  '/painel/planos/biblioteca/[codigo]': () => '/painel/planos/biblioteca/ficticio-teste-a',
  '/painel/planos/modelos': () => '/painel/planos/modelos',
  '/painel/planos/modelos/[id]': (i) => `/painel/planos/modelos/${i.modeloPlano}`,
  '/painel/whatsapp': () => '/painel/whatsapp',
  '/painel/planos/referencias': () => '/painel/planos/referencias', // Plano 19 (US-232)
  '/painel/planos/referencias/[id]': (i) => `/painel/planos/referencias/${i.referencia}`,
  '/painel/planos/refeicoes': () => '/painel/planos/refeicoes', // Plano 19 (US-237)
  '/painel/planos/refeicoes/[id]': (i) => `/painel/planos/refeicoes/${i.minhaRefeicao}`,
  '/painel/planos/listas': () => '/painel/planos/listas', // Plano 19 (US-238)
  '/painel/planos/listas/[id]': (i) => `/painel/planos/listas/${i.lista}`,
  // Plano 22 (T3): catálogo de exames e modelos de solicitação (hub Configurações)
  '/painel/exames/catalogo': () => '/painel/exames/catalogo',
  '/painel/exames/catalogo/novo': () => '/painel/exames/catalogo/novo',
  '/painel/exames/catalogo/[id]': (i) => `/painel/exames/catalogo/${i.exameCatalogo}`,
  '/painel/exames/modelos': () => '/painel/exames/modelos',
  '/painel/exames/modelos/novo': () => '/painel/exames/modelos/novo',
  '/painel/exames/modelos/[id]': (i) => `/painel/exames/modelos/${i.modeloSolicitacao}`,
  // Plano 22 (T4): editar exame e "Versões anteriores"
  '/painel/pacientes/[id]/exames/[exameId]/editar': (i) => `/painel/pacientes/${i.paciente}/exames/${i.exame}/editar`,
  '/painel/pacientes/[id]/exames/[exameId]/versoes': (i) => `/painel/pacientes/${i.paciente}/exames/${i.exame}/versoes`,
  // Plano 22 (T5a): o detalhe do exame (classificação, "Ver referência" e a nota de interpretação)
  '/painel/pacientes/[id]/exames/[exameId]': (i) => `/painel/pacientes/${i.paciente}/exames/${i.exame}`,
  // Plano 22 (T5b): o comparativo com os dois exames do paciente (a tabela marcador × datas)
  '/painel/pacientes/[id]/exames/comparativo': (i) => `/painel/pacientes/${i.paciente}/exames/comparativo?ids=${i.exame}&ids=${i.exameComparar}`,
  // Plano 29 (T3): Tarefas — a lista (com a tarefa criada), a nova e a tela da tarefa
  '/painel/tarefas': () => '/painel/tarefas',
  '/painel/tarefas/nova': (i) => `/painel/tarefas/nova?paciente=${i.paciente}`,
  '/painel/tarefas/[id]': (i) => `/painel/tarefas/${i.tarefa}`,
  // Plano 29 (T4): Notas — a lista (com o cartão da nota criada), a nova e a tela da nota
  '/painel/tarefas/notas': () => '/painel/tarefas/notas',
  '/painel/tarefas/notas/nova': () => '/painel/tarefas/notas/nova',
  '/painel/tarefas/notas/[id]': (i) => `/painel/tarefas/notas/${i.nota}`,
  // Plano 22 (T10b): itens salvos e modelos de prescrição (hub Configurações; o consultório do E2E tem os documentos liberados)
  '/painel/prescricao/itens': () => '/painel/prescricao/itens?tipo=suplementos',
  '/painel/prescricao/itens/novo': () => '/painel/prescricao/itens/novo?tipo=fitoterapicos',
  '/painel/prescricao/itens/[id]': (i) => `/painel/prescricao/itens/${i.itemSalvo}`,
  '/painel/prescricao/modelos': () => '/painel/prescricao/modelos',
  '/painel/prescricao/modelos/[id]': (i) => `/painel/prescricao/modelos/${i.modeloPrescricao}`,
  '/painel/relatorios': () => '/painel/relatorios', // Plano 26 (US-480 a US-487): as seis seções e a impressão
  '/painel/relatorios/atendimentos': () => '/painel/relatorios/atendimentos',
  '/painel/relatorios/planos': () => '/painel/relatorios/planos',
  '/painel/relatorios/agenda': () => '/painel/relatorios/agenda',
  '/painel/relatorios/financeiro': () => '/painel/relatorios/financeiro',
  '/painel/relatorios/ranking': () => '/painel/relatorios/ranking',
  '/painel/relatorios/nps': () => '/painel/relatorios/nps', // PD-135: Satisfação (NPS), só da nutricionista
  '/painel/relatorios/imprimir': () => '/painel/relatorios/imprimir?secao=agenda',
  // Plano 26 (T6, RE-D47, RN-501): telas de aviso da recepção; com a nutricionista, vão ao Início (o axe com a conta da
  // recepção é o da T8)
  '/painel/sem-permissao': () => '/painel/sem-permissao?motivo=nutri',
  '/painel/contrato-pendente': () => '/painel/contrato-pendente',
  // Plano 26 (T7, RE-D52): a Equipe, ligada no PR 4 — o axe agora vê a tela de verdade (até o PR 3 via o 404)
  '/painel/configuracoes/equipe': () => '/painel/configuracoes/equipe',
  '/painel/busca': () => '/painel/busca?q=ana', // Plano 28 (T3)
  '/painel/mensagens': () => '/painel/mensagens', // Plano 25 (T6a): a caixa
  '/painel/mensagens/nova': () => '/painel/mensagens/nova',
  '/painel/mensagens/[patientId]': (i) => `/painel/mensagens/${i.paciente}`, // Plano 25 (T6b): a conversa (não liberada no consultório principal)
  '/painel/configuracoes/mensagens': () => '/painel/configuracoes/mensagens', // Plano 25 (T6c): o horário e o aviso por e-mail
  '/painel/agenda/locais': () => '/painel/agenda/locais', // Plano 23 (US-400)
  '/painel/agenda/imprimir': () => '/painel/agenda/imprimir', // Plano 23 (US-406)
  '/painel/agenda/solicitacoes': () => '/painel/agenda/solicitacoes', // Plano 23 (US-409)
  '/painel/agenda/aniversariantes': () => '/painel/agenda/aniversariantes', // Plano 23 (US-412)
  '/painel/mensagens/recados': () => '/painel/mensagens/recados', // Plano 25 (T10): o histórico dos recados
  '/painel/mensagens/recados/novo': () => '/painel/mensagens/recados/novo',
  '/painel/questionarios': () => '/painel/questionarios', // Plano 27 (US-520, US-522)
  '/painel/questionarios/novo': () => '/painel/questionarios/novo',
  '/painel/questionarios/[modeloId]': (i) => `/painel/questionarios/${i.modeloQuestionario}`,
  '/painel/pacientes/[id]/anamnese/questionarios': (i) => `/painel/pacientes/${i.paciente}/anamnese/questionarios`, // Plano 27 (US-521)
  '/painel/pacientes/[id]/anamnese/questionarios/[envioId]': (i) => `/painel/pacientes/${i.paciente}/anamnese/questionarios/${i.envioQuestionario}`,
  '/painel/pacientes/[id]/anamnese/recordatorios': (i) => `/painel/pacientes/${i.paciente}/anamnese/recordatorios`, // Plano 27 (US-526)
  '/painel/pacientes/[id]/anamnese/recordatorios/novo': (i) => `/painel/pacientes/${i.paciente}/anamnese/recordatorios/novo`,
  '/painel/pacientes/[id]/anamnese/recordatorios/[recordatorioId]': (i) => `/painel/pacientes/${i.paciente}/anamnese/recordatorios/${i.recordatorio}`,
  '/painel/metas': () => '/painel/metas', // Plano 27 (US-527)
  '/painel/metas/novo': () => '/painel/metas/novo',
  '/painel/metas/[modeloId]': (i) => `/painel/metas/${i.modeloMeta}`,
  '/painel/pacientes/[id]/plano-alimentar/metas/[metaId]': (i) => `/painel/pacientes/${i.paciente}/plano-alimentar/metas/${i.metaPaciente}`, // Plano 27 (US-528)
  // Plano 21 (T5): o detalhe, a edição e as versões anteriores da avaliação física
  '/painel/pacientes/[id]/antropometria/[avaliacaoId]': (i) => `/painel/pacientes/${i.paciente}/antropometria/${i.avaliacao}`,
  '/painel/pacientes/[id]/antropometria/[avaliacaoId]/editar': (i) => `/painel/pacientes/${i.paciente}/antropometria/${i.avaliacao}/editar`,
  '/painel/pacientes/[id]/antropometria/[avaliacaoId]/versoes': (i) => `/painel/pacientes/${i.paciente}/antropometria/${i.avaliacao}/versoes`,
  // Plano 21 (T6): as fotos da avaliação e a comparação (a avaliação do prepararTelasComId tem uma foto sintética)
  '/painel/pacientes/[id]/antropometria/[avaliacaoId]/fotos': (i) => `/painel/pacientes/${i.paciente}/antropometria/${i.avaliacao}/fotos`,
  '/painel/pacientes/[id]/evolucao/fotos': (i) => `/painel/pacientes/${i.paciente}/evolucao/fotos`,
  // Plano 28 (T5): o editor do site profissional (hub Configurações)
  '/painel/site': () => '/painel/site',
  // Plano 28 (T6b): a prévia do site (o que está salvo; o texto no lugar do formulário de agendamento)
  '/painel/site/previa': () => '/painel/site/previa',
  // Plano 28 (T8): as opiniões dos pacientes (a lista "Novas" do filtro padrão; o consultório do E2E tem o pedido desligado)
  '/painel/site/opinioes': () => '/painel/site/opinioes',
  // Plano 29 (T7): Formulários para imprimir (hub Configurações)
  '/painel/configuracoes/formularios': () => '/painel/configuracoes/formularios',
  // Plano 29 (T8b): o Google Agenda (hub Configurações); o E2E sem credenciais abre em "Indisponível"
  '/painel/configuracoes/google-agenda': () => '/painel/configuracoes/google-agenda',
  // Planos e Cobrança (E1-06): a tela "Plano e cobrança" (hub Configurações); o consultório do E2E é isento
  '/painel/configuracoes/plano': () => '/painel/configuracoes/plano',
};

/**
 * As telas de /conta que seguem o tema da conta (fora do /painel e da guarda rotas-axe.test.ts, que só lê src/app/painel):
 * a Segurança (D17), a exportação completa (E2-06) e, desde a E3-03, "Plano e cobrança" (`/conta/pagamento`; no E2E, o
 * Asaas falso em sandbox, e o consultório do E2E é isento: a tela mostra a frase da isenta).
 */
export const ROTAS_DA_CONTA = ['/conta/seguranca', '/conta/exportacao-completa', '/conta/pagamento'] as const;
