import { EQUIPE_LIGADA } from '@/modules/plataforma/equipe-textos';

/** P08-10 (D26): o manual guiado. Texto RASCUNHO até o dono e a Debby aprovarem (P08-08); espelhado na spec (US-057). Nenhum dado de saúde nos exemplos. */
export type Passo = { alvo?: string; titulo: string; texto: string };
/** Plano 26 (RE-D42): os papéis do painel que têm manual guiado (a nutricionista e a recepção). */
export type PapelDoGuia = 'nutri' | 'recepcao';
export type Guia = {
  id: string;
  /**
   * Plano 26 (RE-D42): quem vê o guia (no tour, na gaveta e no manual completo). Sem o campo, só a nutricionista
   * (`PAPEIS_PADRAO`): guia novo de outro plano continua dela sem ninguém lembrar. Os guias da recepção são próprios
   * (`recepcao-*`), não variantes dos da nutricionista.
   */
  papeis?: readonly PapelDoGuia[];
  /** Sobe quando o texto muda de verdade: o aviso "Primeira vez aqui?" volta a aparecer (D27). */
  versao: number;
  /** Caminhos em que o guia vale (o primeiro guia da lista que casar). */
  padrao: RegExp;
  titulo: string;
  ajuda: { resumo: string; secoes: { titulo: string; itens: string[] }[] };
  passos: Passo[];
};

export const ID_BOAS_VINDAS = 'boas-vindas';

/**
 * Plano 21B (T11 e T12, US-648, RN-666, LB-D31): o item da leitura do relatório da balança em "Perguntas comuns" do guia
 * `avaliacao-fisica`. Entrou em `GUIAS` no PR 4, junto com `LEITURA_BIOIMPEDANCIA.liberada = true` (este arquivo é lido por
 * componentes `'use client'`, que não podem importar a liberação, LB-D39; o teste de `conteudo.test.ts` quebra se a função
 * estiver ligada sem o item). Sem subir a versão do guia (continua a 3 da main) e sem passo de tour (o painel só existe com a
 * IA ativa, o aditivo 1.3 e a autorização do paciente), como no Plano 11, no 14B-2 e na D20.
 */
export const ITEM_GUIA_LEITURA_BIA =
  'Quando o consultório usa IA e o paciente autorizou, o bloco "Ler o relatório da balança com IA" aparece em "Composição corporal" > "Bioimpedância". Você confere cada valor antes de salvar; o relatório fica anexado como "Laudo do equipamento".';
const ID = '[0-9a-f-]{36}';

export const GUIAS: readonly Guia[] = [
  {
    id: ID_BOAS_VINDAS,
    versao: 8, // Plano 12: o passo do menu passou a citar "Exames recebidos"; 3 = Plano 15: o passo do menu cita "Dúvidas dos pacientes" (★ DO-6)
    // 4 = Plano 20: o passo do menu cita "Financeiro"; 5 = Plano 26: e "Relatórios"; 6 = Plano 25: "Mensagens" no lugar das dúvidas
    // (sobe +1 sobre a da main no merge: a main chegou a 5 com o Plano 26); 7 = Plano 29: "Tarefas" no menu (sem passo novo:
    // e2e/manual.spec.ts conta 6 cliques em "Próximo"); 8 = Plano 28 (T3): o passo "Buscar" depois do menu (7 cliques)
    padrao: /^\/painel$/,
    titulo: 'Início',
    ajuda: {
      resumo: 'O Início mostra o seu dia: a próxima consulta, a agenda de hoje, os diários novos e como os pacientes estão usando o app.',
      secoes: [
        { titulo: 'O que dá para fazer aqui', itens: ['Abrir o prontuário do próximo paciente.', 'Ver os diários que ainda não foram vistos.', 'Acompanhar os pedidos de cópia e de exclusão de dados dos pacientes (prazo de 15 dias).'] },
        { titulo: 'Perguntas comuns', itens: ['A taxa de faltas conta só as consultas que já começaram e não foram canceladas.', 'Os avisos do topo (espaço, WhatsApp) somem sozinhos quando o problema é resolvido.'] },
      ],
    },
    passos: [
      { titulo: 'Boas-vindas ao NutriDeby', texto: 'Um passeio rápido pelo painel. Você pode pular agora e rever depois no menu da sua conta.' },
      { alvo: 'menu', titulo: 'Menu do painel', texto: 'Pacientes, Agenda, Tarefas, Diários, Mensagens, Conteúdos, Financeiro, Relatórios e Configurações ficam no topo. Com o recebimento de exames ligado, "Exames recebidos" aparece também, com o número dos pendentes. Em "Mensagens", o número soma as conversas não lidas e as dúvidas abertas da IA Nutri.' },
      { alvo: 'busca', titulo: 'Buscar', texto: 'Ache pacientes, telas, conteúdos e modelos pelo nome. Com o teclado, Ctrl+K (ou Cmd+K no Mac) leva direto ao campo.' },
      { alvo: 'proxima-consulta', titulo: 'Próxima consulta', texto: 'A consulta mais próxima de hoje, com atalhos para o prontuário e para a chamada online.' },
      { alvo: 'atalhos', titulo: 'Atalhos', texto: 'Cadastre um paciente, marque uma consulta ou publique um conteúdo direto do Início.' },
      { alvo: 'tema', titulo: 'Claro ou escuro', texto: 'Este botão liga e desliga o modo escuro. A escolha fica salva na sua conta, em qualquer aparelho.' },
      { alvo: 'ajuda', titulo: 'Ajuda em cada tela', texto: 'Em qualquer tela, este botão explica o que dá para fazer ali e abre o manual completo.' },
      { alvo: 'conta', titulo: 'Sua conta', texto: 'Perfil e marca, segurança, o manual, este tour e o Sair ficam aqui.' },
    ],
  },
  {
    id: 'pacientes',
    versao: 4, // Plano 26 (T9): o convite enviado pela nutricionista, com o e-mail conferido; 3 = Plano 23 (T11, T12): o filtro "Local" na busca; 2 = Plano 18: abas da lista, Ações e o cadastro em seções
    padrao: /^\/painel\/pacientes(\/novo)?$/,
    titulo: 'Pacientes',
    ajuda: {
      resumo: 'A lista dos seus pacientes. Tudo começa aqui: cadastrar, convidar para o app e abrir o prontuário.',
      secoes: [{ titulo: 'Passo a passo', itens: ['Clique em "Novo paciente" e preencha nome, data de nascimento, sexo e e-mail.', 'Ao salvar, o paciente recebe o convite para o app por e-mail (e por WhatsApp, se você marcar "Enviar convite por WhatsApp" com a autorização). Se o convite vencer, use "Reenviar convite" em "Acesso ao app", na aba Perfil da ficha.', 'Paciente cadastrado pela recepção não recebe o convite sozinho: em "Acesso ao app", na aba Perfil, use "Enviar convite" e confira o e-mail na confirmação antes de enviar.', 'Use a busca para achar pelo nome ou pelo e-mail; os arquivados ficam na aba Inativos.', 'Em "Local", veja só os pacientes com consulta naquele local; os locais arquivados com consulta aparecem em "Arquivados".'] }],
    },
    passos: [
      { alvo: 'novo-paciente', titulo: 'Novo paciente', texto: 'Comece cadastrando o paciente. O convite para o app sai por e-mail ao salvar.' },
      { alvo: 'busca-pacientes', titulo: 'Busca', texto: 'Ache um paciente pelo nome ou pelo e-mail, ou pelo local das consultas. As abas separam ativos e arquivados; os bloqueados ficam em Ver bloqueados.' },
      // Plano 18 (§8.1): o alvo é a coluna "Ações" da tabela (sem paciente na lista, o passo aparece centralizado)
      { alvo: 'acoes-paciente', titulo: 'Ações', texto: 'Em Ações você abre a ficha, edita o cadastro, arquiva ou reativa o paciente sem sair da lista.' },
      // Plano 18 (§8.4): o alvo está em "Novo paciente" (na lista, o passo aparece centralizado)
      { alvo: 'cadastro-paciente', titulo: 'Cadastro do paciente', texto: 'O cadastro fica em seções. Só nome, nascimento, sexo e e-mail são obrigatórios; o resto completa o registro da primeira consulta.' },
    ],
  },
  {
    id: 'plano-alimentar',
    // Plano 14B-2: item da IA sem subir a versão (depende da liberação, como no Plano 11)
    versao: 6, // 6 = a tela nova do editor (31/12/2026); 5 = BB-14: a Biblioteca NutriDeby no ar; Plano 17: a seção Lembretes no app; 3 = Plano 19: os passos do modo do plano e dos dias da semana; 4 = PD-134: "Avisar por WhatsApp"
    // Plano 27 (T7b): o padrão já cobre a seção Metas e o registro da meta (`plano-alimentar/metas/{id}`); o passo da seção
    // Metas e a versão + 1 entram na Tarefa 10
    padrao: new RegExp(`^/painel/pacientes/${ID}/plano-alimentar(/.*)?$`),
    titulo: 'Plano alimentar',
    ajuda: {
      resumo: 'Monte o plano por refeições, com os alimentos da TACO ou os seus. O salvamento é automático; o paciente só vê depois de "Publicar".',
      secoes: [
        { titulo: 'Passo a passo', itens: ['Em "Configurar", defina o título, a meta e se o paciente vê as calorias.', 'Crie as refeições e adicione os alimentos com a quantidade em gramas ou medida caseira. Toque no nome da refeição para abrir ou fechar.', 'Confira os totais e a meta ao lado (no celular, na barra de baixo).', 'Use "Ver como paciente" para conferir o plano antes de publicar.', 'Clique em "Publicar": a versão anterior é arquivada e o paciente recebe o aviso no app.'] },
        // BB-14: a versão subiu com a carga dos planos (até ali a biblioteca não aparecia)
        {
          titulo: 'Biblioteca NutriDeby',
          itens: [
            'A aba do plano alimentar do paciente mostra "Usar plano da biblioteca". Abra a prévia de um plano e toque em "Usar neste paciente".',
            'Se o paciente já tem um rascunho, a prévia oferece "Continuar o rascunho" no lugar de "Usar neste paciente". Para paciente bloqueado, "Usar plano da biblioteca" não aparece.',
            'O plano da biblioteca é sempre um rascunho: adapte ao paciente antes de publicar.',
            'O sistema não compara alergias. A prévia mostra o que o paciente respondeu sobre alergia, com a data: confira a ficha antes de usar.',
            'A meta vem do último cálculo de energia do paciente, nunca da energia do plano da biblioteca; sem cálculo, fica vazia. Com cálculo, a lista ordena pela energia mais próxima da meta e não esconde nenhum plano.',
            'O paciente vê no app e no PDF o selo "Elaborado com apoio de IA e revisado pela nutricionista". A marca continua quando o plano passa por "Meus modelos" ou por uma refeição salva em "Minhas refeições".',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Para mudar um plano publicado, use "Editar": uma versão nova é criada, e a publicada continua valendo até você publicar a nova.',
            'O PDF do plano fica pronto em alguns segundos depois de publicar.',
            '"Gerar rascunho com IA": informe a meta, os macronutrientes e as refeições; a IA escolhe alimentos da TACO e da sua tabela, e todas as contas são do sistema. O plano publicado leva o selo "Elaborado com apoio de IA e revisado pela nutricionista".',
            'Lembretes no app: cada paciente recebe no máximo 24 lembretes por dia, sempre entre 6h e 22h no fuso do consultório. A tela não deixa salvar acima disso; se um plano novo passar do limite, os lembretes de menor prioridade (a água primeiro) ficam de fora naquele dia.',
            // PD-134 (Opção A, decisão do dono de 15/12/2026): o aviso do plano por WhatsApp
            '"Avisar por WhatsApp" (no plano publicado): o paciente recebe só um aviso com o link do app, sem o plano e sem nenhum dado de saúde; ele entra com a senha para ver. Precisa de telefone, autorização de WhatsApp, acesso ao app e o WhatsApp do consultório conectado; conta na cota do mês. Cada plano pode ser avisado no máximo uma vez a cada 6 horas, e das 21h às 8h o aviso sai às 8h.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'editor-plano', titulo: 'Refeições e alimentos', texto: 'Cada refeição é um bloco que abre e fecha. A busca de alimentos aceita parte do nome; a quantidade pode ser em gramas ou medida caseira. No "⋯" do alimento ficam a substituição, os equivalentes, a ordem e o remover.' },
      { alvo: 'modo-plano', titulo: 'Como montar o plano', texto: 'Em "Configurar", escolha "Com alimentos e quantidades" para os cálculos, ou "Texto livre por refeição" para escrever em "O que comer". Ao trocar, os alimentos viram texto.' },
      { alvo: 'dias-refeicao', titulo: 'Dias da semana', texto: 'Em cada refeição, abra "Nome, horário e dias" e marque os dias em que ela vale. Escolha um dia aqui para ver só as refeições e os totais dele, ou "Todos" para o resumo de cada grupo de dias.' },
      { alvo: 'publicar-plano', titulo: 'Publicar', texto: 'O paciente só vê o plano depois de publicado. Tudo o que você digita já fica salvo no rascunho.' },
      { alvo: 'lembretes-app', titulo: 'Lembretes no app', texto: 'Configure água, avisos das refeições do plano, suplemento e lembrete livre. O paciente pode desligar qualquer um; o nome do suplemento e o texto livre aparecem só dentro do app.' },
    ],
  },
  {
    id: 'documentos',
    versao: 3, // Plano 13: o parecer nutricional e a retificação; Plano 22 (T8, EP-D52): a solicitação de exames (+1 sobre a main)
    padrao: new RegExp(`^/painel/pacientes/${ID}/documentos(/.*)?$`),
    // Plano 22 (T12, Minor da T8): o título e o resumo citam a solicitação de exames (rascunho para a Debby e o revisor-interface)
    titulo: 'Documentos: receita, parecer e solicitação de exames',
    ajuda: {
      resumo: 'Receitas de suplementos e fitoterápicos, pareceres nutricionais sobre os exames e solicitações de exames laboratoriais, assinados por você à mão (digitalizada) e entregues ao paciente com código de verificação.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Clique em "Nova receita" (adicione os itens e escreva a justificativa de uso, que fica no prontuário e não vai na receita) ou em "Novo parecer nutricional" (escolha os exames e escreva a avaliação). Clique em "Salvar rascunho".',
            'Clique em "Preparar para assinatura" e confirme a declaração. Em alguns segundos o PDF fica pronto.',
            'Clique em "Baixar PDF para assinar", imprima, assine à mão e envie as fotos das páginas em "Enviar documento digitalizado (assinado à mão)", com o código da verificação em duas etapas.',
            'Assinado, o documento vai para o app do paciente; quem não tem o app recebe um link por e-mail. Na consulta presencial, use "Entregue pessoalmente".',
            // Plano 22 (T8, US-377): rascunho para a Debby e o revisor-interface
            'Para pedir exames, clique em "Nova solicitação de exames": use "Adicionar do catálogo", "Adicionar exame fora do catálogo" (só exames laboratoriais) ou "Carregar modelo", escreva a indicação clínica e as orientações, se quiser, e prepare e assine como a receita. A solicitação não indica laboratório: o paciente leva ao que escolher.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Para assinar, a verificação em duas etapas precisa estar ativa (Segurança).',
            'Depois de assinado, o documento não muda. Errou, ou o exame mudou? Use "Retificar": a versão nova, com o motivo (fica só no prontuário), substitui a anterior quando for assinada. "Cancelar documento" é para o documento que não deve mais valer.',
            'O parecer guarda uma cópia dos valores dos exames. Se o exame mudar depois de preparar, a tela avisa e o parecer continua com a cópia.',
            'O parecer não afirma diagnóstico de doença nem prescreve medicamento: para isso, encaminhe ao médico.',
            // Plano 22 (T12, Minor da T8): o laboratório também confere a solicitação pelo código
            'Qualquer pessoa com o código de verificação (o paciente, uma farmácia, um laboratório) confere a autenticidade sem ver o conteúdo.',
            // Plano 22 (T9, §6.2, US-378): os dois tipos e o "desabilitado" (rascunho para a Debby e o revisor-interface)
            'Sem a habilitação em Fitoterapia registrada em Configurações, "Fitoterápico (forma farmacêutica ou fórmula magistral)" e "Fórmula magistral com vários compostos vegetais" aparecem desabilitados no tipo do item. Use a fórmula para 2 a 10 derivados vegetais em quantidades próprias; o fitoterápico, para o produto de uma planta só.',
            'A fórmula magistral fitoterápica só aceita derivados vegetais: a nomenclatura botânica de cada composto é conferida (Gênero espécie, sem vitaminas, minerais, aminoácidos ou substâncias isoladas). É uma conferência de apoio: a responsabilidade pela composição continua sua.',
            'Nas orientações, "Negrito" e "Lista" formatam o texto (o mesmo sai no PDF) e "Prévia" mostra como fica.',
            // Plano 22 (T8, RN-390): rascunho para a Debby e o revisor-interface
            'Com a solicitação assinada, "Lançar resultados" abre o "Novo exame" na aba Exames com o título e uma linha por exame pedido (um painel, como o hemograma, vira uma linha por exame que o compõe). É uma cópia: o exame lançado não muda a solicitação.',
            'Planos de saúde podem recusar pedido de exame feito por nutricionista: o aviso aparece no rascunho, não no PDF.',
            // Plano 22 (T10b, US-379; o guia já subiu na T8 deste PR, EP-D52): rascunho para a Debby e o revisor-interface
            'Na receita, "Salvar item" guarda um item para usar de novo e "Salvar como modelo" guarda os itens e as orientações (a justificativa de uso não vai). Nenhum dos dois salva o rascunho. Retire dados do paciente antes de salvar.',
            '"Adicionar item salvo" copia o item para a receita: mudar o item salvo depois não muda a receita. "Carregar modelo" acrescenta os itens do modelo ou substitui os da receita e salva o rascunho, com as mesmas conferências do "Salvar rascunho".',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'nova-receita', titulo: 'Nova receita', texto: 'Comece aqui. A receita nasce como rascunho e só o paciente certo a recebe depois de assinada.' },
      { alvo: 'novo-parecer', titulo: 'Novo parecer nutricional', texto: 'O parecer lê os exames lançados na aba Exames: você escolhe os exames e escreve a avaliação, a conduta e os encaminhamentos.' },
      { alvo: 'editor-receita', titulo: 'Itens e justificativa', texto: 'Cada tipo de item pede os campos da resolução do CFN. A justificativa de uso fica só no prontuário.' },
      { alvo: 'editor-parecer', titulo: 'Exames e avaliação', texto: 'Os valores dos exames escolhidos são copiados a cada vez que você salva e congelados ao preparar.' },
      // Plano 22 (T8, US-377; T12, Minor da T8: antes do "Preparar"): rascunho para a Debby e o revisor-interface
      { alvo: 'nova-solicitacao', titulo: 'Nova solicitação de exames', texto: 'Peça exames laboratoriais num documento assinado e verificável, sem indicar laboratório: o paciente leva o pedido ao laboratório que escolher.' },
      { alvo: 'editor-solicitacao', titulo: 'Exames da solicitação', texto: 'Escolha os exames do catálogo, de um modelo ou digite outros. A indicação clínica descreve a finalidade nutricional, sem afirmar doença. Assinada, use "Lançar resultados" para lançar os valores.' },
      { alvo: 'preparar-documento', titulo: 'Preparar para assinatura', texto: 'A declaração confirma a sua responsabilidade. O PDF sai com a sua marca, o código de verificação e o QR code.' },
      { alvo: 'assinar-documento', titulo: 'Assinar e enviar', texto: 'Baixe o PDF, imprima, assine à mão e envie as fotos das páginas com o código da verificação em duas etapas. O sistema monta um PDF novo com o código e o QR.' },
      { alvo: 'entrega-documento', titulo: 'Entrega', texto: 'O paciente recebe pelo app ou por um link por e-mail. Aqui você vê se ele abriu e confirmou o recebimento, ou marca a entrega pessoal.' },
      { alvo: 'retificar-documento', titulo: 'Retificar', texto: 'Para corrigir um documento assinado, abra uma versão nova e escreva o motivo. A anterior continua valendo até a nova ser assinada.' },
      { alvo: 'cancelar-documento', titulo: 'Cancelar', texto: 'Documento que não deve mais valer? Cancele com o motivo (fica só no prontuário). A verificação pública passa a mostrar "cancelado".' },
    ],
  },
  {
    // Plano 15 (US-170, US-175, DP-17): antes do guia `prontuario`, cujo padrão casa qualquer aba da ficha (o primeiro que casa ganha)
    id: 'ia-nutri',
    versao: 1,
    padrao: new RegExp(`^/painel/pacientes/${ID}/ia-nutri$`),
    titulo: 'IA Nutri do paciente',
    ajuda: {
      resumo: 'Libere a IA Nutri paciente por paciente. Depois, o paciente lê o texto e decide no app. Aqui você lê as conversas dele com a IA e registra a desativação quando ele pedir.',
      secoes: [
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Marque "Liberar a IA Nutri para este paciente" e salve. Para bloquear de novo, desmarque: a entrada some do app dele, e as conversas ficam até o prazo.',
            'Se o paciente estiver com o peso oculto no app, o sistema pede a sua confirmação antes de liberar.',
            'Se o paciente pedir para desativar e não conseguir pelo app (por exemplo, arquivado), use "Registrar desativação a pedido do paciente": as conversas dele com a IA Nutri são apagadas.',
          ],
        },
      ],
    },
    passos: [{ alvo: 'ia-nutri-aba', titulo: 'IA Nutri do paciente', texto: 'Libere a IA Nutri paciente por paciente. Depois, o paciente lê o texto e decide no app. Aqui você lê as conversas dele com a IA e registra a desativação quando ele pedir.' }],
  },
  {
    // Plano 18 (§8.3): só o Início da ficha; antes do `prontuario`, que casa todas as abas (os passos novos só têm alvo aqui).
    // Título "Início do paciente": "Início" é o do guia de boas-vindas (o manual completo lista um h2 por guia).
    id: 'inicio-paciente',
    versao: 4, // Plano 18, PR 2: o cartão No app; Plano 25, PR 2: a seção "Mensagens" (não lidas e "Enviar mensagem" em "Outros"). O Plano 20 (seção Financeiro) só acrescenta um item à gaveta: sem subir versão (code review do #78); 4 no Plano 29: a seção Tarefas e o "Tarefa" do Adicionar
    padrao: new RegExp(`^/painel/pacientes/${ID}$`),
    titulo: 'Início do paciente',
    ajuda: {
      resumo: 'O Início reúne o que já foi feito com o paciente: o resumo, o botão "Adicionar" e uma seção para cada parte do acompanhamento, com os três primeiros registros.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Use "Adicionar" para registrar anamnese, antropometria, gasto energético, exame, atendimento ou prescrição sem procurar a aba.',
            'Abra uma seção para ver os primeiros registros; "Ver todos" leva à aba com a lista completa.',
            'O cadastro, o acesso ao app e as etiquetas ficam no Perfil.',
            'O cartão "No app do paciente" mostra o acesso ao app, o plano, os documentos (só quando liberados no consultório) e os conteúdos que o paciente vê; "Ver detalhes" abre a página com notificações, lembretes, evolução, jornada, exames, diário e IA Nutri, contados com as mesmas regras do app.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Paciente bloqueado por pedido de exclusão não tem o botão "Adicionar": o prontuário é só para consulta.',
            // Plano 20 (US-308): a seção Financeiro só na gaveta; os passos do tour não mudam (a versão sobe para 3, +1 sobre
            // a da main, como o item novo nas perguntas comuns do Plano 14A)
            'A seção Financeiro mostra os lançamentos do paciente, sem valores: "Ver todos" abre os lançamentos dele no Financeiro, e "Nova entrada", no "Adicionar", abre o formulário com o paciente já escolhido (se o Financeiro ainda não foi configurado, abre as Configurações, para informar o saldo do caixa). Abrir o Início de um paciente com lançamentos fica registrado no Histórico de acessos.',
            // Plano 29 (RN-608, TN-D43)
            'A seção Tarefas mostra as tarefas abertas do paciente, sem o título: "Ver todos" abre a lista de Tarefas só com as dele, e "Tarefa", no "Adicionar", abre "Nova tarefa" com o paciente já escolhido.',
            'Na seção Tarefas ficam as três de prazo mais antigo (as atrasadas primeiro; as sem prazo, por último); a data é o prazo ou, sem prazo, o dia da criação.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'cabecalho-paciente', titulo: 'O paciente', texto: 'Nome, idade, situação e as medidas da última avaliação, com a data. O selo mostra se o paciente está arquivado ou bloqueado.' },
      { alvo: 'abas-prontuario', titulo: 'Abas do prontuário', texto: 'Início reúne o que já foi feito; Perfil guarda o cadastro. Cada parte do acompanhamento tem a sua aba.' },
      { alvo: 'adicionar-prontuario', titulo: 'Adicionar', texto: 'Um botão só para registrar anamnese, medidas, exames, atendimentos, prescrições e tarefas.' },
      { alvo: 'secoes-inicio', titulo: 'Seções', texto: 'Cada seção mostra quantos registros há e os três mais recentes; a seção "Mensagens" mostra as não lidas, e "Enviar mensagem" fica em "Outros", no "Adicionar". O selo No app marca o que o paciente vê no app.' },
      { alvo: 'no-app-cartao', titulo: 'No app do paciente', texto: 'O que o paciente enxerga no app, contado com as mesmas regras do app.' },
    ],
  },
  {
    // Plano 18 (§8.4): só a aba Perfil; antes do `prontuario`, que casa todas as abas. Título "Perfil do paciente":
    // distinto dos outros (o manual completo lista um h2 por guia; `e2e/manual.spec.ts`).
    id: 'perfil-paciente',
    versao: 1,
    padrao: new RegExp(`^/painel/pacientes/${ID}/perfil$`),
    titulo: 'Perfil do paciente',
    ajuda: {
      resumo: 'O Perfil guarda o cadastro do paciente em seções (dados gerais, contato e endereço, observação), o acesso ao app e as etiquetas.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Só nome, nascimento, sexo e e-mail são obrigatórios; o resto completa o registro da primeira consulta. Depois, use "Salvar cadastro".',
            'Preencha o nome social só a pedido do paciente.',
            'Se o convite para o app vencer, use "Reenviar convite" em "Acesso ao app".',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'O CPF não aparece na lista nem no app. Se outro paciente do consultório já tiver o mesmo CPF, o link "Abrir o cadastro existente (abre em nova aba)" mostra o cadastro dele.',
            'A observação pode ir na cópia dos dados que o paciente pedir (LGPD). Para anotações só suas, use as notas privadas do atendimento.',
            'Paciente bloqueado por pedido de exclusão tem o cadastro só para consulta.',
          ],
        },
      ],
    },
    passos: [{ alvo: 'cadastro-paciente', titulo: 'Cadastro do paciente', texto: 'O cadastro fica em seções. Só nome, nascimento, sexo e e-mail são obrigatórios; o resto completa o registro da primeira consulta.' }],
  },
  {
    // Plano 27 (RNF-525): os modelos de questionário e o envio automático; antes do `prontuario` (a ordem decide)
    id: 'questionarios',
    versao: 1,
    padrao: /^\/painel\/questionarios(\/.+)?$/,
    titulo: 'Questionários pré-consulta',
    ajuda: {
      resumo: 'Perguntas que o paciente responde antes da consulta. Aqui ficam os seus questionários e o envio automático.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'O consultório já começa com o "Questionário pré-consulta", com 12 perguntas. Edite-o ou crie outro em "Novo questionário".',
            'O "Texto de abertura" aparece para o paciente no topo, antes das perguntas.',
            'Para o questionário sair sozinho antes das consultas, marque "Enviar sozinho" no cartão Envio automático, escolha o questionário, quando e a antecedência, e use "Salvar envio automático".',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Mudar ou arquivar um questionário não muda os envios já feitos: cada envio guarda as perguntas de quando saiu.',
            'Arquivar o questionário do envio automático desliga o envio automático.',
            'Os questionários não aparecem na escolha de modelo da aba Anamnese, e os modelos de anamnese não aparecem aqui.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'questionarios-novo', titulo: 'Novo questionário', texto: 'Crie um questionário com as perguntas que você quer ver antes da consulta. O "Texto de abertura" explica ao paciente por que você pede as respostas.' },
      { alvo: 'questionarios-automatico', titulo: 'Envio automático', texto: 'Com "Enviar sozinho" marcado, o questionário escolhido sai sozinho antes da primeira consulta ou de toda consulta, com 1 a 7 dias de antecedência.' },
    ],
  },
  {
    // Plano 27 (T7a, RNF-525): a biblioteca de metas e "Incluir sugestões"; antes do `prontuario` (a ordem decide)
    id: 'metas-modelos',
    versao: 1,
    padrao: /^\/painel\/metas(\/.+)?$/,
    titulo: 'Modelos de metas',
    ajuda: {
      resumo: 'Metas prontas do consultório para dar aos pacientes, como beber água ou dormir melhor.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Para começar rápido, use "Incluir sugestões": entram 6 metas prontas, que você pode editar ou arquivar. O botão some depois do primeiro modelo.',
            'Para criar a sua, use "Novo modelo": escreva a meta, o "Como fazer" (opcional), a categoria e, se quiser, o lembrete do app que combina com ela ("Sugerir lembrete").',
            'As sugestões são gerais: ajuste cada meta ao paciente antes de atribuir.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Mudar ou arquivar um modelo não muda as metas já dadas aos pacientes: cada meta é uma cópia do modelo.',
            'O modelo arquivado sai desta lista e da escolha de "Nova meta" na aba Plano alimentar do paciente.',
            'Não dá para ter dois modelos com o mesmo título (maiúsculas e minúsculas contam como iguais).',
            'O lembrete sugerido não é criado sozinho: quando o paciente ainda não tem um lembrete ligado desse tipo, a meta dele mostra um atalho para a seção "Lembretes no app".',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'metas-novo', titulo: 'Novo modelo', texto: 'Crie uma meta pronta com a categoria e, se quiser, o lembrete do app que combina com ela. Depois é só escolhê-la ao dar uma meta ao paciente.' },
      { alvo: 'metas-incluir-sugestoes', titulo: 'Incluir sugestões', texto: 'Inclui 6 metas prontas para começar. São sugestões gerais: ajuste cada meta ao paciente antes de atribuir. O botão some depois do primeiro modelo.' },
    ],
  },
  {
    // Plano 27 (T9b, RNF-525): o recordatório 24 h da aba Anamnese; antes do `prontuario` (a ordem decide)
    id: 'recordatorio',
    versao: 1,
    padrao: new RegExp(`^/painel/pacientes/${ID}/anamnese/recordatorios(/.*)?$`),
    titulo: 'Recordatório 24 h',
    ajuda: {
      resumo: 'O que o paciente comeu em um dia, registrado por você na consulta, com o cálculo de energia e nutrientes pronto.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Toque em "Novo recordatório" e escolha o "Dia relatado": normalmente, o dia anterior à consulta. Marque "Dia fora do comum" se não foi um dia típico.',
            'Em cada refeição, use "Incluir alimento" para buscar o alimento e informe a quantidade em gramas ou em medida caseira. Para o que não está na lista, use "Item sem cadastro": ele fica sem cálculo.',
            'O "Total do dia" muda enquanto você digita. Para ver os micronutrientes, toque em "Ver todos os nutrientes".',
            'Use "Salvar recordatório" para guardar. O recordatório não é salvo sozinho.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Os valores ficam guardados como estavam ao salvar: mudar um "Meu alimento" depois não muda um recordatório já salvo.',
            'A comparação mostra a meta do plano publicado e o último gasto energético; a linha some quando não há plano ou cálculo.',
            'O recordatório é só seu: o paciente não o vê no app, mas ele entra na cópia dos dados e no prontuário em PDF.',
            'Recordatório não é apagado: para corrigir, abra-o e salve de novo. O paciente arquivado também recebe recordatório; o bloqueado só pode ser consultado.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'recordatorio-incluir-refeicao', titulo: 'Incluir refeição', texto: 'Cada refeição tem o horário, o local e os alimentos. Inclua quantas o paciente relatar (até 12).' },
      { alvo: 'recordatorio-total', titulo: 'Total do dia', texto: 'Energia, proteína, carboidrato, lipídio e fibra do dia, com a comparação com a meta do plano e o gasto energético. Itens sem cadastro ficam fora da conta e são contados.' },
    ],
  },
  {
    // Plano 21 (AF-D54): antes do `prontuario`, que casa todas as abas (o primeiro que casa ganha); o `prontuario` fica na
    // versão 3. RASCUNHO para o revisor-interface e a Debby (AF-P5). Versão 2 (T11): o gasto energético (filtro Adulto/Atleta,
    // comparação das fórmulas); só acrescenta itens e passos. Versão 3 (fechamento, T12): fotos e anexos, "Comparar fotos", a
    // energia para o objetivo e o aviso de que o que ainda não foi conferido não aparece na tela. Versão 4 (13/12/2026): a P-08
    // ligou as fórmulas de gasto, as atividades e o teto; o item diz o que há e o que segue desligado (+1 sobre a main). Versão 5
    // (14/12/2026): a aba Composição (entrega 1 do relatório de composição corporal; +1 sobre a main).
    id: 'avaliacao-fisica',
    versao: 6, // 6 = relatório de composição corporal em PDF (Entrega 2, 14/12/2026; +1 sobre a 5 da Entrega 1, que sobe a main de 4 para 5)
    padrao: new RegExp(`^/painel/pacientes/${ID}/(antropometria|gasto-energetico|evolucao|composicao)(/.*)?$`),
    titulo: 'Avaliação física',
    ajuda: {
      resumo: 'Na aba Antropometria ficam as avaliações do paciente: as medidas, a fase da vida, as circunferências, os diâmetros e a composição corporal, com um método por avaliação.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Preencha "Medidas básicas" e abra só as seções que for usar. A fase da vida vem logo depois, porque decide o que a composição corporal aceita.',
            'Em "Composição corporal", escolha um método. O % de gordura aparece enquanto você digita, calculado do mesmo jeito que ao salvar.',
            'Clique em "Salvar avaliação". A avaliação entra na lista; "Abrir" mostra os detalhes.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Para corrigir uma avaliação, abra-a e use "Editar". O sistema pede a justificativa e guarda a versão anterior em "Versões anteriores", que só a equipe vê.',
            'Sem o sexo ou a data de nascimento no cadastro, o % de gordura não é calculado. Complete o Perfil do paciente.',
            'Na gestação, o sistema não calcula o % de gordura por dobras: escolha "Bioimpedância" ou "Nenhum".',
            'Em Gasto energético, a tabela "Comparação das fórmulas" mostra só as fórmulas liberadas. A fórmula que não se aplica mostra o motivo no lugar dos números. O que você digita na tela só vale depois de "Salvar cálculo": o servidor refaz a conta.',
            'O peso e a altura vêm da avaliação mais recente e podem ser editados; "(estimado)" some quando o valor muda. A massa livre de gordura vem sempre de uma avaliação do próprio paciente com composição corporal.',
            // Fechamento do Plano 21 (T12): PR 2 (fotos e anexos) e PR 3 (energia para o objetivo, itens ainda não conferidos)
            'Em "Fotos e anexos" cabem até 5 fotos (uma por posição) e até 5 anexos por avaliação, só para a equipe: nem o app do paciente nem a IA recebem esses arquivos. Antes de incluir foto, marque que o paciente concordou. "Comparar fotos" mostra duas avaliações lado a lado, só na tela, sem baixar nem imprimir.',
            'Em "Energia para o objetivo", informe o peso desejado e o prazo: o sistema mostra uma estimativa em kcal por dia, calculada a partir do gasto energético. É uma estimativa de cálculo, e a decisão sobre a meta continua sendo sua.',
            // Versão 4 (ligação da P-08, 13/12/2026): o que o gasto energético passou a trazer e o que segue fora da tela
            'Em Gasto energético, a tabela traz as fórmulas já conferidas: Harris-Benedict, Mifflin-St Jeor, FAO/OMS (1985 e 2001), Katch-McArdle, EER (IOM 2005 e NASEM 2023) e, na aba Atleta, Tinsley. O EER pede o "Nível de atividade" e já é o gasto total. Em "Atividades físicas", a lista fechada soma o exercício, e o fator de atividade vai até 1,40.',
            'Ainda não aparecem, por não terem sido conferidos pela equipe do NutriDeby: o "Fator de injúria", a regra de bolso, a fórmula de Schofield com peso e altura e algumas ferramentas e protocolos de composição.',
            // Versão 5 (14/12/2026): a aba Composição
            'A aba Composição mostra os valores da última avaliação com bioimpedância como foram digitados, sem classificação, e a diferença para a avaliação anterior e para a primeira, só entre avaliações do mesmo método e da mesma fase da vida. Os gráficos mostram a massa magra e a massa gorda ao longo do tempo. Sem avaliação com bioimpedância, a aba traz o link para registrar uma.',
            // Versão 6 (Entrega 2, 14/12/2026): o PDF de composição corporal, só para a nutricionista
            'Na avaliação, "Relatório de composição corporal" gera um PDF só para você (não vai ao app do paciente) com o resumo, o mapa de medidas e a evolução. "Incluir % de gordura" só existe com a opção "Mostrar % de gordura ao paciente" ligada no Perfil e marca. As variações só comparam avaliações do mesmo método e da mesma fase da vida, e os valores saem como digitados, sem classificação.',
            // Plano 21B (PR 4): a leitura do relatório da balança, sem subir a versão (LB-D31)
            ITEM_GUIA_LEITURA_BIA,
          ],
        },
      ],
    },
    passos: [
      { alvo: 'secoes-avaliacao', titulo: 'Seções da avaliação', texto: 'As medidas ficam em seções: abra só as que for usar. "Medidas básicas" já vem aberta, e a fase da vida vem logo depois, porque decide o que a composição corporal aceita.' },
      { alvo: 'metodo-avaliacao', titulo: 'Método', texto: 'Um método por avaliação: os resultados de métodos diferentes não se comparam. Os campos do método escolhido aparecem logo abaixo, com a prévia do % de gordura.' },
      { alvo: 'editar-avaliacao', titulo: 'Editar', texto: 'Corrija a avaliação com uma justificativa. A versão anterior fica guardada.' },
      { alvo: 'versoes-avaliacao', titulo: 'Versões anteriores', texto: 'Quem alterou, quando, a justificativa e o que mudou em cada versão.' },
      { alvo: 'filtro-gasto', titulo: 'Fórmulas por aba', texto: 'Em "Mostrar fórmulas para", escolha Adulto ou Atleta. A tabela muda na hora, sem perder o que você digitou; a fórmula marcada que sair da lista é desmarcada.' },
      { alvo: 'comparacao-formulas', titulo: 'Comparação das fórmulas', texto: 'As fórmulas lado a lado, com TMB, GET e a referência de cada uma. Marque "Usar" na fórmula que quer guardar e toque em "Salvar cálculo".' },
    ],
  },
  {
    id: 'prontuario',
    // D20 (Plano 10A): sem "documentos" e sem subir a versão — a aba só aparece com o consultório liberado; ela fica descrita no guia `documentos`.
    // Plano 11: o item da IA entra nas perguntas comuns sem subir a versão, pelo mesmo motivo (a IA depende da liberação; os passos não mudam).
    // Plano 14B-2: item da IA sem subir a versão (depende da liberação, como no Plano 11)
    // Plano 22 (T4, EP-D52): 4 = a aba Exames ganha "Adicionar do catálogo" e "Editar" (passo novo no "Passo a passo"); T5b
    // acrescenta o "Comparar" no mesmo passo, sem subir de novo (um +1 por PR que muda a tela)
    // Plano 23 (T9, T12): 5 = "Retorno previsto (opcional)" no atendimento e a seção "Consultas" do Início (passo a passo)
    versao: 5, // 4 = Plano 22 (acima); Plano 14A: a autorização de IA na aba Privacidade (item novo nas perguntas comuns); 3 = Plano 18: abas Início e Perfil
    // Plano 27 (T3): o padrão já cobre Anamnese › Questionários (`anamnese/questionarios`, `anamnese/questionarios/{envio}`);
    // os passos novos e a versão + 1 entram na Tarefa 10
    padrao: new RegExp(`^/painel/pacientes/${ID}(/.*)?$`),
    titulo: 'Prontuário',
    ajuda: {
      resumo: 'Tudo do paciente em abas: o Início reúne o que já foi feito, o Perfil guarda o cadastro, e as outras trazem anamnese, antropometria, gasto energético, atendimentos, exames, evolução, plano alimentar e privacidade.',
      secoes: [
        { titulo: 'Passo a passo', itens: ['No Início, veja o que já foi feito; no Perfil, confira o cadastro. Depois, comece pela anamnese (use um modelo para ganhar tempo).', 'Registre as medidas em Antropometria; a Evolução mostra os gráficos.', 'Ao registrar o atendimento, use "Retorno previsto (opcional)" para a data do retorno (ou em quantas semanas). Ela aparece na agenda com "Previsões de retorno" e na seção "Consultas" do Início, que traz as consultas do paciente.', 'Em Privacidade ficam a cópia dos dados e o pedido de exclusão do paciente.', 'Na aba Exames, "Adicionar do catálogo" monta as linhas com os exames do seu catálogo; copie a faixa impressa no laudo para ver a classificação. "Editar" corrige um exame já lançado e guarda a versão anterior, com a justificativa. Para ver a evolução entre datas, marque "Comparar" em 2 a 6 exames.'] },
        { titulo: 'Perguntas comuns', itens: ['Cada acesso ao prontuário fica registrado no "Histórico de acessos" (LGPD).', 'Paciente arquivado sai da agenda e dos conteúdos, mas o prontuário continua guardado.', 'Na aba Exames, "Ler valores com IA" lê o laudo anexado e mostra os valores para você conferir; só as linhas marcadas são salvas.', 'Em Privacidade, "Uso de IA" mostra se o paciente autorizou o uso de IA e os registros; o pedido vai por "Enviar pedido de autorização por e-mail" ou pelo "Registrar termo em papel" (imprimir pelo Chrome ou Edge, para sair o rodapé com o código e o número da página; o paciente assina; fotografar todas as páginas; ao salvar, digitar o código de referência do rodapé do papel; guardar o original na pasta do paciente e entregar uma via a ele).', 'Na aba Evolução, "Não mostrar peso no app" tira o peso e o IMC do app do paciente; o prontuário e a cópia dos dados não mudam.', '"Resumo do histórico (IA)": um resumo do prontuário antes da consulta, com cada frase ligada ao registro de onde veio. Só com a autorização do paciente; as notas privadas só vão se você marcar "Incluir notas privadas".'] },
      ],
    },
    passos: [
      { alvo: 'cabecalho-paciente', titulo: 'O paciente', texto: 'Nome, idade, situação e as medidas da última avaliação, com a data. O selo mostra se o paciente está arquivado ou bloqueado.' },
      { alvo: 'abas-prontuario', titulo: 'Abas do prontuário', texto: 'Início reúne o que já foi feito; Perfil guarda o cadastro. Cada parte do acompanhamento tem a sua aba.' },
    ],
  },
  {
    id: 'agenda',
    // Plano 23: 3 = a visão Mês (PR 2); 4 (T12) = locais, visões, filtros, legenda, impressão, Solicitações e Aniversariantes.
    // O tour mostra todos os passos em qualquer tela da agenda: o passo cujo alvo não está na tela abre no centro.
    versao: 5, // 5 = a tela nova (31/12/2026: barra única, filtros recolhidos, blocos na altura da duração); 2 = Plano 20: Realizada gera a cobrança
    padrao: /^\/painel\/agenda(\/(nova|pendencias|locais|solicitacoes|aniversariantes|consultas\/.+))?$/,
    titulo: 'Agenda',
    ajuda: {
      resumo: 'As consultas do dia, da semana e do mês, em cada local de atendimento, marcadas por você, pelo paciente no app ou pela sua página pública.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Use "Nova consulta" para marcar: escolha o paciente, o local e o horário; o paciente recebe a confirmação e os lembretes.',
            'Abra a consulta para remarcar, cancelar, registrar a presença ou iniciar o atendimento.',
            'Ao marcar "Realizada" (ou registrar o atendimento ligado à consulta), a cobrança é criada no Financeiro com o valor da consulta, se ele estiver configurado. A seção "Cobrança" da consulta mostra o valor e o recebimento.',
            'Consultas sem registro de presença aparecem em "Pendências".',
            'Troque entre "Dia", "Semana", "Mês" e "Lista". No Dia e na Semana, cada consulta ocupa a altura do tempo que dura; clique no dia para abrir só ele. Em "Filtros e data", escolha "Local" e "Paciente" e marque "Aniversários" ou "Previsões de retorno" para vê-los na agenda. A "Legenda" explica cada marca.',
            '"Imprimir ou salvar em PDF" abre o período da tela pronto para imprimir, com o local escolhido. A folha tem dados pessoais dos pacientes: guarde-a com cuidado.',
            'Em "Locais", cadastre os consultórios e as salas de videoconferência. O local arquivado sai da marcação, mas as consultas antigas continuam com ele.',
            'Se você ligar "Confirmar os pedidos antes de marcar" em Horários, aparece a aba "Solicitações": os pedidos feitos pelo app e pela página de agendamento esperam ali o seu "Aceitar" ou "Recusar".',
            'Em "Aniversariantes", veja quem faz aniversário no mês, use "Registrar autorização" quando o paciente autorizar e depois "Enviar mensagem" (por e-mail, às 9h do dia) ou "Abrir no WhatsApp".',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Os lembretes saem 24 h e 2 h antes, por e-mail, notificação no app e WhatsApp (se conectado e autorizado).',
            'Marcar "Faltou" não cria cobrança. Se a consulta já tinha uma, o aviso na tela diz o que fazer no Financeiro.',
            'O pedido sem resposta vence na antecedência mínima da consulta, e a pessoa recebe um e-mail avisando que o horário não foi confirmado. O motivo da recusa fica só com você.',
            'A mensagem de aniversário é um texto padrão do NutriDeby, enviado em seu nome, uma vez por ano. Só recebe o paciente ativo, maior de idade e com a autorização registrada.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'periodo-agenda', titulo: 'Dia, semana, mês ou lista', texto: 'Troque a visão e navegue entre os períodos. "Hoje" volta para o dia atual, e o resumo diz quantas consultas há no período; "Imprimir ou salvar em PDF" leva o período da tela para o papel.' },
      { alvo: 'nova-consulta', titulo: 'Nova consulta', texto: 'Escolha o paciente, o local (consultório ou videoconferência) e o horário. O horário respeita os seus horários de atendimento naquele local.' },
      // Plano 23 (T12): os alvos novos estão nas telas da agenda (filtros e legenda na Agenda; abas em todas; a fila, a lista e os locais nas próprias abas)
      { alvo: 'filtros-agenda', titulo: 'Filtros', texto: 'Abra "Filtros e data" para mostrar só um local ou um paciente e marque "Aniversários" ou "Previsões de retorno" para vê-los na agenda. Clique em "Filtrar". O botão passa a dizer o que está ligado, e "Limpar filtros" volta ao padrão.' },
      { alvo: 'legenda-agenda', titulo: 'Legenda', texto: 'Cada consulta diz em texto se é "Primeira consulta" ou "Retorno" e se falta registrar a presença. A cor só reforça.' },
      { alvo: 'abas-agenda', titulo: 'Abas da agenda', texto: 'Aniversariantes, Pendências, Horários e Locais ficam nas abas. Se você ligar "Confirmar os pedidos antes de marcar" em Horários, aparece também a aba "Solicitações".' },
      { alvo: 'fila-solicitacoes', titulo: 'Solicitações', texto: 'Se você ligar "Confirmar os pedidos antes de marcar" em Horários, os pedidos do app e da página de agendamento esperam aqui. "Aceitar" marca a consulta; "Recusar" avisa a pessoa por e-mail.' },
      { alvo: 'lista-aniversariantes', titulo: 'Aniversariantes', texto: 'Os aniversariantes do mês. Registre a autorização do paciente; com ela, "Enviar mensagem" manda o e-mail às 9h do dia do aniversário.' },
      { alvo: 'locais-agenda', titulo: 'Locais', texto: 'Cadastre os consultórios e as salas de videoconferência. Cada consulta e cada horário pertencem a um local.' },
      // Plano 20: sem alvo (não há `data-guia` na lista nem no "Realizada"): abre no centro em qualquer tela da agenda
      {
        titulo: 'Cobrança da consulta',
        texto: 'Quando você marca a consulta como "Realizada", a cobrança é criada sozinha no Financeiro, com o valor da consulta. Confira o valor e o recebimento na seção "Cobrança" da consulta. Sem o valor configurado, nada é criado.',
      },
    ],
  },
  {
    id: 'horarios',
    versao: 3, // Plano 23: 2 = o local de cada regra (PR 2); 3 (T12) = a confirmação dos pedidos e as perguntas comuns
    padrao: /^\/painel\/agenda\/horarios$/,
    titulo: 'Horários de atendimento',
    ajuda: {
      resumo: 'Os dias e horários em que os pacientes podem marcar consulta em cada local, os bloqueios (férias, feriados) e a confirmação dos pedidos.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Escolha o local e crie uma regra por dia da semana, com início, fim e duração.',
            'Num local presencial, marque "Também atender por videoconferência nestes horários" para oferecer os mesmos horários online.',
            'Use os bloqueios para tirar um período da agenda sem apagar as regras.',
            'Em "Pedidos de consulta", ligue "Confirmar os pedidos antes de marcar" para responder a cada pedido do app e da página de agendamento em "Solicitações" antes de a consulta ser marcada.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'O consultório tem até 60 horários; o horário de videoconferência criado junto conta como mais um.',
            'Com a confirmação ligada, o app e a página de agendamento só oferecem horários que dão pelo menos 12 horas para você responder.',
            'Desligar a confirmação não apaga os pedidos que já estão em "Solicitações": responda a eles normalmente.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'regras-horario', titulo: 'Regras', texto: 'Cada regra diz o local, o dia, o horário e a duração das consultas. Só os locais que aceitam agendamento aparecem para os pacientes.' },
      { alvo: 'pedidos-consulta', titulo: 'Pedidos de consulta', texto: 'Ligue "Confirmar os pedidos antes de marcar" para responder a cada pedido do app e da página de agendamento antes de a consulta ser marcada.' },
      { alvo: 'bloqueios-horario', titulo: 'Bloqueios', texto: 'Férias e feriados: o período bloqueado some da agenda dos pacientes.' },
    ],
  },
  {
    id: 'exames-recebidos',
    versao: 1,
    padrao: /^\/painel\/exames-recebidos(\/.*)?$/,
    titulo: 'Exames recebidos',
    ajuda: {
      resumo: 'Os exames que os pacientes enviaram pelo app ficam aqui até você conferir. Nada entra no prontuário sem você aceitar.',
      secoes: [
        {
          titulo: 'O que dá para fazer aqui',
          itens: [
            'Abrir um envio e conferir as páginas, como imagens.',
            'Aceitar: o exame entra na aba Exames do paciente, com o selo "Enviado pelo paciente". Com a IA ativa, dá para aceitar e já pedir a leitura dos valores.',
            'Recusar com um motivo: o arquivo é apagado na hora e o paciente vê o motivo no app.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'O recebimento é ligado em Configurações, em "Exames enviados pelos pacientes".',
            'Você recebe no máximo um e-mail a cada 6 horas avisando que há exames novos, sem nome de paciente nem de exame.',
            'Envios não revisados em 90 dias expiram: o arquivo é apagado e o paciente é avisado.',
          ],
        },
      ],
    },
    passos: [{ alvo: 'fila-exames', titulo: 'Exames dos pacientes', texto: 'Os mais antigos ficam no topo. Abra um envio para conferir as páginas e aceitar ou recusar.' }],
  },
  {
    id: 'duvidas',
    // Plano 25 (CH-D45): o título virou "Dúvidas da IA Nutri"; 2 no PR 3 (CH-D55: main + 1, uma subida por PR): "Responder na
    // conversa" (T9) e, da revisão CFN (CH-D82), com sinal de risco a resposta não tira a dúvida da fila; a dica "entre aspas"
    versao: 2,
    padrao: /^\/painel\/duvidas(\/.*)?$/,
    titulo: 'Dúvidas da IA Nutri',
    ajuda: {
      resumo: 'Aqui chegam as perguntas que os pacientes enviaram pela IA Nutri e as mensagens com sinal de risco, que ficam no topo. Abra a dúvida para ler e siga o protocolo nas de risco. Para responder por escrito, toque em "Responder na conversa": a resposta vai pela conversa por mensagens, fica no prontuário e a dúvida sai da fila (a com sinal de risco continua na fila). Se tratou a dúvida na consulta ou por outro canal, toque em "Marcar como vista": o paciente vê no app que a dúvida foi vista.',
      secoes: [
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Abrir uma dúvida fica registrado no "Histórico de acessos" do paciente.',
            'A mensagem com sinal de risco de um paciente que desativou a IA Nutri é mostrada uma vez e apagada ao abrir: anote o que for preciso antes de sair da página.',
            'A conversa inteira do paciente com a IA fica na aba "IA Nutri" da ficha dele.',
            '"Responder na conversa" aparece quando a conversa por mensagens com o paciente está liberada; sem ela, a dúvida mostra o link para liberar a conversa.',
            'Na resposta, retome entre aspas o que o paciente perguntou: o texto da dúvida não vai para a conversa.',
            'Na dúvida com sinal de risco, siga o protocolo: a resposta por mensagem não substitui o contato e não tira a dúvida da fila. Depois do contato, toque em "Marcar como vista" e registre no prontuário o que foi combinado.',
          ],
        },
      ],
    },
    passos: [{ alvo: 'fila-duvidas', titulo: 'Dúvidas da IA Nutri', texto: 'As mensagens com sinal de risco ficam no topo, depois as mais antigas. Abra a dúvida para ler e responda em "Responder na conversa" ou, depois de tratar de outro jeito, toque em "Marcar como vista".' }],
  },
  {
    id: 'mensagens',
    versao: 3, // Plano 25 (T6a): a caixa e a nova conversa; a T6b acrescenta os passos da conversa sem subir a versão; 2 na T10 (CH-D55): Recados; a rodada da T10 e a onda final do PR 3 (o anexo) não subiram (o guia ainda não estava na main); 3 na foto no balão (CH-D85, plano 25): a imagem pronta aparece na conversa e abre ampliada
    padrao: /^\/painel\/mensagens(\/.*)?$/,
    titulo: 'Mensagens',
    ajuda: {
      resumo: 'As conversas por mensagens com os pacientes. A caixa mostra quem escreveu, a conversa mais recente primeiro, e nunca o texto das mensagens: ele só aparece quando você abre a conversa.',
      secoes: [
        {
          titulo: 'O que dá para fazer aqui',
          itens: [
            'Ver as conversas e, em "Não lidas", só as que têm mensagem do paciente ainda não lida.',
            'Achar um paciente pelo nome em "Buscar paciente".',
            'Começar uma conversa em "Nova conversa": a lista mostra os pacientes ativos, e quem ainda não usa o app aparece com "Sem acesso ao app".',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'A conversa com mensagem que pode indicar risco fica no topo, com o selo "Sinal de risco", até você abrir a conversa.',
            'O número ao lado de "Mensagens", no menu, soma as conversas com mensagem não lida e as dúvidas abertas da IA Nutri.',
            'As dúvidas que a IA Nutri encaminha ficam na aba "Dúvidas da IA Nutri", que aparece quando a IA Nutri está ativa ou quando há dúvida aberta.',
            'Em "Recados", você manda o mesmo aviso do consultório (horários, feriados, mudanças) a todos os pacientes com app ou aos que têm certas etiquetas. Ele chega na conversa de cada um, com um aviso no celular, e a lista mostra quantos já leram ("Lido por").',
            'O recado é aviso, não campanha: nada de dado de saúde, nome de paciente, orientação de alimentação, preço, desconto, promoção, sorteio ou marca de produto. Depois de enviado, ele não pode ser apagado.',
            'O recado não libera a conversa: para conversar com o paciente, libere com o TCLE.',
            'Ao responder uma dúvida da IA Nutri pela conversa, a faixa "Respondendo à dúvida de {data}" fica acima do campo. A mensagem leva só a data da dúvida, não a pergunta: retome na resposta, entre aspas, o que o paciente perguntou.',
            // onda final do PR 3 (revisor-interface I1): o anexo, com os rótulos da tela (MSG_MENSAGENS.conversa.ajudaAnexo)
            'Para mandar uma imagem ou um PDF, toque em "Anexar arquivo" (JPG, PNG, HEIC ou PDF, até 10 MB); para trocar, "Remover anexo". Na conversa, a imagem aparece como "Imagem em processamento…" até ficar pronta e então a foto aparece dentro da mensagem: toque nela para ampliar (botões "Ampliar", "Reduzir" e "Ajustar à tela", ou dois toques; "Fechar" volta à conversa). O PDF abre em "Abrir". Receita, parecer e plano alimentar vão por Documentos, assinados, não por aqui.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'mensagens-abas', titulo: 'Seções de Mensagens', texto: '"Conversas" reúne as conversas com os pacientes. "Dúvidas da IA Nutri" aparece quando a IA Nutri está ativa ou quando há dúvida aberta. Em "Recados", você manda o mesmo aviso do consultório a vários pacientes.' },
      { alvo: 'mensagens-filtro', titulo: 'Filtro e busca', texto: 'Escolha "Todas" ou "Não lidas" e busque o paciente pelo nome.' },
      { alvo: 'mensagens-caixa', titulo: 'Conversas', texto: 'Cada linha mostra o paciente, quando chegou a última mensagem, de que tipo ela é e quantas não foram lidas. O texto só aparece ao abrir a conversa.' },
      { alvo: 'nova-conversa', titulo: 'Nova conversa', texto: 'Escolha o paciente para abrir a conversa com ele.' },
      // T6b: a conversa (mesma versão 1, CH-D55: o PR 2 ainda não foi a produção)
      // rodada da T6b (normas M2/M3, Res. CFN 760/2023, art. 9º, VI, X e parágrafo único)
      { alvo: 'liberar-conversa', titulo: 'Liberar a conversa', texto: 'A conversa por mensagens é atendimento a distância. Antes de liberar, explique as possibilidades, os limites e as fragilidades, colha o TCLE de telenutrição com o paciente (ou o responsável legal), envie a ele o comprovante e escolha como ele concordou: termo assinado ou aceite por escrito.' },
      { alvo: 'conversa-mensagens', titulo: 'A conversa', texto: 'As mensagens do paciente ficam à esquerda e as suas à direita, com a hora, o seu nome e o seu CRN. "Lida" aparece quando o paciente já viu; "Enviada", antes disso.' },
      // rodada da T10 (revisor-interface I4; CH-D82): a faixa da dúvida da IA Nutri, antes do campo
      { alvo: 'conversa-duvida', titulo: 'Responder a uma dúvida', texto: 'A faixa acima do campo mostra a data da dúvida, "Ver a pergunta" e "Cancelar resposta". Retome na resposta, entre aspas, o que o paciente perguntou. Ao enviar, a dúvida sai da fila; com sinal de risco, ela continua na fila até você tocar em "Marcar como vista".' },
      { alvo: 'conversa-campo', titulo: 'Escrever', texto: 'Escreva em "Mensagem" e toque em "Enviar". A tecla Enter só quebra a linha: nada é enviado sozinho. As mensagens ficam guardadas no prontuário.' },
      { alvo: 'pausar-conversa', titulo: 'Pausar', texto: 'Em "Pausar conversa", o paciente continua vendo as mensagens, mas não envia novas. Combine com o paciente como o acompanhamento continua. "Retomar conversa" volta ao normal, sem novo TCLE.' },
      // T10 (versão 2): Recados e Novo recado
      { alvo: 'recados-lista', titulo: 'Recados', texto: 'Na aba "Recados", cada recado enviado mostra a data, o começo do texto, para quem foi e "Lido por": quantos pacientes já abriram.' },
      { alvo: 'novo-recado', titulo: 'Novo recado', texto: 'Toque em "Novo recado" para mandar o mesmo aviso do consultório a vários pacientes, no app.' },
      { alvo: 'recado-para-quem', titulo: 'Para quem', texto: 'Escolha "Todos os pacientes com app" ou "Pacientes com as etiquetas" (aparece quando o consultório tem etiquetas) e marque as etiquetas (até 10). Quem não usa o app não recebe.' },
      { alvo: 'recado-revisar', titulo: 'Revisar e enviar', texto: 'Toque em "Revisar" para ver para quantos pacientes vai e o texto como eles veem. Confira e toque em "Enviar recado", ou em "Voltar e editar". Depois de enviado, o recado não pode ser apagado. Nada de preço, promoção ou orientação de alimentação.' },
      // revisão da T6a (M2): o passo da busca da nova conversa por último, dizendo a tela (o campo não está na caixa)
      { alvo: 'busca-nova-conversa', titulo: 'Escolher o paciente', texto: 'Na tela "Nova conversa", busque o paciente pelo nome. Quem ainda não usa o app aparece com "Sem acesso ao app".' },
    ],
  },
  {
    id: 'diarios',
    versao: 1,
    padrao: /^\/painel\/diarios(\/.*)?$/,
    titulo: 'Diários',
    ajuda: { resumo: 'O que os pacientes registram no app (refeição, texto e foto). Os não vistos aparecem primeiro.', secoes: [{ titulo: 'Passo a passo', itens: ['Abra um registro para ver a foto e comentar; o paciente recebe o aviso do comentário no app.'] }, { titulo: 'Perguntas comuns', itens: ['Um registro pode chegar só com "Comeu como no plano" ou "Comeu outra coisa": é a resposta do paciente à refeição do plano, com a refeição e o horário.'] }] },
    passos: [{ alvo: 'feed-diarios', titulo: 'Registros dos pacientes', texto: 'Os registros novos ficam no topo. Abrir um registro marca como visto.' }],
  },
  {
    id: 'conteudos',
    versao: 3, // PD-136: o item "Lâminas com a marca" (a 2 trouxe o item "Arte feita no Canva"; a 1 era o guia original)
    padrao: /^\/painel\/conteudos(\/.*)?$/,
    titulo: 'Conteúdos',
    ajuda: {
      resumo: 'Vídeos, receitas e orientações para os pacientes, com quem vê cada um e quantos já abriram.',
      secoes: [{ titulo: 'Passo a passo', itens: ['Escolha o tipo, preencha e salve como rascunho.', 'Em "Quem vê", escolha todos os pacientes, uma etiqueta ou pacientes específicos.', 'Clique em "Publicar"; marque "Avisar pacientes" para mandar a notificação.'] }, { titulo: 'Arte feita no Canva', itens: ['Feito no Canva? Baixe como PDF (para orientação) ou PNG/JPG (para a capa) e anexe em Arquivos, na tela do conteúdo.'] }, { titulo: 'Lâminas com a marca', itens: ['Em Conteúdos, "Criar lâmina com a marca" monta uma página em PDF com a marca do consultório a partir de modelos prontos. Escolha o modelo, edite os textos e gere: a lâmina vira um conteúdo em rascunho, para você escolher quem vê e publicar.', 'Use só orientações gerais: não escreva nome nem dados de um paciente na lâmina.'] }],
    },
    passos: [{ alvo: 'novo-conteudo', titulo: 'Novo conteúdo', texto: 'Vídeo (link do YouTube ou Vimeo), receita com o valor por porção ou orientação em texto e PDF.' }],
  },
  {
    id: 'alimentos',
    versao: 3, // Plano 19 (Tarefa 12): a USDA carregada (seed) no resumo e no passo; a 2 foi a das tabelas públicas por fonte e dos micros no "Meu alimento" (Tarefa 3)
    padrao: /^\/painel\/alimentos(\/.*)?$/,
    titulo: 'Alimentos',
    ajuda: {
      resumo: 'As tabelas públicas de composição (TACO e USDA, com o nome traduzido do inglês) e os alimentos que você cadastrar ("Meu alimento"), com as medidas caseiras.',
      secoes: [{ titulo: 'Perguntas comuns', itens: ['Alimento usado em algum plano ou receita não pode ser excluído.'] }],
    },
    passos: [{ alvo: 'busca-alimentos', titulo: 'Busca', texto: 'Procure pelo nome, em português ou em inglês; entre os que começam com o termo, os seus alimentos e os da TACO aparecem antes dos da USDA. No plano alimentar, a busca de alimentos tem o filtro "Fonte".' }],
  },
  {
    id: 'modelos',
    versao: 4, // 4 = BB-14: a Biblioteca NutriDeby no ar; Plano 29: "Imprimir em branco" no editor do modelo de anamnese (+1 sobre a main); 2 = Plano 14B: modelos sugeridos pela IA (a marca e a aprovação; quem já viu o tour, vê de novo)
    padrao: /^\/painel\/(planos\/modelos|planos\/biblioteca|anamnese\/modelos)(\/.*)?$/,
    titulo: 'Modelos',
    ajuda: {
      resumo: 'Modelos de plano alimentar e de anamnese para começar mais rápido. Usar um modelo copia o conteúdo; mudar o modelo depois não muda o que já foi criado.',
      secoes: [
        { titulo: 'Modelos sugeridos pela IA', itens: ['Modelos sugeridos pela IA chegam com a marca "Sugestão da IA — revise" e só podem ser usados com pacientes depois de "Aprovar modelo". O plano criado deles mostra o selo de IA ao paciente.'] },
        // BB-14: a versão subiu com a carga dos planos (até ali a biblioteca não aparecia)
        {
          titulo: 'Biblioteca NutriDeby',
          itens: [
            '"Modelos de plano" mostra as abas "Biblioteca NutriDeby" e "Meus modelos". Na biblioteca, busque ou filtre, abra "Ver prévia" e use "Copiar para meus modelos".',
            'A cópia vira um modelo seu: adapte como quiser. Mudar ou retirar o plano da biblioteca não altera a sua cópia.',
            'O plano de paciente criado dessa cópia leva o selo "Elaborado com apoio de IA e revisado pela nutricionista".',
          ],
        },
        // Plano 29 (US-603)
        { titulo: 'Ficha em branco', itens: ['No editor de um modelo de anamnese, "Imprimir em branco" abre "Formulários para imprimir" na linha do modelo, para gerar a ficha em PDF. Não aparece em sugestão da IA ainda não aprovada.'] },
      ],
    },
    passos: [
      { titulo: 'Modelos', texto: 'Crie um modelo na lista dos seus modelos (em "Modelos de plano", a aba "Meus modelos") ou salve um plano pronto como modelo pelo editor do plano.' },
      { titulo: 'Modelos sugeridos pela IA', texto: 'Modelos sugeridos pela IA chegam com a marca "Sugestão da IA — revise" e só podem ser usados com pacientes depois de "Aprovar modelo". O plano criado deles mostra o selo de IA ao paciente.' },
      // Plano 29 (US-603): o botão só existe no editor do modelo de anamnese; nas outras telas, o passo abre no centro, sem destaque
      { alvo: 'imprimir-em-branco', titulo: 'Imprimir em branco', texto: 'No editor de um modelo de anamnese, "Imprimir em branco" leva à ficha em PDF, com a sua marca e sem dado de paciente, para preencher à mão na consulta.' },
    ],
  },
  // Plano 26 (US-488, §6.2): a Equipe, antes do guia de Configurações (o padrão `configuracoes(/.*)?` engoliria a rota)
  {
    id: 'equipe',
    versao: 1,
    padrao: /^\/painel\/configuracoes\/equipe$/,
    titulo: 'Equipe',
    ajuda: {
      resumo: 'Convide a pessoa da recepção, dê ou tire a permissão do Financeiro e desative ou reative o acesso dela.',
      secoes: [
        {
          titulo: 'O que a recepção vê',
          itens: [
            'A recepção cuida da agenda e do cadastro dos pacientes. Ela não vê anamnese, medidas, exames, planos, documentos, notas do atendimento, a observação do cadastro nem nada da IA.',
            'Tudo o que ela cadastra ou altera, e cada cadastro que ela abre, fica no Histórico de acessos do paciente, com o nome dela.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'O consultório pode ter até 3 pessoas ativas na recepção. Quem foi desativado não conta.',
            'No primeiro acesso, a pessoa cria a senha, aceita o termo de confidencialidade e configura a verificação em duas etapas, que é obrigatória para a recepção.',
            'O convite vale por 72 horas. Se vencer antes de a pessoa criar a senha, reenvie o convite.',
            'A permissão do Financeiro vale a partir da próxima tela que a pessoa abrir. As configurações do Financeiro continuam só suas.',
            'Desativar encerra as sessões da pessoa na hora. O que ela fez continua no Histórico de acessos dos pacientes; reativar devolve o acesso com a mesma senha.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'convidar', titulo: 'Convidar', texto: 'Convide a pessoa da recepção. Ela cuida da agenda e do cadastro e não vê dados de saúde.' },
      { alvo: 'permissao-financeiro', titulo: 'Financeiro', texto: 'Marque se ela também cuida do Financeiro.' },
    ],
  },
  {
    id: 'configuracoes-mensagens',
    versao: 1, // Plano 25 (T6c): antes do genérico `configuracoes`, como /painel/agenda/horarios antes da agenda
    padrao: /^\/painel\/configuracoes\/mensagens$/,
    titulo: 'Atendimento por mensagens',
    ajuda: {
      resumo: 'O horário em que você atende por mensagens e o aviso por e-mail quando um paciente escreve. O horário só informa o paciente: ele pode escrever a qualquer hora, e a mensagem fica guardada.',
      secoes: [
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Com "Mostrar horário de atendimento aos pacientes" ligado, o app mostra o seu horário e, fora dele, avisa que a mensagem será lida quando você voltar ao atendimento por mensagens.',
            'Cada dia aceita até 3 faixas, sem sobrepor. Para atender até a meia-noite, escolha 24:00 em "Às".',
            'O aviso por e-mail chega no máximo a cada 2 horas, sem nome de paciente nem o texto da mensagem, e não sai fora do horário de mensagens.',
          ],
        },
      ],
    },
    passos: [
      // rodada da T6c: na ordem da tela; o "24:00" junto das faixas (o alvo próprio não existe sem faixa)
      { alvo: 'mensagens-horario', titulo: 'Mostrar o horário', texto: 'Ligue para o app mostrar ao paciente o seu horário de atendimento por mensagens. Desligado, as faixas ficam guardadas.' },
      { alvo: 'mensagens-aviso-email', titulo: 'Aviso por e-mail', texto: 'Com o aviso ligado, você recebe um e-mail quando chega mensagem de paciente, no máximo a cada 2 horas e sem o texto.' },
      { alvo: 'mensagens-faixas', titulo: 'Faixas por dia', texto: 'Em cada dia, toque em "Acrescentar faixa" e escolha "Das" e "Às", de 15 em 15 minutos. Até 3 faixas por dia, sem sobrepor. Para atender até a meia-noite, escolha 24:00 em "Às".' },
    ],
  },
  {
    // Plano 29 (T3): antes de `configuracoes` (o primeiro guia que casa vale). T4: o passo das Notas, na mesma versão (o guia
    // ainda não está na main).
    id: 'tarefas',
    versao: 1,
    padrao: /^\/painel\/tarefas(\/.*)?$/,
    titulo: 'Tarefas',
    ajuda: {
      resumo: 'O que você precisa fazer, com prazo, ligado ou não a um paciente. O número ao lado de Tarefas, no menu, conta as atrasadas e as de hoje.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Toque em "Nova tarefa", diga o que precisa ser feito e, se quiser, informe o prazo e o paciente.',
            'Quando terminar, toque em "Concluir": a tarefa vai para "Concluídas", de onde "Reabrir" a traz de volta.',
            'Para mudar ou excluir uma tarefa, abra-a pelo título.',
            'Na aba "Notas", toque em "Nova nota" para guardar anotações gerais do consultório (fornecedores, contas, ideias).',
            'Toque em "Fixar no topo" no cartão de uma nota para deixá-la sempre em primeiro. Dá para fixar até 10.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Não escreva dados de saúde no título nem nos detalhes: o título aparece nas listas e no menu. Para anotações clínicas, use o prontuário.',
            'O paciente não vê as tarefas. Se ele pedir os dados dele (LGPD), as tarefas ligadas a ele vão na cópia.',
            'Abrir uma tarefa ligada a um paciente fica registrado no "Histórico de acessos" dele.',
            'As tarefas de um paciente com pedido de exclusão saem das listas e do número do menu.',
            'As notas não ficam ligadas a paciente e o paciente não as vê. Para anotar algo sobre um paciente, use as notas privadas do atendimento.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'tarefas-filtros', titulo: 'Filtros', texto: '"Abertas" mostra primeiro as atrasadas e as de hoje. "Para hoje", "Atrasadas" e "Concluídas" separam o resto.' },
      { alvo: 'tarefas-nova', titulo: 'Nova tarefa', texto: 'Diga o que precisa ser feito, com prazo e paciente se quiser. Evite dados de saúde no título: ele aparece nas listas e no menu.' },
      { alvo: 'tarefas-lista', titulo: 'Concluir', texto: 'Toque em "Concluir" quando terminar. A tarefa vai para "Concluídas", de onde "Reabrir" a traz de volta.' },
      { alvo: 'tarefas-notas', titulo: 'Notas', texto: 'Em "Notas" ficam as anotações gerais do consultório, sem paciente. Sobre um paciente, use as notas privadas do atendimento.' },
    ],
  },
  {
    // Plano 29 (T7): antes de `configuracoes` (o padrão dele engole /painel/configuracoes/*; o primeiro guia que casa vale)
    id: 'formularios',
    versao: 1,
    padrao: /^\/painel\/configuracoes\/formularios$/,
    titulo: 'Formulários para imprimir',
    ajuda: {
      resumo: 'Fichas em branco com a sua marca, em PDF: a anamnese de cada modelo ativo e a folha de avaliação física. Elas não levam nenhum dado de paciente.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Toque em "Gerar PDF" na linha do formulário. Em alguns segundos, a linha mostra "Baixar PDF".',
            'Mudou o modelo, o nome, o nome profissional, o CRN, o logo ou a cor? A linha volta a "Gerar PDF": o PDF anterior não vale mais.',
            'No editor de um modelo de anamnese, "Imprimir em branco" abre esta tela na linha do modelo.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            // PROVISÓRIO (revisão de normas da T6): pendente do advogado (E-09 item 28) e do CRN-4
            'Guarde a ficha preenchida junto do prontuário: ela faz parte dele. Escanear não dispensa o papel.',
            'Modelos sugeridos pela IA só aparecem aqui depois de "Aprovar modelo". Modelos arquivados não aparecem.',
            'Se o PDF não puder ser gerado, a linha mostra "Tentar de novo". Sem espaço de armazenamento, fale com o suporte.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'formularios-anamnese', titulo: 'Anamnese', texto: 'Uma linha para cada modelo de anamnese ativo. Toque em "Gerar PDF" e, quando aparecer, em "Baixar PDF" para imprimir.' },
      { alvo: 'formularios-avaliacao', titulo: 'Avaliação física', texto: 'A folha com peso, altura, circunferências, dobras e observações, para anotar as medidas à mão.' },
      // PROVISÓRIO (revisão de normas da T6): pendente do advogado (E-09 item 28) e do CRN-4
      { titulo: 'Depois de preenchida', texto: 'Guarde a ficha preenchida junto do prontuário: ela faz parte dele. Escanear não dispensa o papel.' },
    ],
  },
  {
    // Plano 29 (T8b): antes de `configuracoes` (o `padrao` dele engole /painel/configuracoes/*, TN-D63)
    id: 'google-agenda',
    versao: 1,
    padrao: /^\/painel\/configuracoes\/google-agenda$/,
    titulo: 'Google Agenda',
    ajuda: {
      resumo: 'Envia os horários das consultas e dos bloqueios para uma agenda "NutriDebby — Consultas" na sua conta Google, em mão única: mudanças feitas no Google não voltam para o NutriDeby.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Toque em "Conectar com o Google" e autorize. O NutriDeby cria a agenda "NutriDebby — Consultas" e não vê os outros eventos do seu Google.',
            'Os horários dos últimos 30 dias até um ano à frente chegam em poucos minutos. "Enviar agora" pede o envio na hora.',
            'Para marcar, remarcar ou cancelar, use o NutriDeby: o Google só mostra o resultado.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Por padrão, os eventos aparecem como "Consulta", com horário e local, sem o nome do paciente.',
            'Em "Nome do paciente", você pode mostrar o primeiro nome e a inicial do sobrenome. Leia o aviso e avise seus pacientes antes de ligar; pedidos de consulta ainda não confirmados nunca levam o nome.',
            'O nome e o endereço dos seus locais de atendimento vão ao Google: não use nome de paciente neles.',
            'Se o Google recusar o acesso ou a agenda for apagada, o estado muda para "Precisa reconectar" e você recebe um e-mail; toque em "Conectar de novo".',
            '"Desconectar" apaga a agenda do Google. Se ela ainda aparecer depois de alguns minutos, apague-a pelo Google.',
            'Se a mesma conta Google estiver conectada em outro consultório, desconectar aqui também desliga a conexão de lá.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'google-conexao', titulo: 'Conexão', texto: 'Mostra a conta Google conectada, quem conectou, o último envio e o botão "Enviar agora".' },
      { alvo: 'google-nome', titulo: 'Nome do paciente', texto: 'Desligado por padrão. Ao ligar, o primeiro nome e a inicial do sobrenome vão para a sua conta Google; leia o aviso antes de confirmar.' },
    ],
  },
  {
    id: 'configuracoes',
    // 18 = Fechamento do Plano 26 (T12): o cartão "Equipe" (convidar a recepção) no resumo e no passo dos cartões (+1 sobre a main);
    // 17 = Plano 19 (seed USDA): a USDA no resumo do cartão "Alimentos" (+1 sobre a main, no rebase);
    // 16 = Plano 29 (T8b): o cartão "Google Agenda" (+1 sobre a main, no rebase);
    // 15 = Plano 19: a biblioteca do plano no resumo (cartões novos; +1 sobre a main, no rebase);
    // 14 = Plano 29: o cartão "Formulários para imprimir" (+1 sobre a main, no rebase);
    // 13 = Plano 28: o cartão "Site profissional" (+1 sobre a main, no rebase);
    // 12 = Plano 22 (T10b): o cartão "Prescrição" (só com os documentos liberados; +1 sobre a do Plano 25, no rebase);
    // 11 = Plano 25: o cartão "Atendimento por mensagens" e a fila "Dúvidas da IA Nutri" (+1 sobre a do Plano 23, no rebase);
    // 10 = Plano 23 (T12, AG-D55): o cartão "Locais de atendimento" (resumo, passo dos cartões e o endereço do Perfil);
    // 9 = Plano 22: o cartão "Exames"; 8 = Plano 15: o aditivo 1.2 e a IA Nutri (texto e passo novos); 7 = o aditivo 1.1 (Plano 14B-2);
    // 6 = os modelos sugeridos pela IA (Plano 14B-1)
    // 19 = PD-135: "Enviar pesquisa de satisfação (NPS)" (item novo em "Perguntas comuns" e passo novo)
    versao: 19,
    padrao: /^\/painel\/configuracoes(\/.*)?$/,
    titulo: 'Configurações',
    ajuda: {
      // Plano 22 (T12, Minor da T10b): o cartão "Prescrição" só aparece com os documentos liberados
      resumo: 'Perfil e marca, dados para documentos, horários, locais de atendimento, atendimento por mensagens, WhatsApp, alimentos (TACO, USDA e os seus), modelos, a biblioteca do plano (minhas refeições, listas de substituição e perfis de referência), site profissional, formulários para imprimir, segurança, equipe (convite e acessos da recepção), exames do consultório, prescrição (com os documentos liberados), Google Agenda e o tema do painel. As dúvidas da IA Nutri para pacientes chegam à fila "Dúvidas da IA Nutri", em Mensagens.',
      secoes: [
        {
          titulo: 'Perguntas comuns',
          itens: [
            'A cor da marca aparece no painel, no app do paciente e no PDF do plano.',
            'O tema (claro, escuro ou igual ao aparelho) fica salvo na sua conta.',
            // Plano 23 (AG-D7): o Perfil guarda só o endereço dos documentos; o link da videoconferência foi para os locais
            'O "Endereço profissional (documentos)" do Perfil vai no cabeçalho dos documentos assinados. O endereço e a sala de videoconferência de cada local ficam em "Locais de atendimento".',
            // PD-135 (RN-NPS-01): opt-in, desligado por padrão
            '"Enviar pesquisa de satisfação (NPS)" vem desligado. Ligado, um dia depois de cada consulta realizada o paciente com conta no app recebe uma pergunta de 0 a 10 (no máximo uma a cada 90 dias). As respostas ficam em Relatórios › Satisfação (NPS), só para você: a recepção não vê, nada é publicado no site e a IA não lê.',
          ],
        },
        {
          titulo: 'Dados para documentos',
          itens: [
            'Em "Perfil e marca", a seção "Dados para documentos" guarda o nome completo, o e-mail e o telefone que saem no carimbo das receitas e dos pareceres, junto com o CRN.',
            // Plano 22 (T9, §6.2): os dois tipos e o "desabilitado" (rascunho para a Debby e o revisor-interface)
            'A habilitação em Fitoterapia é uma declaração sua, com o registro no CRN; sem ela, a receita mostra desabilitados "Fitoterápico (forma farmacêutica ou fórmula magistral)" e "Fórmula magistral com vários compostos vegetais".',
            'Para assinar documentos, a verificação em duas etapas precisa estar ativa (cartão "Segurança").',
          ],
        },
        {
          titulo: 'Inteligência artificial (IA)',
          itens: [
            'A IA (leitura de laudos, resumo do histórico e rascunho de plano) só aparece depois que o suporte libera o seu consultório; para ativar, você aceita o aditivo de inteligência artificial.',
            'O aditivo está na versão 1.2, que inclui o resumo do histórico, o rascunho de plano alimentar e a IA Nutri para pacientes. Quem aceitou a versão 1.1 continua usando a leitura de laudos, o resumo, o rascunho e os modelos; só a IA Nutri pede o aceite da 1.2 ("Aceitar a versão atual").',
            'A IA só sugere: você confere cada valor antes de salvar. Nada entra no prontuário sem você marcar e salvar.',
            'Antes de usar a IA com um paciente, peça a autorização dele (aba Privacidade do paciente, "Uso de IA"): pelo app, pelo link do e-mail ou pelo termo em papel. Recusar ou retirar não muda nada no atendimento, e a retirada vale na hora.',
            'O uso do mês aparece em porcentagem do limite do consultório; com 80% você recebe um aviso, e em 100% a IA para até o dia 1º.',
            'Modelos sugeridos pela IA: cada área tem o seu cartão; ao gerar, a IA prepara 2 modelos de plano e 1 de anamnese com os alimentos da sua tabela, sem nenhum dado de paciente.',
            'IA Nutri para pacientes: ative em Configurações, libere paciente por paciente na ficha e acompanhe a fila "Dúvidas da IA Nutri".',
          ],
        },
      ],
    },
    passos: [
      // Plano 29: o cartão "Formulários para imprimir"; Plano 22: o cartão "Exames" (catálogo e modelos de solicitação); Plano 22 (T10b): o cartão "Prescrição" (só com os documentos liberados); Plano 23: o cartão "Locais de atendimento"; Plano 25: o cartão "Atendimento por mensagens"
      { alvo: 'cartoes-configuracoes', titulo: 'Tudo num lugar', texto: 'Cada cartão abre uma parte. "Exames": catálogo e modelos. "Locais de atendimento": onde atende. "Atendimento por mensagens": horário. "Equipe": a recepção. "Prescrição" (com os documentos liberados): itens e modelos. "Formulários para imprimir": fichas em branco. "Google Agenda": horários.' },
      { alvo: 'tema-form', titulo: 'Tema', texto: 'Claro, escuro ou igual ao aparelho.' },
      // PD-135 (RN-NPS-01): a pesquisa de satisfação, opt-in
      { alvo: 'nps-config', titulo: 'Pesquisa de satisfação (NPS)', texto: 'Ligue para o paciente com app receber, um dia depois da consulta, uma pergunta de 0 a 10 sobre o atendimento. As respostas ficam em Relatórios › Satisfação (NPS).' },
      { alvo: 'dados-documentos', titulo: 'Dados para documentos', texto: 'Em "Perfil e marca", a seção "Dados para documentos" guarda o nome completo, o e-mail e o telefone do carimbo das receitas e dos pareceres. Mudar depois não altera documento já preparado.' },
      // Plano 14B: a seção só aparece com a IA ativa no consultório; sem ela, o passo abre no centro, sem destaque (como o de cima)
      { alvo: 'modelos-ia', titulo: 'Modelos sugeridos pela IA', texto: 'Com a IA ativa, cada área tem o seu cartão: clique em "Gerar modelos" na área que quer e a IA prepara 2 modelos de plano e 1 de anamnese, sem nenhum dado de paciente. O cartão mostra quantos já foram aprovados e leva direto à revisão. Aprove cada modelo antes de usar com pacientes.' },
      // Plano 15: a subseção só aparece com a IA ativa no consultório (como a dos modelos)
      { alvo: 'ia-nutri-secao', titulo: 'IA Nutri para pacientes', texto: 'Com a IA ativa, a IA Nutri responde dúvidas dos pacientes sobre o plano publicado. Ative aqui, libere paciente por paciente na ficha e acompanhe a fila "Dúvidas da IA Nutri".' },
    ],
  },
  {
    id: 'whatsapp',
    versao: 1,
    padrao: /^\/painel\/whatsapp$/,
    titulo: 'WhatsApp',
    ajuda: {
      resumo: 'Conecte o número do consultório para os lembretes e confirmações saírem pelo WhatsApp.',
      secoes: [{ titulo: 'Perguntas comuns', itens: ['Sem WhatsApp, os lembretes continuam por e-mail e notificação no app.', 'Só recebem mensagem os pacientes que autorizaram.', 'Se o celular desconectar, o Início avisa e mostra como conectar de novo.'] }],
    },
    passos: [{ alvo: 'conectar-whatsapp', titulo: 'Conectar', texto: 'Leia o código QR com o WhatsApp do celular do consultório (Aparelhos conectados).' }],
  },
  {
    id: 'seguranca',
    versao: 1,
    // Plano 26 (RE-D42): só da nutricionista (o admin vê esta, como antes: AjudaSeguranca); a recepção tem a `recepcao-seguranca`
    padrao: /^\/conta\/seguranca$/,
    titulo: 'Segurança da conta',
    ajuda: {
      resumo: 'A verificação em duas etapas pede, além da senha, um código de 6 dígitos do aplicativo autenticador do celular. Ela é obrigatória para assinar documentos.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Instale um aplicativo autenticador no celular (Google Authenticator, Authy, 1Password…).',
            'Clique em "Ativar verificação em duas etapas" e confirme a sua senha.',
            'Leia o QR Code com o aplicativo e digite o código de 6 dígitos que ele mostra.',
            'Guarde os códigos de recuperação num lugar seguro: cada um funciona uma vez, se você perder o celular.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Ao enviar um documento assinado à mão (digitalizado), o sistema pede o código do aplicativo a cada envio.',
            'Depois de 5 códigos errados, espere 15 minutos para tentar de novo.',
            'Se o código não confere, confira se a hora do celular está automática.',
          ],
        },
      ],
    },
    passos: [{ alvo: 'ativar-2fa', titulo: 'Ativar', texto: 'Confirme a senha, leia o QR Code com o aplicativo autenticador e digite o código de 6 dígitos.' }],
  },
  {
    // Plano 19 (§4.6): as telas da biblioteca do plano; criado com os perfis de referência (Tarefa 5) e completado com
    // minhas refeições e listas de substituição nas tarefas seguintes. Passos sem alvo, como os de `modelos`
    id: 'biblioteca-do-plano',
    versao: 1,
    padrao: /^\/painel\/planos\/(refeicoes|listas|referencias)(\/.*)?$/,
    titulo: 'Biblioteca do plano',
    ajuda: {
      resumo: 'O que o consultório guarda para usar nos planos alimentares: minhas refeições, listas de substituição e perfis de referência. O paciente não vê a biblioteca: vê só o que fica no plano publicado.',
      secoes: [
        {
          titulo: 'Perfis de referência',
          itens: [
            'A plataforma não traz valores de referência prontos: cadastre as metas e os máximos de nutrientes que você usa, sempre com a fonte (ex.: DRI/IOM 2006, IN 75/2020 da ANVISA).',
            'No editor do plano, em Nutrientes do paciente, escolha o perfil e até 12 nutrientes para comparar o total do dia com a meta e o máximo.',
            'Alterar ou excluir um perfil não muda os planos publicados: cada um guarda a cópia do perfil do dia da publicação. Os rascunhos e modelos que usavam um perfil excluído ficam sem perfil.',
          ],
        },
        {
          titulo: 'Minhas refeições',
          itens: [
            'No editor do plano, "Salvar como minha refeição" guarda a refeição com o nome e o tipo que você escolher. A observação só vai junto se você marcar "Incluir a observação": confira o nome e os itens e retire dados do paciente antes de salvar.',
            '"Carregar minha refeição" põe a refeição no fim do plano, com os 7 dias, o horário salvo e os valores de hoje dos alimentos. Num plano em texto livre, os alimentos entram como texto.',
            'Em Minhas refeições você filtra pelo tipo, ajusta quantidades, nome, horário e observação, e exclui. Os planos em que a refeição já foi carregada não mudam.',
          ],
        },
        {
          titulo: 'Listas de substituição',
          itens: [
            'Monte grupos de alimentos que se trocam entre si (ex.: carboidratos, 1 porção), com a quantidade e a medida caseira de cada um. A energia de cada item aparece ao lado.',
            '"Sugerir equivalentes" abre a busca na aba Equivalentes com o primeiro item do grupo como referência: o alimento escolhido entra no grupo com a quantidade sugerida. Confira antes de usar.',
            'A orientação da lista aparece para o paciente no app quando a lista é ligada a um plano publicado. A plataforma não traz listas prontas.',
          ],
        },
      ],
    },
    passos: [
      { titulo: 'Perfis de referência', texto: 'Cadastre as metas e os máximos de nutrientes que você usa, com a fonte. A plataforma não traz valores prontos: os perfis são do seu consultório.' },
      { titulo: 'Minhas refeições', texto: 'Salve no editor do plano a refeição que você repete ("Salvar como minha refeição") e carregue-a em outros planos ("Carregar minha refeição"). A observação só vai junto se você marcar.' },
      { titulo: 'Listas de substituição', texto: 'Em "Nova lista", monte os grupos de alimentos que se trocam entre si. "Sugerir equivalentes" usa o primeiro item do grupo como referência.' },
    ],
  },
  {
    // Plano 22 (T3, US-370, US-376): rascunho para o revisor-interface e a Debby (PM-E12)
    id: 'exames-do-consultorio',
    versao: 1,
    padrao: /^\/painel\/exames(\/.*)?$/,
    titulo: 'Exames do consultório',
    ajuda: {
      resumo: 'O catálogo com os exames que você pede e lê, com as suas faixas e os modelos de nota, e os modelos de solicitação. As faixas e os modelos de nota são só seus; os exames de um modelo de solicitação aparecem na solicitação que o paciente recebe.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Comece por "Nomes de exames para começar": marque os que você usa e toque em "Adicionar ao catálogo". Só o nome e os outros nomes entram; nenhuma unidade, faixa ou valor de referência vem junto.',
            'Em "Novo exame", informe o nome, a unidade e os outros nomes (como o exame aparece em laudos diferentes).',
            'Para pedidos como Hemograma completo, preencha "Exames que compõem este": ao lançar o resultado, cada exame da lista vira uma linha.',
            'Em "Faixas do consultório", cadastre as faixas que você usa, sempre com a fonte. A categoria aparece ao lado do resultado, só no painel.',
            'Em "Modelos de solicitação", monte listas de exames para pedir ou lançar de uma vez.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Excluir um exame do catálogo não muda exames lançados, modelos nem documentos: todos guardam uma cópia do nome.',
            'Com faixas cadastradas, a unidade do exame não muda: remova as faixas antes de trocar a unidade.',
            'Os modelos de nota e os modelos de solicitação são do consultório: retire dados do paciente antes de salvar.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'secoes-exames', titulo: 'Catálogo e modelos', texto: 'O Catálogo guarda os exames do consultório; os Modelos de solicitação, listas de exames para pedir de uma vez.' },
      { alvo: 'nomes-para-comecar', titulo: 'Nomes para começar', texto: 'Marque os nomes que você usa e toque em "Adicionar ao catálogo". Só o nome entra; unidade e faixas são suas.' },
      { alvo: 'novo-exame-catalogo', titulo: 'Novo exame', texto: 'Nome, unidade e outros nomes. Para um painel, preencha "Exames que compõem este".' },
      { alvo: 'faixas-consultorio', titulo: 'Faixas do consultório', texto: 'Faixas que você define, com a fonte. Servem para mostrar uma categoria ao lado do resultado, só no painel.' },
      { alvo: 'modelos-nota', titulo: 'Modelos de nota', texto: 'Textos seus para quando o resultado está abaixo ou acima da referência. Escreva fatores a investigar e encaminhamentos; não afirme doença.' },
    ],
  },
  {
    // Plano 22 (T10b, US-379, RN-393, RN-394): rascunho para o revisor-interface e a Debby
    id: 'prescricao',
    versao: 1,
    padrao: /^\/painel\/prescricao(\/.*)?$/,
    titulo: 'Prescrição',
    ajuda: {
      resumo: 'Os itens salvos (suplementos e fitoterápicos) e os modelos de prescrição do consultório, para montar receitas mais rápido. A receita guarda uma cópia: mudar ou excluir um item salvo ou um modelo não muda as receitas já feitas.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Em "Novo item salvo", dê um nome e preencha o item como na receita. Também dá para salvar um item direto da receita, com "Salvar item".',
            'Os modelos de prescrição nascem da receita: monte os itens e as orientações e clique em "Salvar como modelo". Aqui você muda o nome, os itens e as orientações, ou exclui o modelo.',
            'Na receita, use "Adicionar item salvo" ou "Carregar modelo".',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'A justificativa de uso nunca vai para o modelo: ela é de cada paciente e fica no prontuário.',
            'Sem a habilitação em Fitoterapia, os fitoterápicos formulados ficam desabilitados, também nos itens salvos e nos modelos.',
            'Os itens salvos e os modelos são do consultório: retire dados do paciente antes de salvar.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'secoes-prescricao', titulo: 'Itens e modelos', texto: 'Suplementos e Fitoterápicos guardam os itens salvos; Modelos de prescrição, receitas prontas para começar.' },
      { alvo: 'novo-item-salvo', titulo: 'Novo item salvo', texto: 'Dê um nome e preencha o item como na receita. Na receita, "Adicionar item salvo" copia o item.' },
    ],
  },
  {
    // Plano 26 (PR 1, spec §6.2): só da nutricionista na v1; a v2 (PR 3, T11a) traz a recepção e a frase do local. Antes
    // do Financeiro, que continua o último da lista (as rotas não se cruzam). A impressão fica em SEM_AJUDA.
    id: 'relatorios',
    versao: 3, // 3 = PD-135: a aba "Satisfação (NPS)", só da nutricionista; 2 = Plano 26 (T11a, T11b): o filtro de local e a recepção; 1 = PR 1, só a nutricionista
    papeis: ['nutri', 'recepcao'],
    padrao: /^\/painel\/relatorios(\/(atendimentos|planos|agenda|financeiro|ranking|nps))?$/,
    titulo: 'Relatórios',
    ajuda: {
      resumo: 'Os números do consultório por período: pacientes, atendimentos, planos alimentares, agenda, financeiro e o ranking de pacientes. Nenhum prontuário é aberto para montar os relatórios.',
      secoes: [
        {
          titulo: 'O que dá para fazer aqui',
          itens: [
            'Escolha os meses em "De" e "Até" (até 12 meses) e clique em "Aplicar". Sem escolher, os relatórios mostram o mês atual e os 11 anteriores.',
            'Ao trocar de aba, o período escolhido continua o mesmo.',
            'Com mais de um local, o filtro "Local" mostra só as consultas daquele local; os planos alimentares não têm local.',
            'A recepção vê as abas Pacientes e Agenda e, com a permissão, Financeiro; as outras são da nutricionista.',
            'Use "Baixar CSV" para abrir os números numa planilha ou "Ver versão para imprimir" para imprimir ou salvar em PDF.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Pacientes anonimizados não entram nos números de pacientes; os novos pacientes de cada mês contam todos os cadastros feitos no mês.',
            'A taxa de faltas usa a mesma conta do Início.',
            'O Financeiro conta só os lançamentos recebidos ou pagos no mês, pela data do pagamento.',
            'O Ranking mostra nomes de pacientes: ao baixar o CSV ou imprimir o Ranking, cada paciente da lista registra "Exportou — Relatórios" no Histórico de acessos.',
            // PD-135 (RN-NPS-10 a RN-NPS-12): só da nutricionista; a recepção não vê a aba
            'A aba "Satisfação (NPS)" é só da nutricionista: mostra o NPS do período (promotores, notas 9 e 10, menos detratores, notas 0 a 6), a evolução por mês e cada resposta com o nome do paciente, a nota e o motivo. Cada abertura da lista fica registrada; baixar o CSV ou imprimir registra "Exportou — Relatórios" no Histórico de acessos de cada paciente da lista.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'abas-relatorios', titulo: 'Seções dos relatórios', texto: 'Cada aba mostra um assunto. Os números são do consultório inteiro, sem abrir nenhum prontuário.' },
      { alvo: 'filtro-periodo', titulo: 'Período', texto: 'Escolha até 12 meses. Com mais de um local, filtre por local.' },
      { alvo: 'exportar', titulo: 'Baixar ou imprimir', texto: 'Baixe em CSV para planilha ou imprima e salve em PDF.' },
    ],
  },
  // Plano 26 (RE-D42, RN-514, spec §6.2): os guias da recepção são próprios (`recepcao-*`, `papeis: ['recepcao']`), antes do
  // Financeiro, que continua o último da lista. O PR 2 traz o do Início; os de pacientes, cadastro, agenda e financeiro
  // chegam com as telas dela no PR 3. Nunca citam Configurações, Realizada, Iniciar atendimento, Ver bloqueados, etiqueta nem
  // arquivar (guarda em conteudo.test.ts): ela não tem essas telas nem esses botões.
  {
    id: 'recepcao-inicio',
    versao: 2, // Plano 28 (T10b): + o passo "Buscar" (a busca da recepção)
    papeis: ['recepcao'],
    padrao: /^\/painel$/,
    titulo: 'Início da recepção',
    ajuda: {
      resumo: 'O Início mostra o trabalho do dia na recepção: a agenda de hoje, as consultas com presença a registrar e o que os pacientes fizeram na agenda.',
      secoes: [
        {
          titulo: 'O que dá para fazer aqui',
          itens: [
            'Ver as consultas de hoje, com o horário, o paciente e a situação de cada uma.',
            'Achar as consultas que já passaram e continuam sem registro de presença.',
            'Acompanhar os pedidos de remarcação e as consultas marcadas ou canceladas pelos pacientes nos últimos 7 dias.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'A recepção registra a falta do paciente; o atendimento é registrado pela nutricionista.',
            'Os números do mês, como a taxa de faltas, ficam em Relatórios, na aba Agenda.',
            'Pedidos de pessoas ainda sem cadastro ficam com a nutricionista.',
          ],
        },
      ],
    },
    passos: [
      { titulo: 'Boas-vindas à recepção', texto: 'Um passeio rápido pelo painel da recepção. Você pode pular agora e rever depois no menu da sua conta.' },
      { alvo: 'menu', titulo: 'Menu do painel', texto: 'Início, Pacientes, Agenda e Relatórios ficam no topo. Com a permissão do Financeiro, o Financeiro aparece também.' },
      { alvo: 'busca', titulo: 'Buscar', texto: 'Ache pacientes e telas pelo nome. Com o teclado, Ctrl+K (ou Cmd+K no Mac) leva direto ao campo.' },
      { alvo: 'agenda-hoje', titulo: 'Agenda de hoje', texto: 'As consultas de hoje, com o horário, o paciente e a situação. Abra uma consulta para confirmar, remarcar ou cancelar.' },
      { alvo: 'presenca', titulo: 'Presença a registrar', texto: 'Consultas que já passaram e continuam sem registro de presença. A recepção marca a falta; o atendimento é registrado pela nutricionista.' },
      { alvo: 'tema', titulo: 'Claro ou escuro', texto: 'Este botão liga e desliga o modo escuro. A escolha fica salva na sua conta, em qualquer aparelho.' },
      { alvo: 'ajuda', titulo: 'Ajuda em cada tela', texto: 'Em qualquer tela, este botão explica o que dá para fazer ali e abre o manual.' },
      { alvo: 'conta', titulo: 'Sua conta', texto: 'Segurança, o manual, este tour e o Sair ficam aqui.' },
    ],
  },
  // Plano 26 (T9, RN-508, RN-515): a lista de pacientes e o cadastro da recepção. Sem Configurações, Realizada, Ver bloqueados,
  // etiqueta nem arquivar (guarda em conteudo.test.ts).
  {
    id: 'recepcao-pacientes',
    versao: 1,
    papeis: ['recepcao'],
    padrao: /^\/painel\/pacientes(\/novo)?$/,
    titulo: 'Pacientes (recepção)',
    ajuda: {
      resumo: 'A lista dos pacientes do consultório. A recepção cadastra, corrige os dados de contato e marca consulta; o prontuário é só da nutricionista.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Clique em "Novo paciente" e preencha nome, data de nascimento, sexo e e-mail. O convite para o app é enviado pela nutricionista.',
            'Use a busca para achar o paciente pelo nome ou pelo e-mail; as abas separam ativos e inativos.',
            'Clique no nome para abrir o cadastro. Em Ações, escolha "Abrir cadastro" ou "Marcar consulta".',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Para corrigir o e-mail de um paciente, peça à nutricionista.',
            'Pacientes que pediram a exclusão dos dados não aparecem aqui.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'novo-paciente', titulo: 'Novo paciente', texto: 'Comece cadastrando o paciente. Só nome, nascimento, sexo e e-mail são obrigatórios.' },
      { alvo: 'busca-pacientes', titulo: 'Busca', texto: 'Ache um paciente pelo nome ou pelo e-mail. As abas separam ativos e inativos.' },
      { alvo: 'acoes-paciente', titulo: 'Ações', texto: 'Em Ações você abre o cadastro do paciente ou marca uma consulta sem sair da lista.' },
      { alvo: 'cadastro-paciente', titulo: 'Cadastro do paciente', texto: 'O cadastro fica em seções. O e-mail só a nutricionista corrige.' },
    ],
  },
  {
    id: 'recepcao-cadastro',
    versao: 1,
    papeis: ['recepcao'],
    padrao: /^\/painel\/cadastro\/[^/]+(\/consultas)?$/,
    titulo: 'Cadastro do paciente (recepção)',
    ajuda: {
      resumo: 'O cadastro do paciente: dados de contato, documento e endereço. A aba Consultas lista as consultas dele.',
      secoes: [
        {
          titulo: 'O que dá para fazer aqui',
          itens: [
            'Corrigir nome, data de nascimento, sexo, telefone, documento e endereço, e clicar em "Salvar cadastro".',
            'Abrir a aba Consultas para ver as consultas do paciente e abrir cada uma na agenda.',
            'Clicar em "Marcar consulta" para marcar um horário para este paciente.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'O e-mail aparece só para leitura: para corrigi-lo, peça à nutricionista.',
            'O convite para o app é enviado pela nutricionista.',
            'Tudo o que você altera e cada cadastro que você abre fica no Histórico de acessos do paciente.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'abas-cadastro', titulo: 'Cadastro e Consultas', texto: 'O Cadastro tem os dados do paciente; Consultas lista as consultas dele.' },
      { alvo: 'cadastro-paciente', titulo: 'Dados do paciente', texto: 'Corrija os dados e clique em Salvar cadastro. O e-mail só a nutricionista corrige.' },
    ],
  },
  // Plano 26 (T10, RN-509): a agenda da recepção. Sem Horários, Locais, Aniversariantes, "Realizada" nem "Iniciar atendimento".
  {
    id: 'recepcao-agenda',
    versao: 2, // 2 = a tela nova (31/12/2026: filtros recolhidos)
    papeis: ['recepcao'],
    padrao: /^\/painel\/agenda(\/(nova|pendencias|solicitacoes|imprimir|consultas\/[^/]+))?$/,
    titulo: 'Agenda (recepção)',
    ajuda: {
      resumo: 'A agenda do consultório: marcar, remarcar e cancelar consultas, registrar a falta do paciente e responder os pedidos de consulta de quem já é paciente.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Clique em "Nova consulta", escolha o paciente, o local, o dia e a hora e confirme em "Marcar consulta". O paciente recebe o aviso.',
            'Abra uma consulta para remarcar em "Alterar data e hora" ou para cancelar. Cancelar avisa o paciente.',
            'Depois do horário, abra a consulta e use "Faltou" quando o paciente não veio. A recepção registra só a falta; o atendimento é registrado pela nutricionista.',
            'Em Solicitações, aceite ou recuse os pedidos de consulta de pacientes já cadastrados.',
            'Use "Ver versão para imprimir" para imprimir a agenda ou salvar em PDF.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Pedidos de pessoas ainda sem cadastro ficam com a nutricionista.',
            'Para ver os dados do paciente, abra o cadastro dele: na consulta, use "Abrir cadastro".',
            'O motivo de um cancelamento não aparece na recepção.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'nova-consulta', titulo: 'Nova consulta', texto: 'Marque uma consulta: escolha o paciente, o local, o dia e a hora. O paciente recebe o aviso.' },
      { alvo: 'periodo-agenda', titulo: 'Dia, semana, mês e lista', texto: 'Escolha como ver a agenda e navegue pelos períodos. A lista mostra as consultas com o dia.' },
      { alvo: 'filtros-agenda', titulo: 'Filtros', texto: 'Abra "Filtros e data" para mostrar só um local ou um paciente.' },
      { alvo: 'abas-agenda', titulo: 'Solicitações e pendências', texto: 'Responda os pedidos de consulta dos pacientes e veja as consultas sem registro de presença.' },
    ],
  },
  // Plano 26 (T11b, RN-506, RE-D61): o Financeiro da recepção (com a permissão). Sem Configurações, cobrança da consulta nem "Realizada".
  {
    id: 'recepcao-financeiro',
    versao: 1,
    papeis: ['recepcao'],
    padrao: /^\/painel\/financeiro(\/(lancamentos|pendencias|relatorios)(\/.*)?)?$/,
    titulo: 'Financeiro (recepção)',
    ajuda: {
      resumo: 'O caixa do consultório, com a permissão que a nutricionista deu: lançamentos, pagamentos pendentes dos pacientes e relatórios. Os ajustes do caixa e do valor da consulta são só da nutricionista.',
      secoes: [
        {
          titulo: 'O que dá para fazer aqui',
          itens: [
            'Lançar uma entrada ou uma saída em "Nova entrada" ou "Nova saída" e marcar como recebido ou pago quando o dinheiro entrar ou sair.',
            'Ver os pagamentos pendentes dos pacientes, um por paciente, e receber cada um.',
            'Baixar os lançamentos em CSV, em Relatórios.',
            'Não escreva informações de saúde na descrição dos lançamentos.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Se o Financeiro ainda não foi configurado, peça à nutricionista para configurar.',
            'Lançamento não se apaga: "Cancelar lançamento" tira o lançamento dos totais, e ele continua na lista, como Cancelado.',
            'Se a permissão do Financeiro for tirada, as telas voltam a "Sem permissão".',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'financeiro-secoes', titulo: 'Seções do Financeiro', texto: 'Resumo, Lançamentos, Pagamentos pendentes e Relatórios ficam nesta barra.' },
      { alvo: 'financeiro-cartoes', titulo: 'Resumo do mês', texto: 'O saldo atual, as entradas e as saídas do mês e os pagamentos pendentes dos pacientes.' },
      { alvo: 'financeiro-novo', titulo: 'Novo lançamento', texto: 'Informe valor, categoria e vencimento. Marque "Já foi recebido" (ou "Já foi pago") se o dinheiro já entrou ou saiu. Não escreva informações de saúde na descrição.' },
      { alvo: 'financeiro-pendentes', titulo: 'Pagamentos pendentes', texto: 'As cobranças que os pacientes ainda não pagaram, uma linha por paciente. Clique em "Ver" para receber cada uma.' },
    ],
  },
  // Plano 26 (RE-D20, RN-500, revisão da P26-08): a Segurança da conta da recepção, com o 2FA obrigatório e sem o que é da
  // nutricionista (assinatura de documentos). RASCUNHO, sem fonte na spec (§6.2): vai à tabela de textos do Plano 26 na T12.
  {
    id: 'recepcao-seguranca',
    versao: 1,
    papeis: ['recepcao'],
    padrao: /^\/conta\/seguranca$/,
    titulo: 'Segurança da conta (recepção)',
    ajuda: {
      resumo: 'A verificação em duas etapas pede, além da senha, um código de 6 dígitos do aplicativo autenticador do celular. Na recepção ela é obrigatória: o painel só abre depois de ativá-la.',
      secoes: [
        {
          titulo: 'Passo a passo',
          itens: [
            'Instale um aplicativo autenticador no celular (Google Authenticator, Authy, 1Password…).',
            'Clique em "Ativar verificação em duas etapas" e confirme a sua senha.',
            'Leia o QR Code com o aplicativo e digite o código de 6 dígitos que ele mostra.',
            'Guarde os códigos de recuperação num lugar seguro: cada um funciona uma vez, se você perder o celular.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'A cada entrada, depois da senha, o NutriDeby pede o código de 6 dígitos do aplicativo.',
            // code review do PR 2: a nutricionista não reinicia o 2FA — quem reinicia é o suporte (o admin, P09-02). RASCUNHO
            'Sem o celular, use um dos códigos de recuperação. Se não tiver mais nenhum, fale com a nutricionista para pedir ao suporte que reinicie a verificação.',
            'Depois de 5 códigos errados, espere 15 minutos para tentar de novo.',
            'Se o código não confere, confira se a hora do celular está automática.',
          ],
        },
      ],
    },
    passos: [{ alvo: 'ativar-2fa', titulo: 'Ativar', texto: 'Confirme a senha, leia o QR Code com o aplicativo autenticador e digite o código de 6 dígitos.' }],
  },
  {
    // Plano 28 (T8, spec §6.2 "Textos dos guias", rascunho v0.3 para o revisor-interface e a Debby, P-S4). ANTES do guia `site`:
    // `guiaDaRota` pega o primeiro que casa (`/painel/site/opinioes` não casa com o padrão do `site`, que é só o editor e a
    // prévia, mas a ordem fica explícita). Versão 1: o guia ainda não está na `main`.
    id: 'opinioes',
    versao: 1,
    padrao: /^\/painel\/site\/opinioes$/,
    titulo: 'Opiniões dos pacientes',
    ajuda: {
      resumo:
        'Os pacientes atendidos, maiores de idade e com o app, dão uma nota de 1 a 5 e, se quiserem, um comentário. Só vai para o site o que o paciente autorizar e você publicar.',
      secoes: [
        {
          titulo: 'Perguntas comuns',
          itens: [
            'O pedido e as opiniões no site começam desligados: ligue em "Configurações", no topo da tela.',
            'Você não edita nem apaga opinião: escolha "Publicar no site" ou "Não publicar".',
            'Opinião que fala de resultado, exame, medida, composição corporal ou diagnóstico não pode ir para o site.',
            'A média do site aparece com 5 opiniões ou mais e conta todas as notas, publicadas ou não.',
            'Se o paciente mudar a opinião, ela volta para "Novas" e sai do site até você ler de novo.',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'opinioes-config', titulo: 'Configurações', texto: 'Ligue o pedido de opinião no app e, se quiser, as opiniões no site. Leia o aviso antes de ligar o site.' },
      { alvo: 'opinioes-estatisticas', titulo: 'Média e notas', texto: 'A média e o total dos últimos 24 meses, com quantas opiniões há em cada nota.' },
      { alvo: 'opinioes-filtros', titulo: 'Filtros', texto: '"Novas" mostra o que você ainda não leu.' },
      { alvo: 'opinioes-lista', titulo: 'Publicar e responder', texto: 'Em cada opinião: "Publicar no site", "Não publicar" e "Responder". A resposta aparece no site, junto da opinião publicada, e no app do paciente.' },
    ],
  },
  {
    // Plano 28 (T5, spec §6.2 "Textos dos guias", rascunho v0.3 para o revisor-interface e a Debby, P-S4). Antes do Financeiro
    // (último da lista, Plano 20); o guia `opinioes` (T8, /painel/site/opinioes) entra ANTES deste, porque guiaDaRota pega o
    // primeiro que casa. O padrão inclui a prévia (spec §6.2), onde os alvos do editor não existem e os passos abrem no
    // centro (como no Financeiro): por isso nenhum passo diz "aqui"; os que só fazem sentido no editor dizem "no editor"
    // (revisão da T6b). Versão 1: o guia ainda não está na `main`.
    id: 'site',
    versao: 1,
    padrao: /^\/painel\/site(\/previa)?$/,
    titulo: 'Site profissional',
    ajuda: {
      resumo:
        'Monte a sua página de apresentação no seu endereço do NutriDeby: foto, apresentação, áreas de atuação, formação, contatos e redes. O agendamento continua na mesma página.',
      secoes: [
        {
          titulo: 'O que dá para fazer aqui',
          itens: [
            'Salvar o que escreveu sem publicar.',
            'Ver a prévia antes de publicar: ela mostra o que está salvo.',
            'Publicar o site (o que está no editor é salvo junto) e tirar do ar quando quiser.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'Para publicar, o Perfil precisa ter o CRN e o nome profissional.',
            'O Código de Ética não permite prometer resultado nem divulgar resultado de pacientes: o NutriDeby recusa textos como "10 kg" ou "garantido".',
            'Para se apresentar como "especialista", é preciso ter o título registrado no CRN; pós-graduação vai em "Formação".',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'site-situacao', titulo: 'Situação do site', texto: 'No topo do editor, você vê se o site está publicado e o endereço para divulgar.' },
      { alvo: 'site-foto', titulo: 'Sua foto', texto: 'Use uma foto sua. Não use foto de paciente nem imagem de antes e depois.' },
      { alvo: 'site-editor', titulo: 'Apresentação e áreas', texto: 'No editor, escreva a chamada, a apresentação, as áreas de atuação e a formação. Toque em "Salvar" para guardar.' },
      {
        alvo: 'site-publicar',
        titulo: 'Prévia e publicação',
        texto: '"Ver prévia" mostra o que está salvo. "Publicar site" salva e publica na mesma hora; "Tirar do ar" volta o endereço para a página de agendamento.',
      },
      { alvo: 'site-abas', titulo: 'Opiniões', texto: 'Na aba "Opiniões" você liga o pedido de opinião no app e decide o que vai para o site.' },
    ],
  },
  {
    // Plano 20: no FIM da lista (o Plano 18 insere guias antes de 'prontuario'). Textos finais do revisor-interface
    // (17/11/2026). O tour mostra todos os passos em qualquer tela do Financeiro: o passo cujo alvo não está na tela abre
    // no centro, e por isso o título dos passos de outras telas começa pelo nome da tela.
    id: 'financeiro',
    versao: 3, // 3 = fechamento do Plano 26 (T12): a permissão do Financeiro da recepção; 2 = Plano 23 (T11, T12): o filtro de local em Lançamentos, Relatórios e no CSV
    padrao: /^\/painel\/financeiro(\/.*)?$/,
    titulo: 'Financeiro',
    ajuda: {
      resumo: 'O caixa do consultório: o saldo, o que entrou e saiu no mês, os pagamentos pendentes dos pacientes e os relatórios. Só você vê, e a pessoa da recepção que você autorizar em Configurações, Equipe; nada é enviado ao paciente.',
      secoes: [
        {
          titulo: 'Para começar',
          itens: [
            'Em "Configurações", informe a data e o valor do saldo do caixa e o valor da sua consulta.',
            'Com o valor da consulta informado, cada consulta marcada como Realizada gera a cobrança sozinha, na categoria Consultas.',
            'Não escreva informações de saúde na descrição dos lançamentos.',
          ],
        },
        {
          titulo: 'Perguntas comuns',
          itens: [
            'O saldo atual soma ao saldo do caixa tudo o que foi recebido e pago a partir da data do saldo.',
            'Lançamento não se apaga: "Cancelar lançamento" tira o lançamento dos totais e do saldo, mas ele continua na lista, como Cancelado.',
            'Categoria com lançamentos não pode ser excluída: use "Arquivar" para que ela não apareça nos formulários.',
            'A categoria Consultas pode mudar de nome, mas não pode ser arquivada nem excluída.',
            'Um lançamento recebido ou pago conta no mês do pagamento; em aberto, no mês do vencimento.',
            'Se você incluir o nome dos pacientes no CSV, o download fica registrado no Histórico de acessos de cada paciente.',
            // Fechamento do Plano 26 (RE-D47, RE-D61): a permissão é da Equipe; Configurações do Financeiro e a cobrança da consulta seguem só da nutricionista
            'A recepção só abre o Financeiro se você marcar "Permitir acesso ao Controle Financeiro" em Configurações, Equipe. As configurações do Financeiro e a cobrança de cada consulta continuam só suas; tirar a permissão vale a partir da próxima tela que a pessoa abrir.',
            // Plano 23 (US-416, RN-437, AG-D79)
            'O filtro de local vale para os lançamentos ligados a uma consulta: "Sem local" reúne os outros. O saldo, o Resumo e o fluxo de caixa são do consultório inteiro. Os locais arquivados com lançamento aparecem em "Arquivados".',
          ],
        },
      ],
    },
    passos: [
      { alvo: 'financeiro-secoes', titulo: 'Seções do Financeiro', texto: 'Resumo, Lançamentos, Pagamentos pendentes, Relatórios e Configurações ficam nesta barra, em todas as telas do Financeiro.' },
      { alvo: 'financeiro-cartoes', titulo: 'Resumo do mês', texto: 'No Resumo: o saldo atual, as entradas e as saídas do mês e os pagamentos pendentes dos pacientes. Os cartões só aparecem depois que você configura o Financeiro.' },
      { alvo: 'financeiro-saldo', titulo: 'Configurações: saldo do caixa', texto: 'Em "Configurações", informe quanto havia no caixa numa data. O saldo atual soma a esse valor tudo o que foi recebido e pago a partir dela.' },
      { alvo: 'financeiro-valor-consulta', titulo: 'Configurações: valor da consulta', texto: 'Em "Configurações", o valor é sugerido em toda cobrança criada ao marcar a consulta como Realizada, e você pode mudá-lo em cada cobrança. Sem o valor, a consulta não gera cobrança.' },
      { alvo: 'financeiro-categorias', titulo: 'Configurações: categorias', texto: 'Crie, renomeie ou arquive as categorias das entradas e das saídas. A categoria Consultas é a das cobranças das consultas: pode mudar de nome, mas não pode ser arquivada.' },
      { alvo: 'financeiro-filtros', titulo: 'Lançamentos: filtros', texto: 'Escolha o mês, o tipo, a categoria, a situação, a forma de pagamento ou o local e clique em "Filtrar". "Sem local" mostra os lançamentos sem consulta. Os totais acima da lista seguem o filtro e não contam os cancelados.' },
      { alvo: 'financeiro-novo', titulo: 'Novo lançamento', texto: 'Informe valor, categoria e vencimento. Marque "Já foi recebido" (ou "Já foi pago") se o dinheiro já entrou ou saiu. Na entrada, você pode ligar o lançamento a um paciente. Não escreva informações de saúde na descrição.' },
      { alvo: 'financeiro-receber', titulo: 'Receber ou pagar', texto: 'Use "Marcar como recebido" (ou "Marcar como pago") e informe a data e a forma de pagamento. Foi engano? "Desfazer recebimento" volta o lançamento para em aberto.' },
      { alvo: 'financeiro-cancelar', titulo: 'Cancelar', texto: 'Lançamento não se apaga: "Cancelar lançamento" pede o motivo e não tem volta. Ele continua na lista, como Cancelado, e sai dos totais e do saldo.' },
      { alvo: 'financeiro-pendentes', titulo: 'Pagamentos pendentes', texto: 'As cobranças que os pacientes ainda não pagaram, uma linha por paciente, começando pela mais antiga. Clique em "Ver" para receber cada uma. Esta lista é só sua: nada é enviado ao paciente.' },
      { alvo: 'financeiro-relatorios', titulo: 'Relatórios', texto: 'O fluxo de caixa do ano, mês a mês, e as entradas e saídas dos últimos 12 meses, que dá para ver por local. Só entram os lançamentos recebidos ou pagos. Troque o ano em "Ano".' },
      { alvo: 'financeiro-csv', titulo: 'CSV para o contador', texto: 'Escolha o período (até 12 meses) e, se quiser, o "Local dos lançamentos", e clique em "Baixar CSV". Sem marcar "Incluir o nome dos pacientes", o arquivo sai sem os nomes e sem a descrição das entradas de pacientes.' },
    ],
  },
];

/** Plano 26 (RE-D42): sem `papeis`, o guia é só da nutricionista. */
export const PAPEIS_PADRAO: readonly PapelDoGuia[] = ['nutri'];
export const papeisDoGuia = (g: Guia): readonly PapelDoGuia[] => g.papeis ?? PAPEIS_PADRAO;
/**
 * Code review do PR 2 do Plano 26 (RE-D52): o guia de uma tela desligada fica fora do manual completo (o índice e as seções
 * de `/painel/ajuda`) até a tela ligar. O guia continua em GUIAS e em `guiaDaRota` (a tela desligada dá 404 antes do guia).
 */
const desligado = (g: Guia): boolean => g.id === 'equipe' && !EQUIPE_LIGADA;
/** Plano 26 (RE-D42): os guias que o papel vê, na ordem de GUIAS (o manual completo de `/painel/ajuda`), sem os de tela desligada. */
export const guiasDoPapel = (papel: PapelDoGuia): Guia[] => GUIAS.filter((g) => !desligado(g) && papeisDoGuia(g).includes(papel));

/**
 * O guia da tela: o primeiro da lista que casar com o caminho, entre os do papel (Plano 26, RE-D42). Todo chamador passa o
 * papel da sessão (guarda em conteudo.test.ts); o padrão `'nutri'` é só para os testes antigos, que leem os guias dela.
 */
export function guiaDaRota(caminho: string, papel: PapelDoGuia = 'nutri'): Guia | null {
  return GUIAS.find((g) => papeisDoGuia(g).includes(papel) && g.padrao.test(caminho)) ?? null;
}

/** Plano 26 (RE-D42): o tour que abre sozinho no primeiro acesso ao Início (e pelo `?tour=` do "Rever o tour"), por papel. */
export const ID_TOUR_DO_INICIO: Record<PapelDoGuia, string> = { nutri: ID_BOAS_VINDAS, recepcao: 'recepcao-inicio' };

export { precisaDoGuia } from './precisa-do-guia';
