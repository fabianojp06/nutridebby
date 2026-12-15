/**
 * PD-135 (spec docs/superpowers/specs/2026-12-15-nutridebby-nps-design.md): limites e textos da pesquisa de satisfação (NPS).
 * Puro, sem banco nem servidor: o formulário do paciente (componente cliente) e as telas leem daqui. Nenhum texto que sai do
 * app (e-mail, push) leva a nota, o motivo ou dado de saúde (RN-NPS-09).
 */

/** RN-NPS-02: a pesquisa sai ~24 h depois do fim da consulta `realizada`… */
export const HORAS_DEPOIS_DA_CONSULTA = 24;
/** …e só para consulta encerrada nos últimos 3 dias (o worker parado não manda pesquisa de consulta antiga). */
export const HORAS_JANELA_DA_CONSULTA = 72;
/** RN-NPS-03: no máximo uma pesquisa por paciente a cada 90 dias (também no gatilho nps_envios_regras). */
export const DIAS_ENTRE_PESQUISAS = 90;
/** RN-NPS-04: a pesquisa vale 14 dias (o gatilho grava expira_em = enviado_em + 14 dias). */
export const DIAS_DE_PRAZO = 14;
/** RN-NPS-02: só cria (e avisa) das 9h às 20h no fuso do consultório — o e-mail e o push não chegam de madrugada. */
export const HORARIO_DO_ENVIO = { inicio: 9, fim: 20 } as const;
/** RN-NPS-02: até 200 pesquisas por consultório e rodada (a próxima rodada continua). */
export const LOTE_POR_TENANT = 200;
/** RN-NPS-06: o motivo tem até 500 caracteres (como o CHECK nps_envios_motivo_tamanho). */
export const MOTIVO_MAX = 500;
/** As notas de 0 a 10, na ordem dos botões. */
export const NOTAS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
/** RN-NPS-10: abaixo de 5 respostas no período, a nota NPS aparece com a ressalva "poucas respostas". */
export const POUCAS_RESPOSTAS = 5;
/** RN-NPS-10: a lista de respostas do relatório mostra até 500 (as mais recentes); o resumo conta todas. */
export const LISTA_LIMITE = 500;

/** A tela do paciente (detalhe do portal). */
export const TELA_DA_PESQUISA = '/p/pesquisa';
/** A seção dos Relatórios. */
export const ROTA_DO_RELATORIO = '/painel/relatorios/nps';

export const MSG_NPS = {
  /** Portal (paciente). */
  paciente: {
    tituloDaPagina: 'Pesquisa de satisfação',
    card: {
      titulo: 'Pesquisa de satisfação',
      texto: (vence: string) => `Conte como foi o seu atendimento. Responde em um minuto, até ${vence}.`,
      responder: 'Responder',
    },
    pergunta: (quem: string) => `De 0 a 10, quanto você recomendaria o atendimento de ${quem} a um amigo?`,
    escala: { minimo: '0 = nada provável', maximo: '10 = com certeza' },
    nomeDaNota: (n: number) => `Nota ${n} de 10`,
    motivo: 'Quer contar o motivo da sua nota? (opcional)',
    contador: (n: number) => `${n} de 500`,
    identificada: 'Sua resposta é vista pela sua nutricionista, com o seu nome. Ela não é publicada em lugar nenhum.',
    enviar: 'Enviar',
    agoraNao: 'Agora não',
    enviando: 'Enviando…',
    escolhaNota: 'Escolha uma nota de 0 a 10.',
    motivoLongo: 'Use no máximo 500 caracteres.',
    obrigado: 'Obrigado! Sua resposta foi enviada à sua nutricionista.',
    dispensada: 'Tudo bem. Esta pesquisa não aparece mais.',
    fechada: 'Esta pesquisa não está mais aberta.',
    nenhuma: 'Você não tem pesquisa de satisfação para responder agora.',
    falhou: 'Não foi possível enviar. Confira a internet e tente de novo.',
    voltar: 'Hoje',
  },
  /** Configurações (nutricionista). */
  configuracao: {
    titulo: 'Pesquisa de satisfação (NPS)',
    rotulo: 'Enviar pesquisa de satisfação (NPS)',
    explicacao:
      'Um dia depois de cada consulta realizada, o paciente com conta no app recebe uma pergunta: de 0 a 10, quanto recomendaria o seu atendimento. No máximo uma vez a cada 90 dias por paciente; vale por 14 dias. As respostas ficam em Relatórios › Satisfação (NPS), só para você: a recepção não vê, nada é publicado e a IA não lê.',
    salvar: 'Salvar',
    salva: 'Configuração da pesquisa de satisfação salva.',
  },
  /** Relatórios › Satisfação (NPS) (nutricionista). */
  relatorio: {
    aba: 'Satisfação (NPS)',
    titulo: 'Satisfação dos pacientes (NPS)',
    blocos: { nota: 'Nota NPS do período', porMes: 'NPS por mês', respostas: 'Respostas' },
    nps: (n: number | null) => (n === null ? 'NPS: sem respostas no período' : `NPS ${n > 0 ? `+${n}` : n}`),
    poucas: (n: number) => `Poucas respostas (${n} ${n === 1 ? 'resposta' : 'respostas'}): cada uma muda muito a nota. Leia junto com as respostas abaixo.`,
    explicacao: 'NPS = promotores (notas 9 e 10) menos detratores (0 a 6), em porcentagem das respostas. Vai de −100 a +100.',
    linhas: {
      respostas: 'Respostas',
      promotores: 'Promotores (9 e 10)',
      neutros: 'Neutros (7 e 8)',
      detratores: 'Detratores (0 a 6)',
      enviadas: 'Pesquisas enviadas',
      dispensadas: 'Dispensadas ("Agora não")',
      expiradas: 'Vencidas sem resposta',
    },
    colunas: {
      mes: 'Mês',
      respostas: 'Respostas',
      promotores: 'Promotores',
      neutros: 'Neutros',
      detratores: 'Detratores',
      nps: 'NPS',
      paciente: 'Paciente',
      pacienteRegistro: 'Paciente (nome de registro)',
      data: 'Data',
      nota: 'Nota',
      motivo: 'Motivo',
      percentual: 'Percentual',
      quantidade: 'Quantidade',
    },
    semMotivo: '—',
    semRespostas: 'Nenhuma resposta neste período.',
    anonimizado: 'Paciente anonimizado',
    aviso:
      "Lista com nomes de pacientes e o que escreveram. Cada abertura desta lista fica registrada no consultório; baixar o CSV ou imprimir registra 'Exportou — Relatórios' no Histórico de acessos de cada paciente da lista. A recepção não vê esta aba.",
    limitada: (n: number) => `Mostrando as ${n} respostas mais recentes do período. O resumo e o NPS por mês contam todas.`,
    notas: {
      periodo: 'As respostas contam no mês em que o paciente respondeu; as enviadas, no mês do envio.',
      semLocal: 'O filtro de local não se aplica à pesquisa de satisfação.',
      separada: 'Estas respostas são só suas: não aparecem no site nem nas opiniões publicadas.',
    },
  },
  /** E-mail ao paciente (RN-NPS-09): neutro, sem dado de saúde. */
  email: {
    assunto: 'Como foi o seu atendimento?',
    corpo: (nome: string, consultorio: string) =>
      `Olá, ${nome}! ${consultorio} quer saber como foi o seu atendimento. É uma pergunta só, no app, e a resposta é vista pela sua nutricionista.`,
    botao: 'Responder no app',
    validade: 'A pesquisa fica aberta por 14 dias. Se preferir não responder, é só ignorar este e-mail.',
  },
  /** Push neutro (RN-NPS-09): nem nota nem consulta. */
  push: 'Conte como foi o seu atendimento: uma pergunta rápida no app.',
  /** Histórico de acessos. */
  entidade: 'Pesquisa de satisfação (NPS)',
} as const;
