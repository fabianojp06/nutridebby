import { sql, type SQL } from 'drizzle-orm';
import type { EnvioAutomatico, PatientRow } from '@/db/schema/pacientes';

/**
 * Plano 27 (spec §6.2, US-520 a US-522, RN-524, RN-539): textos e limites dos modelos de questionário, do envio automático,
 * do envio ao paciente e do bloco da consulta, e o filtro do envio aberto (`ENVIO_VISIVEL`). Sem import de servidor (o
 * editor e o cartão do envio automático são componentes cliente): o `import type` some na compilação e o `sql` do
 * drizzle-orm é só o montador de SQL, sem banco.
 */
export const NOME_QUESTIONARIO_PADRAO = 'Questionário pré-consulta';
/** RN-521: o texto de abertura tem de 1 a 600 caracteres (vazio = sem abertura). */
export const INTRODUCAO_MAX = 600;
/** RN-532: a antecedência do envio automático, em dias. */
export const DIAS_ENVIO_AUTO = { min: 1, max: 7 } as const;

const dias = (n: number) => (n === 1 ? '1 dia antes' : `${n} dias antes`);

export const MSG_QUESTIONARIO = {
  // Configurações e lista (§6.2)
  titulo: 'Questionários pré-consulta',
  cartaoConfiguracoes: 'Perguntas que o paciente responde antes da consulta.',
  novo: 'Novo questionário',
  padrao: 'Padrão',
  perguntas: (n: number) => `${n} ${n === 1 ? 'pergunta' : 'perguntas'}`,
  vazio: 'Nenhum questionário. Toque em Novo questionário para criar o primeiro.',
  salvo: 'Questionário salvo.',
  // US-520 "Arquivar": o modelo comum não tem texto na §6.2; a frase vem do cenário (os envios guardam o snapshot), como a
  // do editor de anamnese ("As anamneses já preenchidas continuam com as perguntas de quando foram respondidas.")
  snapshot: 'Os envios já feitos continuam com as perguntas de quando foram enviados.',
  confirmarArquivar: 'Arquivar este questionário? Os envios já feitos continuam com as perguntas de quando foram enviados.',
  confirmarArquivarAutomatico: 'Arquivar este questionário? O envio automático será desligado.',
  // Editor (§6.2, US-520)
  novoTitulo: 'Novo questionário',
  editarTitulo: 'Editar questionário',
  nomeRotulo: 'Nome do questionário',
  salvar: 'Salvar questionário',
  nome: 'Informe o nome do questionário',
  naoEncontrado: 'Questionário não encontrado.',
  introducaoRotulo: 'Texto de abertura',
  introducaoDica: 'Aparece no topo, antes das perguntas. Ex.: por que você pede as respostas.',
  introducaoLonga: 'Use no máximo 600 caracteres',
  // Envio automático (§6.2, US-522, RN-532)
  automatico: {
    titulo: 'Envio automático',
    enviarSozinho: 'Enviar sozinho',
    ligado: 'Ligado',
    desligado: 'Desligado',
    questionario: 'Questionário',
    quando: 'Quando',
    opcoes: { primeira: 'Só antes da primeira consulta', todas: 'Antes de toda consulta' } satisfies Record<EnvioAutomatico, string>,
    antecedencia: 'Antecedência',
    dias,
    salvar: 'Salvar envio automático',
    salvo: 'Envio automático salvo.',
    escolhaQuestionario: 'Escolha o questionário',
    escolhaOpcao: 'Escolha uma opção',
    escolhaDias: 'Escolha de 1 a 7 dias',
    estado: (cfg: { quando: EnvioAutomatico; dias: number } | null) =>
      cfg ? `Envio automático ligado: ${dias(cfg.dias)} ${cfg.quando === 'primeira' ? 'da primeira consulta' : 'de toda consulta'}.` : 'Envio automático desligado.',
  },
} as const;

/** RN-524: sem consulta, o envio vale 14 dias. */
export const DIAS_SEM_CONSULTA = 14;

/**
 * Plano 27, Tarefa 3 (spec §6.2): envio manual pela ficha e pela consulta, lista e respostas no painel, avisos (e-mail e
 * push) e o bloco "Questionário pré-consulta" da consulta (RN-523 a RN-526, RN-539, RN-559). Nenhum texto que sai do app
 * (e-mail, push) leva o nome do modelo nem as perguntas (CS-521, RN-551).
 */
export const MSG_ENVIO = {
  nav: { rotulo: 'Seções da anamnese', anamneses: 'Anamneses', questionarios: 'Questionários', recordatorios: 'Recordatórios' },
  voltar: 'Voltar para Anamnese',
  titulo: 'Questionários',
  enviarTitulo: 'Enviar questionário',
  questionario: 'Questionário',
  consulta: 'Consulta',
  semConsulta: 'Sem consulta ligada',
  dataHora: (data: string, hora: string) => `${data} às ${hora}`,
  botao: 'Enviar questionário',
  caption: 'Questionários enviados',
  colunas: { questionario: 'Questionário', consulta: 'Consulta', enviadoEm: 'Enviado em', situacao: 'Situação' },
  situacao: {
    enviado: (data: string, hora: string) => `Aguardando resposta · vence em ${data} às ${hora}`,
    respondido: (data: string) => `Respondido em ${data}`,
    expirado: 'Vencido',
    cancelado: 'Cancelado',
  },
  automatico: 'Automático',
  vazio: 'Nenhum questionário enviado.',
  arquivado: 'Paciente arquivado: reative o cadastro para enviar questionários.',
  bloqueado: 'Paciente bloqueado: só consulta.',
  semEmail: 'Cadastre o e-mail do paciente para enviar questionários.',
  semModelos: 'Nenhum questionário ativo. Crie um em Configurações › Questionários pré-consulta.',
  enviado: (primeiroNome: string) => `Questionário enviado. ${primeiroNome} recebe o link por e-mail e, se usar o app, um aviso no celular.`,
  cancelado: 'Envio cancelado.',
  modeloNaoEncontrado: 'Modelo de questionário não encontrado.',
  consultaJaTem: 'Esta consulta já tem questionário.',
  consultaInvalida: 'Escolha uma consulta futura deste paciente.',
  jaRespondido: 'Este envio já foi respondido.',
  // fora da §6.2: o cancelamento ou o reenvio de um envio que já não está aguardando (corrida rara; o botão só aparece no
  // estado certo) — a mesma frase que o paciente vê no envio fechado (RN-527)
  naoAberto: 'Este questionário não está mais aberto.',
  respostas: {
    respondidoPor: (data: string, hora: string, via: 'app' | 'link') => `Respondido pelo paciente em ${data} às ${hora} · ${via === 'app' ? 'pelo app' : 'pelo link do e-mail'}`,
    semResposta: 'Sem resposta',
    copiar: 'Copiar para uma anamnese',
    copiado: (data: string) => `Copiado para a anamnese de ${data}`,
    cancelar: 'Cancelar envio',
    confirmarCancelar: 'Cancelar este envio? O link deixa de funcionar.',
    reenviar: 'Reenviar',
    imutavel: 'Respostas enviadas pelo paciente. Não podem ser alteradas; para corrigir ou completar, copie para uma anamnese.',
    dicaEmail: 'Corrigiu o e-mail do paciente? Cancele este envio e reenvie: o link antigo deixa de valer.',
  },
  // RN-531 (§6.2 "Anamnese copiada", Tarefa 6): a cópia para uma anamnese e a nota SIC (Res. CFN 594/2017, art. 3º, III)
  copia: {
    faixa: (data: string) => `Veio do questionário de ${data}. Confira e complete antes de salvar.`,
    notaSic: (data: string) => `Contém respostas do questionário respondido pelo paciente em ${data} (SIC — segundo informações coletadas).`,
    // o nome da anamnese copiada é o do snapshot do envio com este sufixo
    sufixoNome: ' (questionário)',
  },
  // RN-553 (§6.2): a seção do prontuario.pdf — só os respondidos
  pdf: {
    secao: 'Questionários pré-consulta — informações dadas pelo paciente (SIC)',
    nenhum: 'Nenhum.',
    via: { app: 'pelo app', link: 'pelo link do e-mail' },
  },
  // RN-539: o bloco da página da consulta
  bloco: {
    titulo: 'Questionário pré-consulta',
    nenhum: 'Nenhum questionário enviado.',
    aguardando: (data: string) => `Aguardando resposta · enviado em ${data}`,
    respondido: (data: string) => `Respondido em ${data}`,
    vencido: 'Vencido',
    cancelado: 'Cancelado',
    verRespostas: 'Ver respostas',
    respondidoParaConsulta: (data: string) => `Respondido para a consulta de ${data}`,
  },
  // RN-526 (§6.2): e-mail neutro — nem o nome do modelo, nem as perguntas
  email: {
    assunto: 'Questionário antes da sua consulta',
    comConsulta: (nome: string, consultorio: string, data: string, hora: string) =>
      `Olá, ${nome}. ${consultorio} pediu que você responda algumas perguntas antes da consulta de ${data} às ${hora}.`,
    semConsulta: (nome: string, consultorio: string) => `Olá, ${nome}. ${consultorio} pediu que você responda algumas perguntas antes do seu próximo atendimento.`,
    botao: 'Responder questionário',
    validade: (data: string, hora: string) => `O link vale até ${data} às ${hora}. Não encaminhe este e-mail: o link é só seu.`,
  },
  // RN-526 (§6.2): push neutro, sem consulta
  push: { titulo: 'NutriDebby', corpo: 'Sua nutricionista enviou um questionário para você responder.' },
  // §4.6 / RN-555: a seção do Início da ficha — rótulo genérico, nunca o nome do modelo ("Questionário gestante" diz uma condição)
  secao: {
    titulo: 'Questionários',
    rotulo: 'Questionário',
    adicionar: 'Questionário pré-consulta',
    situacao: { enviado: 'Aguardando resposta', respondido: 'Respondido', expirado: 'Vencido', cancelado: 'Cancelado' },
  },
} as const;

/**
 * RN-523 / §6.2: o que impede o envio para o paciente (o texto da tela), ou null — o formulário da ficha e do bloco da
 * consulta, o `podeAdicionar` da seção do Início e o próprio envio usam a mesma regra.
 */
export function impedimentoDoPaciente(p: Pick<PatientRow, 'status' | 'anonimizadoEm' | 'email'>): string | null {
  if (p.status === 'bloqueado' || p.anonimizadoEm) return MSG_ENVIO.bloqueado;
  if (p.status !== 'ativo') return MSG_ENVIO.arquivado;
  if (!p.email?.trim()) return MSG_ENVIO.semEmail;
  return null;
}

/**
 * RN-524 (QP-D53): o envio aberto — uma só expressão para Hoje, Jornada, o "No app" da ficha, a abertura e a resposta (app e
 * link): `enviado`, `expira_em` no futuro e, com consulta, a consulta não cancelada e ainda não começada (fecha a janela de
 * até 30 min entre o cancelamento ou a mudança de horário da consulta e a rodada do worker). Escrita sobre o nome da tabela
 * (`questionario_envios`, sem alias), para este arquivo não importar o schema; o `exists` em `appointments` roda com a RLS
 * de quem lê (o paciente vê as próprias consultas). Caso em `envios.test.ts`.
 */
export const ENVIO_VISIVEL = (agora: Date): SQL =>
  sql`("questionario_envios"."situacao" = 'enviado' and "questionario_envios"."expira_em" > ${agora} and ("questionario_envios"."appointment_id" is null or exists (
    select 1 from "appointments" as "consulta_do_envio"
     where "consulta_do_envio"."tenant_id" = "questionario_envios"."tenant_id"
       and "consulta_do_envio"."id" = "questionario_envios"."appointment_id"
       and "consulta_do_envio"."status" <> 'cancelada'
       and "consulta_do_envio"."inicio" > ${agora})))`;

/**
 * RN-529 (QP-D58): o teto das respostas no servidor, medido como `Buffer.byteLength(JSON.stringify(respostas))`. O CHECK
 * `questionario_envios_respostas_tamanho` (2.000.000) mede `octet_length(respostas::text)`, e o `jsonb::text` põe um espaço
 * depois de cada `:` e `,`: a margem de 100.000 bytes impede que uma resposta aceita aqui caia no 23514 (que levaria a linha
 * ao log do Postgres; regra 3). O outro lado deste comentário está no CHECK, em `src/db/schema/questionarios-metas.ts`.
 */
export const LIMITE_BYTES_RESPOSTAS = 1_900_000;

/**
 * Plano 27, Tarefa 4 (spec §6.2, US-523, US-524, RN-527, RN-528, RN-538): a resposta no app e pelo link do e-mail, o card de
 * Hoje, "Meus questionários" e a página do link. Nenhum texto daqui leva o nome do modelo (RN-551): o `<title>` é fixo e o h1
 * do link é o nome do consultório.
 */
export const MSG_RESPOSTA = {
  tituloDaPagina: 'Questionário pré-consulta',
  // a página do link (RN-528)
  link: {
    titulo: (consultorio: string) => `Questionário de ${consultorio}`,
    consulta: (data: string, hora: string) => `Para a sua consulta de ${data} às ${hora}`,
  },
  aviso:
    'Suas respostas vão para o seu prontuário, protegido por sigilo profissional. As perguntas marcadas como obrigatórias precisam de resposta. Responda de uma vez: as respostas só são guardadas quando você enviar. Depois de enviar, não dá para alterar as respostas. Este questionário não é atendimento de urgência. Se precisar de ajuda agora, procure um serviço de saúde ou ligue 192 (SAMU).',
  quemCuida: (consultorio: string) => `Quem cuida dos seus dados é ${consultorio}.`,
  vejaComo: 'Veja como seus dados são tratados',
  obrigatoria: ' (obrigatória)',
  enviar: 'Enviar respostas',
  corrija: (n: number) => (n === 1 ? 'Corrija 1 resposta para enviar.' : `Corrija ${n} respostas para enviar.`),
  falha: 'Não foi possível enviar. Confira a internet e tente de novo; o que você respondeu continua aqui.',
  sair: { pergunta: 'Sair sem enviar? O que você respondeu será perdido.', sair: 'Sair', continuar: 'Continuar respondendo' },
  enviado: 'Respostas enviadas. Elas ficam disponíveis para a sua nutricionista antes da consulta.',
  // RN-527: os estados do link (e do app, para o envio fechado e o já respondido)
  invalido: 'Este link não é mais válido. Peça um novo à sua nutricionista.',
  respondido: 'Este questionário já foi respondido.',
  fechado: 'Este questionário não está mais aberto.',
  // decisão da orquestradora (24/11/2026, com a autonomia do dono): no ENVIO do formulário (o paciente já digitou), o envio
  // fechado no meio do preenchimento — ex.: cancelado pela remarcação do paciente (RN-535) — diz que o digitado não foi
  // enviado; sem rascunho no aparelho (QP-D42), ele não volta. Texto provisório, para a Debby.
  fechadoNoEnvio: 'Este questionário não está mais aberto, e as respostas que você digitou não foram enviadas.',
  limite: 'Muitas tentativas. Tente de novo em alguns minutos.',
  // fora da §6.2 (decisão da T4): só um corpo montado à mão passa do teto de bytes (o formulário limita cada campo)
  grande: 'Respostas grandes demais para enviar. Encurte algum texto e tente de novo.',
  // Hoje (QP-D41): um card só
  card: {
    titulo: 'Questionário para responder',
    consulta: (dataCurta: string, hora: string) => `Para a consulta de ${dataCurta} às ${hora}`,
    ate: (dataCurta: string) => `Responda até ${dataCurta}`,
    responder: 'Responder agora',
    varios: (n: number) => `Você tem ${n} questionários para responder.`,
    verTodos: 'Ver questionários',
  },
  // Jornada e "Meus questionários"
  meus: 'Meus questionários',
  respondidoEm: (data: string) => `Respondido em ${data}`,
  verRespostas: 'Ver respostas',
  vazio: 'Nenhum questionário.',
  suasRespostas: 'Suas respostas',
} as const;
