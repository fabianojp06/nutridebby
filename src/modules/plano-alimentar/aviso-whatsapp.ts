import { and, desc, eq, gt, ne } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { mealPlans, notifications, type NotificationRow, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getEnv } from '@/env';
import { formatarQuando } from '@/modules/agenda/fuso';
import { dispararEnvio, emHorarioSilencioso, fimDoSilencio } from '@/modules/notificacoes/agendar';
import { motivoParaNaoAvisar, MSG_AVISO_PLANO_WHATSAPP, proximoAvisoEm, textoAvisoPlano, type MotivoAvisoPlano } from '@/modules/notificacoes/aviso-plano';
import { primeiroNome } from '@/modules/notificacoes/mensagens';
import { lerConexao } from '@/modules/notificacoes/whatsapp/conexao';
import { usoDoMes } from '@/modules/notificacoes/whatsapp/cota';
import type { EstadoConexao } from '@/modules/notificacoes/whatsapp/provedor';
import { carregarPacienteParaEscrita, idValido } from '@/modules/pacientes/base';
import { recordAudit } from '@/modules/plataforma/audit';
import { PlanoNaoEncontradoError } from './erros';

/**
 * PD-134, proposta 1, Opção A (decisão do dono de 15/12/2026): "Avisar por WhatsApp" na tela do plano publicado. Envio MANUAL
 * pela nutricionista, pelo motor de notificações de sempre: uma linha `plano_novo` no canal `whatsapp` (o tipo que já existe
 * para o push e o e-mail automáticos da publicação, US-025), com o texto montado no envio (`textoWhatsapp`), histórico,
 * motivos de não envio, cota do mês (`CONTA_COTA`) e ritmo de 8/min. Nada aqui chama a Evolution. Só a sessão `nutri`:
 * a recepção não lê nem grava aviso clínico (`TIPOS_FORA_DA_RECEPCAO`, política `recepcao_cond_notificacoes_da_agenda`).
 */

export type TenantDoAviso = Pick<TenantRow, 'id' | 'fuso' | 'waCotaMensal' | 'nomeExibicao'>;
type Deps = { db?: Db; agora?: Date; appUrl?: string };

/** O último aviso por WhatsApp deste plano que conta para o limite (criado depois da publicação da versão, não "ignorado"). */
async function ultimoAvisoQueConta(tx: Tx, patientId: string, publicadoEm: Date): Promise<Date | null> {
  const [n] = await tx
    .select({ createdAt: notifications.createdAt })
    .from(notifications)
    .where(and(eq(notifications.patientId, patientId), eq(notifications.tipo, 'plano_novo'), eq(notifications.canal, 'whatsapp'), ne(notifications.status, 'ignorada'), gt(notifications.createdAt, publicadoEm)))
    .orderBy(desc(notifications.createdAt))
    .limit(1);
  return n?.createdAt ?? null;
}

/** O plano publicado do paciente (só as colunas de controle: nada do conteúdo do plano, sem `auditRead`). */
async function planoPublicado(tx: Tx, patientId: string, planId: string): Promise<{ id: string; publicadoEm: Date } | null> {
  if (!idValido(planId)) return null;
  const [p] = await tx
    .select({ id: mealPlans.id, status: mealPlans.status, publicadoEm: mealPlans.publicadoEm })
    .from(mealPlans)
    .where(and(eq(mealPlans.id, planId), eq(mealPlans.patientId, patientId), eq(mealPlans.isTemplate, false)));
  return p && p.status === 'publicado' && p.publicadoEm ? { id: p.id, publicadoEm: p.publicadoEm } : null;
}

async function motivoNaTransacao(tx: Tx, tenant: TenantDoAviso, paciente: PatientRow, ligado: boolean, agora: Date): Promise<MotivoAvisoPlano | null> {
  const conexao = ligado ? await lerConexao(tx) : null;
  // a cota com as que estão saindo agora (como a reserva do motor): duas abas não passam da cota
  const usadas = ligado ? await usoDoMes(tx, tenant.fuso, agora, { comEnviando: true }) : 0;
  return motivoParaNaoAvisar({ ligado, estado: (conexao?.estado as EstadoConexao | undefined) ?? null, paciente, usadas, cota: tenant.waCotaMensal });
}

export type SituacaoAvisoPlano = {
  previa: string;
  motivo: MotivoAvisoPlano | null;
  /** Até quando o limite de 6 h segura o próximo aviso deste plano (null = pode avisar). */
  proximoEm: Date | null;
  ultimo: Pick<NotificationRow, 'status' | 'motivoIgnorada' | 'agendadaPara' | 'enviadaEm'> | null;
};

/**
 * O que a tela mostra: a prévia do texto, o motivo de não poder avisar, o limite de 6 h e a situação do último aviso deste
 * plano. Sem dado de saúde (só situação e horários, registro técnico como os lembretes; sem `auditRead`).
 */
export async function situacaoDoAvisoDoPlano(
  ctx: TenantContext,
  tenant: TenantDoAviso,
  paciente: PatientRow,
  planId: string,
  o: { ligado: boolean } & Deps,
): Promise<SituacaoAvisoPlano | null> {
  if (ctx.role !== 'nutri') throw new Error('o aviso do plano por WhatsApp é só da sessão da nutricionista');
  const agora = o.agora ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const plano = await planoPublicado(tx, paciente.id, planId);
      if (!plano) return null;
      const [ultimo] = await tx
        .select({ status: notifications.status, motivoIgnorada: notifications.motivoIgnorada, agendadaPara: notifications.agendadaPara, enviadaEm: notifications.enviadaEm })
        .from(notifications)
        .where(and(eq(notifications.patientId, paciente.id), eq(notifications.tipo, 'plano_novo'), eq(notifications.canal, 'whatsapp'), gt(notifications.createdAt, plano.publicadoEm)))
        .orderBy(desc(notifications.createdAt))
        .limit(1);
      return {
        previa: textoAvisoPlano({ primeiroNome: primeiroNome(paciente.nome), consultorio: tenant.nomeExibicao, appUrl: o.appUrl ?? getEnv().APP_URL, tenantId: tenant.id }),
        motivo: await motivoNaTransacao(tx, tenant, paciente, o.ligado, agora),
        proximoEm: proximoAvisoEm(await ultimoAvisoQueConta(tx, paciente.id, plano.publicadoEm), agora),
        ultimo: ultimo ?? null,
      };
    },
    o.db ?? getDb(),
  );
}

export type ResultadoAvisoPlano = { ok: true; agendadoPara: Date | null } | { ok: false; erro: string };

/**
 * "Avisar por WhatsApp": trava o paciente (dois cliques ou duas abas esperam um pelo outro), confere o plano publicado do
 * paciente da URL, os motivos (os mesmos da tela) e o limite de 6 h, grava a linha e o registro de quem avisou
 * (`recordAudit`, entidade `plano_aviso_whatsapp`, com o plano) e dispara o envio. No horário silencioso (21h–8h no fuso
 * do consultório) a linha fica para as 08:00 (não é resposta a uma ação do paciente, RN-05).
 */
export async function avisarPlanoPorWhatsapp(
  ctx: TenantContext,
  tenant: TenantDoAviso,
  patientId: string,
  planId: string,
  o: { ligado: boolean } & Deps,
): Promise<ResultadoAvisoPlano> {
  if (ctx.role !== 'nutri') throw new Error('o aviso do plano por WhatsApp é só da sessão da nutricionista');
  const agora = o.agora ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const paciente = await carregarPacienteParaEscrita(tx, patientId);
      const plano = await planoPublicado(tx, paciente.id, planId);
      if (!plano) throw new PlanoNaoEncontradoError();
      const motivo = await motivoNaTransacao(tx, tenant, paciente, o.ligado, agora);
      if (motivo) return { ok: false, erro: MSG_AVISO_PLANO_WHATSAPP.motivos[motivo] };
      const proximo = proximoAvisoEm(await ultimoAvisoQueConta(tx, paciente.id, plano.publicadoEm), agora);
      if (proximo) return { ok: false, erro: MSG_AVISO_PLANO_WHATSAPP.limite(formatarQuando(proximo, tenant.fuso)) };
      const silencio = emHorarioSilencioso(agora, tenant.fuso);
      const quando = silencio ? fimDoSilencio(agora, tenant.fuso) : agora;
      await tx.insert(notifications).values({ tenantId: tenant.id, patientId: paciente.id, appointmentId: null, canal: 'whatsapp', tipo: 'plano_novo', agendadaPara: quando, createdAt: agora, updatedAt: agora });
      await recordAudit(tx, { acao: 'criar', entidade: 'plano_aviso_whatsapp', entidadeId: plano.id, patientId: paciente.id });
      if (!silencio) await dispararEnvio(tx, tenant.id);
      return { ok: true, agendadoPara: silencio ? quando : null };
    },
    o.db ?? getDb(),
  );
}
