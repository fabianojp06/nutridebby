import { and, asc, desc, eq, gt, gte, isNotNull, isNull, lte, ne, notExists, or, sql } from 'drizzle-orm';
import type { Db, Tx } from '@/db/client';
import { appointments, notifications, npsEnvios, patients, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { acessoDoConsultorio } from '@/modules/assinatura/acesso';
import { dispararEnvio } from '@/modules/notificacoes/agendar';
import { listarTenantsParaVarredura } from '@/modules/plataforma/tenant-status';
import { DIAS_ENTRE_PESQUISAS, LOTE_POR_TENANT } from './constantes';
import { limitesDaJanela, noHorarioDoEnvio } from './regras';

/**
 * PD-135 (RN-NPS-02 a RN-NPS-04, RN-NPS-09): a fila `nps-pesquisas`, de hora em hora. Por consultório de
 * `listarTenantsParaVarredura` (os suspensos também, só na manutenção), no contexto `worker`, em **duas transações, nesta
 * ordem** (molde do envio automático do questionário, `questionarios/automatico-job.ts`):
 *
 * 1. **Criar**, só no consultório `ativa`, com a pesquisa ligada (`nps_ativado_em`) e das 9h às 20h no fuso dele: uma pesquisa
 *    por paciente por rodada (a consulta `realizada` mais recente, encerrada entre 24 h e 72 h atrás e depois de ligar a
 *    pesquisa), titular `ativo`, não anonimizado e com conta no app, sem pesquisa dessa consulta e sem pesquisa enviada nos
 *    90 dias anteriores; lote de até `LOTE_POR_TENANT`. Cada uma no seu SAVEPOINT: a trava do titular
 *    (`pg_advisory_xact_lock(hashtext('nps_envios'), hashtext(tenant || ':' || paciente))`, a mesma do gatilho), o titular
 *    `FOR KEY SHARE SKIP LOCKED` (nunca espera o bloqueio de um pedido de exclusão: fica para a próxima rodada), a regra dos 90
 *    dias relida DEPOIS da trava, o INSERT (`ON CONFLICT DO NOTHING`: outra rodada chegou antes) e, só com a linha devolvida,
 *    os avisos (e-mail e push, tipo `nps_pesquisa`, pelo motor de notificações). O gatilho `nps_envios_regras` confere tudo de
 *    novo (última defesa) e grava as datas do relógio do banco.
 * 2. **Manutenção**, depois do COMMIT da primeira, em todo consultório: a pesquisa `enviada` vencida (ou de titular que saiu:
 *    não ativo, anonimizado ou sem conta) vai a `expirada`. Pega a pesquisa `FOR UPDATE SKIP LOCKED` e o titular
 *    `FOR KEY SHARE SKIP LOCKED` antes do UPDATE (o gatilho lê o titular): nunca espera uma linha alheia, sem ciclo com a
 *    exclusão atendida (paciente → consultas → tenant).
 *
 * **Nunca** `FOR SHARE`/`FOR UPDATE` em `tenants` (só lê o status e a chave, sem trava). Regra 3: o log leva só contagens,
 * ids, a etapa e o SQLSTATE — nunca nota, motivo, nome ou e-mail.
 */

export type ResultadoNps = { criadas: number; expiradas: number; falhas: number };

const DIA_MS = 86_400_000;

/** Desistência dentro do SAVEPOINT (o titular está travado por outra transação, ou já recebeu): só esta volta, sem log. */
class Pulou extends Error {
  override name = 'Pulou';
}

type Falha = (err: unknown, etapa: string, id?: string) => void;

/** RN-NPS-02 a RN-NPS-04: uma rodada. `o.tenantId` (só os testes) limita a um consultório. */
export async function processarPesquisasNps(db: Db, agora: Date, o: { tenantId?: string } = {}): Promise<ResultadoNps> {
  const r: ResultadoNps = { criadas: 0, expiradas: 0, falhas: 0 };
  const lista = await listarTenantsParaVarredura(db);
  const alvo = o.tenantId ? lista.filter((t) => t.id === o.tenantId) : lista;
  for (const t of alvo) {
    const ctx: TenantContext = { tenantId: t.id, role: 'worker' };
    const falha: Falha = (err, etapa, id) => {
      r.falhas++;
      logger.warn({ err: nomeDoErro(err), sqlstate: sqlstateDoErro(err), tenantId: t.id, etapa, ...(id ? { id } : {}) }, 'falha na pesquisa de satisfação');
    };
    // RN-NPS-02: das 9h às 20h no relógio do consultório (o e-mail e o push não chegam de madrugada)
    if (noHorarioDoEnvio(partesNoFuso(agora, t.fuso).minutos)) {
      try {
        await withTenant(ctx, (tx) => criar(tx, t.id, agora, r, falha), db);
      } catch (err) {
        falha(err, 'criar');
      }
    }
    try {
      await withTenant(ctx, (tx) => manter(tx, agora, r, falha), db);
    } catch (err) {
      falha(err, 'manter');
    }
  }
  if (r.criadas || r.expiradas || r.falhas) logger.info({ ...r }, 'pesquisas de satisfação');
  return r;
}

/** A trava do titular (a mesma do gatilho nps_envios_regras): serializa a regra dos 90 dias por paciente. */
export const travarTitularDaPesquisa = (tx: Tx, tenantId: string, patientId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('nps_envios'), hashtext(${tenantId}::text || ':' || ${patientId}::text))`);

/**
 * RN-NPS-02: as consultas do lote — uma por paciente (a `realizada` mais recente na janela), as encerradas há mais tempo
 * primeiro, até `LOTE_POR_TENANT`. Sem travas (leitura comum). Exportada para o teste.
 */
export function consultasDoLote(tx: Tx, ativadoEm: Date, agora: Date) {
  const { de, ate } = limitesDaJanela(agora);
  const noventa = new Date(agora.getTime() - DIAS_ENTRE_PESQUISAS * DIA_MS);
  const porPaciente = tx
    .selectDistinctOn([appointments.patientId], { appointmentId: appointments.id, patientId: appointments.patientId, fim: appointments.fim })
    .from(appointments)
    .innerJoin(patients, and(eq(patients.tenantId, appointments.tenantId), eq(patients.id, appointments.patientId)))
    .where(
      and(
        eq(appointments.status, 'realizada'),
        gte(appointments.fim, de),
        lte(appointments.fim, ate),
        // só consultas encerradas depois de ligar a pesquisa (opt-in: nada retroativo)
        gte(appointments.fim, ativadoEm),
        eq(patients.status, 'ativo'),
        isNull(patients.anonimizadoEm),
        isNotNull(patients.userId),
        notExists(tx.select({ x: sql`1` }).from(npsEnvios).where(eq(npsEnvios.appointmentId, appointments.id))),
        notExists(tx.select({ x: sql`1` }).from(npsEnvios).where(and(eq(npsEnvios.patientId, appointments.patientId), gt(npsEnvios.enviadoEm, noventa)))),
      ),
    )
    .orderBy(appointments.patientId, desc(appointments.fim), asc(appointments.id))
    .as('por_paciente');
  return tx.select().from(porPaciente).orderBy(asc(porPaciente.fim), asc(porPaciente.appointmentId)).limit(LOTE_POR_TENANT);
}

/** (1) RN-NPS-02: as pesquisas que faltam, só no consultório `ativa` com a pesquisa ligada. */
async function criar(tx: Tx, tenantId: string, agora: Date, r: ResultadoNps, falha: Falha): Promise<void> {
  // leitura comum, sem trava: o consultório suspenso (ou com a pesquisa desligada) não manda nada
  // E2-05: nem o consultório fora de uso (só exportar, encerrada)
  const [t] = await tx
    .select({ status: tenants.status, assinaturaEstado: tenants.assinaturaEstado, dadosEliminadosEm: tenants.dadosEliminadosEm, ativadoEm: tenants.npsAtivadoEm })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!t || acessoDoConsultorio(t) !== 'aberto' || !t.ativadoEm) return;
  const lote = await consultasDoLote(tx, t.ativadoEm, agora);
  const noventa = new Date(agora.getTime() - DIAS_ENTRE_PESQUISAS * DIA_MS);
  for (const c of lote) {
    try {
      const criou = await tx.transaction(async (sp) => {
        await travarTitularDaPesquisa(sp, tenantId, c.patientId);
        const [p] = await sp
          .select({ id: patients.id, email: patients.email, status: patients.status, anonimizadoEm: patients.anonimizadoEm, userId: patients.userId })
          .from(patients)
          .where(eq(patients.id, c.patientId))
          .for('key share', { skipLocked: true });
        if (!p || p.status !== 'ativo' || p.anonimizadoEm || !p.userId) throw new Pulou();
        // RN-NPS-03, depois da trava: outra rodada (ou outro worker) pode ter gravado entre a leitura do lote e aqui
        const [recente] = await sp.select({ id: npsEnvios.id }).from(npsEnvios).where(and(eq(npsEnvios.patientId, c.patientId), gt(npsEnvios.enviadoEm, noventa))).limit(1);
        if (recente) throw new Pulou();
        // o gatilho grava enviado_em e expira_em (relógio do banco); o valor mandado não vale
        const [e] = await sp
          .insert(npsEnvios)
          .values({ tenantId, patientId: c.patientId, appointmentId: c.appointmentId, expiraEm: new Date(agora.getTime() + DIA_MS) })
          .onConflictDoNothing()
          .returning({ id: npsEnvios.id });
        if (!e) return false;
        // RN-NPS-09: o e-mail (se houver endereço) e o push (o motor confere inscrição e situação na hora), neutros
        const avisos: (typeof notifications.$inferInsert)[] = [{ tenantId, patientId: c.patientId, canal: 'push', tipo: 'nps_pesquisa', agendadaPara: agora }];
        if (p.email?.trim()) avisos.push({ tenantId, patientId: c.patientId, canal: 'email', tipo: 'nps_pesquisa', agendadaPara: agora });
        await sp.insert(notifications).values(avisos);
        await dispararEnvio(sp, tenantId);
        return true;
      });
      if (criou) r.criadas++;
    } catch (err) {
      if (!(err instanceof Pulou)) falha(err, 'criar', c.appointmentId);
    }
  }
}

/** (2) RN-NPS-04: a pesquisa aberta vencida, ou de titular que saiu, vai a `expirada` (só o status muda). */
async function manter(tx: Tx, agora: Date, r: ResultadoNps, falha: Falha): Promise<void> {
  const abertas = await tx
    .select({ id: npsEnvios.id, patientId: npsEnvios.patientId })
    .from(npsEnvios)
    .innerJoin(patients, and(eq(patients.tenantId, npsEnvios.tenantId), eq(patients.id, npsEnvios.patientId)))
    .where(and(eq(npsEnvios.status, 'enviada'), or(lte(npsEnvios.expiraEm, agora), ne(patients.status, 'ativo'), isNotNull(patients.anonimizadoEm), isNull(patients.userId))))
    .orderBy(asc(npsEnvios.id));
  for (const e of abertas) {
    try {
      const mudou = await tx.transaction(async (sp) => {
        const [envio] = await sp.select({ id: npsEnvios.id }).from(npsEnvios).where(and(eq(npsEnvios.id, e.id), eq(npsEnvios.status, 'enviada'))).for('update', { skipLocked: true });
        if (!envio) return false;
        const [p] = await sp.select({ id: patients.id }).from(patients).where(eq(patients.id, e.patientId)).for('key share', { skipLocked: true });
        if (!p) throw new Pulou();
        const feito = await sp
          .update(npsEnvios)
          .set({ status: 'expirada', updatedAt: agora })
          .where(and(eq(npsEnvios.id, e.id), eq(npsEnvios.status, 'enviada')))
          .returning({ id: npsEnvios.id });
        return feito.length > 0;
      });
      if (mudou) r.expiradas++;
    } catch (err) {
      if (!(err instanceof Pulou)) falha(err, 'expirar', e.id);
    }
  }
}
