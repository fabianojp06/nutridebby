import type { PatientRow } from '@/db/schema';
import { urlDoApp } from '@/lib/url-do-app';
import { telaDoPortal } from '@/modules/portal/link-portal';
import type { EstadoConexao } from './whatsapp/provedor';

/**
 * PD-134, proposta 1, Opção A (decisão do dono de 15/12/2026): "Avisar por WhatsApp" do plano alimentar publicado. A
 * mensagem é só um AVISO com o link do app (`/p/plano`, que pede login; sem token, sem anexo): nada de dado de saúde — nem
 * alimento, nem peso, nem meta. Leva o nome do consultório e o primeiro nome do paciente. A Opção B (o PDF anexado) não
 * entra. Arquivo puro (sem banco): o texto é o mesmo na prévia da tela e no envio (`textoWhatsapp`, mensagens.ts).
 */

/** "No máximo 1 aviso por paciente por plano a cada 6 horas" (a janela começa no aviso anterior DESTA versão publicada). */
export const JANELA_AVISO_PLANO_WHATSAPP_MS = 6 * 3_600_000;

/** Por que o aviso não pode sair agora (a tela desabilita o botão com o texto; a ação recusa com o mesmo texto). */
export type MotivoAvisoPlano =
  | 'whatsapp_desligado'
  | 'whatsapp_desconectado'
  | 'paciente_inativo'
  | 'sem_acesso_app'
  | 'sem_optin'
  | 'sem_telefone'
  | 'cota_esgotada';

export const MSG_AVISO_PLANO_WHATSAPP = {
  titulo: 'Avisar o paciente por WhatsApp',
  botao: 'Avisar por WhatsApp',
  enviando: 'Enviando…',
  previa: 'Mensagem que o paciente recebe:',
  explicacao: 'Só um aviso com o link do app: o plano não vai na mensagem, e o paciente entra com a senha dele para ver.',
  texto: (o: { consultorio: string; nome: string; link: string }) =>
    `${o.consultorio}: olá, ${o.nome}! Seu plano alimentar foi atualizado. Abra no app: ${o.link}`,
  naFila: 'Aviso enviado para a fila do WhatsApp. A situação aparece aqui em alguns instantes.',
  agendado: (hora: string) => `Fora do horário de envio (21h às 8h): o aviso sai às ${hora}.`,
  ultimo: (situacao: string) => `Último aviso por WhatsApp deste plano: ${situacao}.`,
  limite: (quando: string) => `Este plano já foi avisado por WhatsApp há menos de 6 horas. Você pode avisar de novo a partir de ${quando}.`,
  semPlano: 'Só dá para avisar sobre o plano publicado.',
  motivos: {
    whatsapp_desligado: 'O WhatsApp ainda não está disponível na plataforma.',
    whatsapp_desconectado: 'O WhatsApp do consultório está desconectado. Conecte em "WhatsApp" no menu.',
    paciente_inativo: 'O paciente está arquivado ou bloqueado.',
    sem_acesso_app: 'O paciente ainda não tem acesso ao app (o convite não foi aceito).',
    sem_optin: 'O paciente não autorizou receber mensagens por WhatsApp.',
    sem_telefone: 'O paciente não tem telefone no cadastro.',
    cota_esgotada: 'A cota de WhatsApp do mês acabou.',
  } satisfies Record<MotivoAvisoPlano, string>,
} as const;

/** O link do aviso: a tela do plano no app, com o consultório (`?v=`: com 2+ vínculos, abre o plano DESTE), como o push e o e-mail. */
export const linkDoPlanoNoApp = (appUrl: string, tenantId: string) => urlDoApp(appUrl, telaDoPortal('/p/plano', tenantId));

/**
 * O texto do aviso (prévia e envio): o primeiro nome do paciente (`primeiroNome` de mensagens.ts, R11 — quem chama recorta),
 * o nome de exibição do consultório e o link.
 */
export function textoAvisoPlano(o: { primeiroNome: string; consultorio: string; appUrl: string; tenantId: string }): string {
  return MSG_AVISO_PLANO_WHATSAPP.texto({ consultorio: o.consultorio, nome: o.primeiroNome, link: linkDoPlanoNoApp(o.appUrl, o.tenantId) });
}

export type CondicoesAvisoPlano = {
  /** WhatsApp ligado na plataforma (variáveis da Evolution ou o sandbox). */
  ligado: boolean;
  estado: EstadoConexao | null;
  paciente: Pick<PatientRow, 'status' | 'anonimizadoEm' | 'userId' | 'whatsappOptinEm' | 'whatsappOptoutEm' | 'telefoneE164'>;
  usadas: number;
  cota: number;
};

/**
 * O primeiro motivo que impede o aviso, na ordem do motor (`enviarWhatsapp` e `motivoParaIgnorar`, enviar.ts): plataforma,
 * conexão, paciente, opt-in, telefone; por último a cota do mês (RN-09: o aviso do plano conta, `CONTA_COTA`). O motor
 * confere tudo de novo na hora do envio (D6) — a tela e a ação só evitam gravar uma linha que já nasceria ignorada.
 */
export function motivoParaNaoAvisar(c: CondicoesAvisoPlano): MotivoAvisoPlano | null {
  if (!c.ligado) return 'whatsapp_desligado';
  if (c.estado !== 'conectada') return 'whatsapp_desconectado';
  if (c.paciente.status !== 'ativo' || c.paciente.anonimizadoEm) return 'paciente_inativo';
  if (!c.paciente.userId) return 'sem_acesso_app';
  if (!c.paciente.whatsappOptinEm || c.paciente.whatsappOptoutEm) return 'sem_optin';
  if (!c.paciente.telefoneE164) return 'sem_telefone';
  if (c.usadas >= c.cota) return 'cota_esgotada';
  return null;
}

/**
 * Quando o próximo aviso deste plano pode sair: 6 h depois do último que contou (criado depois da publicação desta versão e
 * que não ficou "ignorado"), ou null se já pode. Uma versão nova publicada pode ser avisada já.
 */
export function proximoAvisoEm(ultimoCriadoEm: Date | null, agora: Date): Date | null {
  if (!ultimoCriadoEm) return null;
  const proximo = new Date(ultimoCriadoEm.getTime() + JANELA_AVISO_PLANO_WHATSAPP_MS);
  return proximo.getTime() > agora.getTime() ? proximo : null;
}
