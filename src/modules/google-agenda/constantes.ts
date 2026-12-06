/**
 * Plano 29 (spec §4.2, §6.2): constantes puras do Google Agenda — escopos, janela, limites e os textos da interface
 * (`MSG_GOOGLE`). Sem import de servidor: a tela e os testes leem daqui.
 */

/** TN-D3: `calendar.app.created` só enxerga as agendas que o próprio NutriDebby criou (não os outros eventos do Google). */
export const ESCOPOS = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.app.created'] as const;
export const JANELA_PASSADO_DIAS = 30;
export const JANELA_FUTURO_DIAS = 365;
export const MAX_CHAMADAS_POR_RODADA = 300;
export const PRAZO_DA_RODADA_MS = 120_000;
export const TEMPO_LIMITE_MS = 15_000;
export const NOME_DA_AGENDA = 'NutriDebby — Consultas';
/** TN-D47: a versão do aviso que a nutricionista confirmou ao ligar o primeiro nome (gravada no `audit_log`). */
export const AVISO_NOME_VERSAO = 'aviso-1';
/** Cookie do estado do OAuth (RN-621): `__Host-` exige Secure, Path=/ e nenhum Domain. */
export const COOKIE_DO_ESTADO = '__Host-nd-google';
export const FINALIDADE_DO_ESTADO = 'google-oauth-estado';
export const ESTADO_VALE_SEGUNDOS = 600;
/** Depois de quantas horas seguidas de falha a tela avisa (TN-D80). */
export const FALHA_AVISA_APOS_HORAS = 6;
/** No máximo um e-mail de reconexão a cada 24 h (RN-619). */
export const AVISO_RECONECTAR_HORAS = 24;

export type EnderecosGoogle = { auth: string; token: string; revoke: string; api: string };

/**
 * Os endereços do Google; `baseTeste` (só `GOOGLE_BASE_TESTE`, TN-D54) troca os três hosts pelo servidor falso do E2E.
 */
export function enderecosGoogle(baseTeste?: string): EnderecosGoogle {
  if (baseTeste) {
    const base = baseTeste.replace(/\/+$/, '');
    return { auth: `${base}/o/oauth2/v2/auth`, token: `${base}/token`, revoke: `${base}/revoke`, api: `${base}/calendar/v3` };
  }
  return {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    revoke: 'https://oauth2.googleapis.com/revoke',
    api: 'https://www.googleapis.com/calendar/v3',
  };
}

export const MSG_GOOGLE = {
  titulo: 'Google Agenda',
  indisponivel: 'A integração com o Google Agenda ainda não está disponível. Fale com o suporte.',
  comoFunciona:
    'Ao conectar, o NutriDebby cria na sua conta Google uma agenda chamada "NutriDebby — Consultas" e mantém nela os horários das consultas e dos bloqueios, dos últimos 30 dias até um ano à frente. O NutriDebby não vê os outros eventos do seu Google. Mudanças feitas no Google não voltam para o NutriDebby: para marcar, remarcar ou cancelar, use o NutriDebby.',
  semNome: 'Por padrão, os eventos não levam o nome do paciente: aparecem como "Consulta", com o horário e o local.',
  local: 'O nome e o endereço do local vão ao Google; não use nome de paciente neles.',
  conectar: 'Conectar com o Google',
  conectarDeNovo: 'Conectar de novo',
  agendaNoGoogle: 'Agenda no Google: NutriDebby — Consultas',
  ultimoEnvioNunca: 'Último envio: ainda não houve',
  ok: {
    conectado: 'Google Agenda conectado.',
    enviando: 'Enviando os horários ao Google.',
    'nome-ligado': 'O primeiro nome vai aparecer nos eventos em até 3 minutos.',
    'nome-desligado': 'Os nomes saem dos eventos em até 3 minutos.',
    desconectando: 'Desconectando… A agenda some do Google em alguns minutos. Se ela continuar lá, apague-a pelo Google.',
    desconectado: 'Google Agenda desconectado.',
  },
  erros: {
    recusado: 'A conexão não foi feita. Nada foi enviado ao Google. Toque em Conectar com o Google para tentar de novo.',
    estado: 'A conexão expirou. Tente conectar de novo.',
    conta: 'Este consultório já tem um Google Agenda conectado.',
    ocupado: 'O Google Agenda ainda está sendo desconectado. Tente conectar de novo em alguns minutos.',
    falha: 'O Google não respondeu. Tente de novo em alguns minutos.',
  },
  demora: 'O envio está demorando. Atualize a página em alguns minutos.',
  nome: 'Mostrar o primeiro nome do paciente no Google Agenda',
  avisoNome: [
    'Com esta opção, o primeiro nome e a inicial do sobrenome de cada paciente vão para a sua conta Google, que fica fora do NutriDebby e guarda dados fora do Brasil. Quem tiver acesso à sua agenda do Google (pessoas com quem você a compartilha, outros aparelhos e aplicativos conectados) verá esses nomes. O sigilo profissional continua sendo seu: só ligue se a sua agenda do Google for só sua.',
    'Antes de ligar, avise seus pacientes de que o primeiro nome e o horário das consultas vão para a sua agenda do Google. O termo do paciente ainda não fala disso.',
    'Ao desligar, os nomes saem dos eventos, mas o Google pode manter cópias por um tempo (lixeira, aparelhos sincronizados). Prefira uma conta Google só do consultório.',
  ],
  confirmarNome: 'Entendi e quero mostrar o primeiro nome',
  erroConfirmarNome: 'Marque a confirmação para mostrar o nome.',
  reconectar: {
    token_revogado: 'O Google recusou o acesso. Conecte de novo para voltar a enviar os horários.',
    agenda_apagada: 'A agenda NutriDebby foi apagada no Google. Conecte de novo para criar outra.',
    selo: 'Precisa reconectar',
  },
  enviarAgora: 'Enviar agora',
  desconectar: 'Desconectar',
  confirmarDesconectar:
    'Desconectar o Google Agenda? A agenda NutriDebby — Consultas será apagada do seu Google. Se ela ainda aparecer lá depois de alguns minutos, apague-a pelo Google.',
  avisoOutroConsultorio: 'Se a mesma conta Google estiver conectada em outro consultório, desconectar aqui também desliga a conexão de lá.',
  secoes: { comoFunciona: 'Como funciona', nome: 'Nome do paciente', salvar: 'Salvar' },
  outraConta:
    'Conectado com outra conta Google: o primeiro nome foi desligado. A agenda antiga continua na conta anterior; apague-a por lá se não for mais usar.',
  evento: {
    consulta: 'Consulta',
    online: 'Consulta online',
    pedido: 'Pedido de consulta (a confirmar)',
    bloqueio: 'Horário bloqueado',
  },
  cartao: { titulo: 'Google Agenda', texto: 'Enviar os horários para a sua agenda do Google.' },
} as const;

export type CodigoOk = keyof typeof MSG_GOOGLE.ok;
export type CodigoErro = keyof typeof MSG_GOOGLE.erros;
export const CODIGOS_OK = Object.keys(MSG_GOOGLE.ok) as CodigoOk[];
export const CODIGOS_ERRO = Object.keys(MSG_GOOGLE.erros) as CodigoErro[];

/** Textos com dados que dependem de quem lê (sem os dados no log). */
export const textoConectado = (email: string, desde: string) => `Conectado como ${email} desde ${desde}`;
export const textoConectadoPor = (nome: string) => `Conectado por ${nome}`;
export const textoUltimoEnvio = (quando: string) => `Último envio: ${quando}`;
export const textoFalhaDesde = (quando: string) => `Não conseguimos enviar ao Google desde ${quando}.`;
export const textoAgendaAntiga = (nome: string) => `A agenda antiga continua na conta Google de ${nome}. Apague-a por lá se não for mais usar.`;
