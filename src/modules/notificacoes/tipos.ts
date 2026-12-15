import type { NotificationRow } from '@/db/schema';
import { formatarQuando } from '@/modules/agenda/fuso';

export const CANAIS = ['email', 'whatsapp', 'push'] as const;
export type Canal = (typeof CANAIS)[number];
export type TipoLembrete = 'lembrete_24h' | 'lembrete_2h';
export type TipoNotificacao =
  | TipoLembrete | 'consulta_marcada' | 'consulta_cancelada' | 'convite_paciente' | 'resposta_confirmacao' | 'resposta_remarcar'
  | 'push_teste' | 'comentario_diario' | 'plano_novo' | 'conteudo_novo' | 'documento_novo' | 'documento_atualizado' | 'exame_revisado' | 'exame_expirado'
  | 'duvida_vista'
  | 'chat_mensagem' | 'recado'
  // Plano 23 (§9.8): a mensagem de aniversário (T10) e o aviso do pedido não confirmado (recusa e vencimento, RN-428)
  | 'aniversario' | 'pedido_nao_confirmado'
  | 'questionario_novo'
  // PD-135 (RN-NPS-09): o aviso da pesquisa de satisfação (e-mail e push neutros)
  | 'nps_pesquisa';
export type StatusNotificacao = 'pendente' | 'enviando' | 'enviada' | 'entregue' | 'lida' | 'falhou' | 'ignorada';
export type MotivoIgnorada =
  | 'prazo_passado' | 'horario_silencioso' | 'consulta_cancelada' | 'consulta_remarcada' | 'consulta_encerrada' | 'paciente_inativo' | 'tenant_suspenso'
  | 'sem_optin' | 'sem_telefone' | 'whatsapp_desligado' | 'whatsapp_desconectado' | 'cota_esgotada' | 'sem_inscricao' | 'push_desligado'
  | 'convite_aceito'
  | 'mensagem_lida'
  // Plano 23: sem autorização de aniversário (T10); aviso de consulta que ainda é pedido (`solicitada`, §4.3)
  | 'sem_autorizacao' | 'consulta_nao_aceita'
  // PD-134 (aviso do plano por WhatsApp, 15/12/2026): o paciente sem conta no app — o aviso só leva o link do app
  | 'sem_acesso_app';

export const ehLembrete = (t: string): t is TipoLembrete => t === 'lembrete_24h' || t === 'lembrete_2h';

export const ROTULO_TIPO: Record<TipoNotificacao, string> = {
  lembrete_24h: 'Lembrete de 24 h',
  lembrete_2h: 'Lembrete de 2 h',
  consulta_marcada: 'Confirmação da marcação',
  consulta_cancelada: 'Aviso de cancelamento',
  convite_paciente: 'Convite',
  resposta_confirmacao: 'Resposta ao paciente',
  resposta_remarcar: 'Resposta ao paciente',
  push_teste: 'Notificação de teste',
  comentario_diario: 'Comentário no diário',
  plano_novo: 'Plano novo',
  conteudo_novo: 'Conteúdo novo',
  documento_novo: 'Documento novo',
  documento_atualizado: 'Documento atualizado',
  exame_revisado: 'Exame revisado',
  exame_expirado: 'Exame expirado',
  duvida_vista: 'Atualização no app',
  // Plano 25 (§6.2 "ROTULO_TIPO e motivo")
  chat_mensagem: 'Mensagem no app',
  recado: 'Recado',
  aniversario: 'Mensagem de aniversário',
  pedido_nao_confirmado: 'Pedido de consulta não confirmado',
  questionario_novo: 'Questionário',
  nps_pesquisa: 'Pesquisa de satisfação',
};
export const ROTULO_CANAL: Record<Canal, string> = { email: 'E-mail', whatsapp: 'WhatsApp', push: 'Notificação no app' };
export const ROTULO_MOTIVO: Record<MotivoIgnorada, string> = {
  prazo_passado: 'já tinha passado do horário',
  horario_silencioso: 'horário silencioso (21h–8h)',
  consulta_cancelada: 'consulta cancelada',
  consulta_remarcada: 'consulta remarcada',
  consulta_encerrada: 'consulta encerrada',
  paciente_inativo: 'paciente arquivado ou bloqueado',
  tenant_suspenso: 'conta suspensa',
  sem_optin: 'sem autorização de WhatsApp',
  sem_telefone: 'sem telefone',
  whatsapp_desligado: 'WhatsApp não configurado na plataforma',
  whatsapp_desconectado: 'WhatsApp desconectado',
  cota_esgotada: 'cota de WhatsApp do mês esgotada',
  sem_inscricao: 'paciente sem notificações no app',
  push_desligado: 'notificações no app não configuradas',
  convite_aceito: 'convite já aceito',
  mensagem_lida: 'mensagem já lida',
  sem_autorizacao: 'sem autorização de mensagem de aniversário',
  consulta_nao_aceita: 'pedido de consulta ainda não aceito',
  sem_acesso_app: 'paciente sem acesso ao app',
};

/** O motivo de não envio em texto ("consulta cancelada"…); motivo que o código não conhece não quebra a tela. */
export const rotuloDoMotivo = (motivo: string | null): string => ROTULO_MOTIVO[motivo as MotivoIgnorada] ?? 'motivo desconhecido';

/** Situação em texto (US-034; acessibilidade: nunca só cor). */
export function situacaoDaNotificacao(n: Pick<NotificationRow, 'status' | 'motivoIgnorada' | 'agendadaPara' | 'enviadaEm'>, fuso: string): string {
  switch (n.status as StatusNotificacao) {
    case 'pendente':
      return `Agendado para ${formatarQuando(n.agendadaPara, fuso)}`;
    case 'enviando':
      return 'Enviando…';
    case 'enviada':
      return `Enviado em ${formatarQuando(n.enviadaEm ?? n.agendadaPara, fuso)}`;
    case 'entregue':
      return 'Entregue';
    case 'lida':
      return 'Lido';
    case 'falhou':
      return 'Falhou';
    case 'ignorada':
      return `Não enviado: ${rotuloDoMotivo(n.motivoIgnorada)}`;
    default:
      return n.status;
  }
}

/**
 * Plano 25 (RN-456, CH-D62): os avisos do chat — push neutro (e, só em `chat_mensagem`, o e-mail sem conteúdo). O motor
 * carrega `chatNaoLido` só para eles (`carregarContexto`) e não os manda por WhatsApp (fora de CONTA_COTA, CS-440).
 */
export const TIPOS_DO_CHAT = ['chat_mensagem', 'recado'] as const satisfies readonly TipoNotificacao[];
export const ehAvisoDoChat = (t: string): t is (typeof TIPOS_DO_CHAT)[number] => (TIPOS_DO_CHAT as readonly string[]).includes(t);

/** Plano 26 (RN-507): os tipos do CHECK `notifications_tipo_valido` (todos já estão em TipoNotificacao desde os Planos 23 e 25). */
type TipoDoCheck = TipoNotificacao | 'questionario_novo'; // Plano 27 (0136): o aviso do questionário ainda não tem rótulo nem envio (PR 4)

/**
 * Plano 26 (RN-507, RE-D57): os tipos que a sessão `recepcao` lê e grava — os da agenda —, iguais à lista da condição
 * `recepcao_cond_notificacoes_da_agenda` (custom rls_recepcao). Sem `convite_paciente`: a recepção não envia o convite do app
 * (RE-D37). Todo tipo do CHECK `notifications_tipo_valido` está aqui ou em TIPOS_FORA_DA_RECEPCAO (tipos.test.ts): tipo novo
 * de outro plano entra com a decisão; o que entra aqui entra também na política (ALTER POLICY, ou DROP/CREATE, da condição).
 * Plano 23 (0130): `pedido_nao_confirmado` (recusa ou vencimento do pedido de consulta do paciente cadastrado, RN-428) entra.
 */
export const TIPOS_DA_AGENDA = [
  'lembrete_24h',
  'lembrete_2h',
  'consulta_marcada',
  'consulta_cancelada',
  'resposta_confirmacao',
  'resposta_remarcar',
  'pedido_nao_confirmado',
] as const satisfies readonly TipoDoCheck[];

/**
 * Plano 26 (RN-507): os tipos que a recepção não lê nem grava — convite do app (RE-D37), avisos clínicos e do portal.
 * Plano 23 (0130): `aniversario` fica fora (RN-432: mensagem da nutricionista, com a autorização de `aniversario_autorizacoes`,
 * negada à recepção; não é aviso da consulta).
 * Plano 27 (0136): `questionario_novo` (aviso do questionário pré-consulta ao paciente) fica fora: aviso do portal.
 * Plano 25 (0132): `chat_mensagem` e `recado` ficam fora (spec do 25, §13 e CH-D33: a recepção não vê conversa nem recado).
 * PD-135 (0167, RN-NPS-11): `nps_pesquisa` (aviso da pesquisa de satisfação ao paciente) fica fora: a recepção não lê nem grava
 * nada da pesquisa, nem o aviso.
 */
export const TIPOS_FORA_DA_RECEPCAO = [
  'convite_paciente',
  'push_teste',
  'comentario_diario',
  'plano_novo',
  'conteudo_novo',
  'documento_novo',
  'documento_atualizado',
  'exame_revisado',
  'exame_expirado',
  'duvida_vista',
  'aniversario',
  'chat_mensagem',
  'recado',
  'questionario_novo',
  'nps_pesquisa',
] as const satisfies readonly TipoDoCheck[];
