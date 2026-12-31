import { and, asc, eq, exists, gt, inArray, isNull, lte, ne, notExists, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db, Tx } from '@/db/client';
import { appointments, consultations, patients, questionarioEnvios, tenants, UM_POR_CONSULTA } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { acessoDoConsultorio } from '@/modules/assinatura/acesso';
import { COLUNAS_DA_ASSINATURA, podeUsar } from '@/modules/planos/recursos';
import { listarTenantsParaVarredura } from '@/modules/plataforma/tenant-status';
import { ENVIO_VISIVEL, impedimentoDoPaciente } from './constantes';
import { avisarEnvio, snapshotDoModelo } from './envios';
import { modeloAutomaticoNaTransacao } from './modelos';

/**
 * Plano 27, Tarefa 5 (RN-533 a RN-535, spec §4.8, QP-D52, QP-D53, RN-559): a fila `questionarios-automaticos`, a cada 30
 * min. Por tenant de `listarTenantsParaVarredura` (os suspensos também), no contexto `worker`, em **duas transações, nesta
 * ordem** (QP-D52):
 *
 * 1. **Criar** (RN-533), só em consultório `ativa` (lido sem trava) e com modelo automático: no máximo um envio por paciente
 *    por rodada (a consulta mais próxima), lote de até `LOTE_POR_TENANT`, cada um no seu SAVEPOINT com
 *    `INSERT … ON CONFLICT DO NOTHING RETURNING` no índice `questionario_envios_um_por_consulta` — os avisos (RN-526) só com a
 *    linha devolvida (duas rodadas não mandam dois e-mails, R-523). Depois do INSERT, na mesma transação e sem trava nova, o
 *    titular (`ativo`, não anonimizado, com e-mail) e a consulta são relidos antes de `avisarEnvio`, que não reconfere. A
 *    transação só segura KEY SHARE de pacientes, consultas, modelo e tenant (gatilho e FKs) e as linhas que ela mesma
 *    inseriu, que o bloqueio não vê: nenhum ciclo com `atenderPedidoExclusao`. O paciente com um envio aberto de consulta
 *    cancelada que a manutenção desta rodada leva para a consulta remarcada não entra no lote (RN-535 (1), QP-D10).
 * 2. **Manutenção**, depois do COMMIT da primeira, em todo tenant: (d) remarcação, (e) consulta movida, (b) expirar e
 *    (c) cancelar, cada mudança no seu SAVEPOINT. Nenhum passo trava o paciente, e **nenhum espera trava de linha alheia**,
 *    nem do envio nem da consulta: cada mudança pega o envio (`FOR UPDATE SKIP LOCKED`) e depois a consulta que o UPDATE vai
 *    ler (`FOR KEY SHARE SKIP LOCKED`; o gatilho e a FK de `appointment_id` a pedem de novo e já a encontram) antes do UPDATE
 *    (`pegarEnvio`, RN-559: envio → consulta); sem uma das duas, o SAVEPOINT volta e solta o envio. A transação segura até o
 *    COMMIT as linhas que já mudou, e o bloqueio (RN-536) trava paciente → consultas futuras (`cancelarFuturasPelaExclusao`,
 *    FOR UPDATE) → tenant → envios (UPDATE único): pode estar com uma consulta ou um envio e esperar outro envio que a
 *    rodada segura. Se a rodada esperasse a linha dele (o envio, ou a consulta que o gatilho lê FOR KEY SHARE), fecharia o
 *    ciclo (40P01). O envio pulado fica para a próxima rodada (ou o bloqueio o cancela).
 *
 * **Nunca** `FOR SHARE`/`FOR UPDATE` em `tenants`: o bloqueio trava o paciente e depois o tenant (`cancelarTarefas`,
 * `NO KEY UPDATE`), e a trava do job fecharia o ciclo. Regra 3 / RN-551: o log leva só contagens, ids, a etapa e o SQLSTATE —
 * nunca o nome do modelo, respostas ou dado do paciente.
 */

/** RN-533: até 200 envios por tenant e rodada. */
export const LOTE_POR_TENANT = 200;
const DIA_MS = 86_400_000;
/** RN-533 (`todas`): não reenvia ao paciente que respondeu este modelo nos 7 dias anteriores. */
const DIAS_SEM_REPETIR = 7;
const ATIVAS = ['agendada', 'confirmada'];

const antiga = alias(appointments, 'antiga');
const nova = alias(appointments, 'nova');
/** A consulta (cancelada) do envio. */
const daAntiga = and(eq(antiga.tenantId, questionarioEnvios.tenantId), eq(antiga.id, questionarioEnvios.appointmentId));
/**
 * RN-535 (1): a consulta nova da remarcação que pode receber o envio: do mesmo paciente, ativa, futura e depois do envio (o
 * gatilho recusa a consulta cancelada e o prazo que não fica depois de `enviado_em`, P27-01d).
 */
const novaQueServe = (agora: Date) =>
  and(
    eq(nova.tenantId, antiga.tenantId),
    eq(nova.remarcadaDe, antiga.id),
    eq(nova.patientId, questionarioEnvios.patientId),
    inArray(nova.status, ATIVAS),
    gt(nova.inicio, agora),
    gt(nova.inicio, questionarioEnvios.enviadoEm),
  );

export type ResultadoAutomatico = { criados: number; remarcados: number; realinhados: number; expirados: number; cancelados: number; falhas: number };

/** Desistência dentro do SAVEPOINT (titular ou consulta mudou entre a leitura e o INSERT): desfaz só aquele envio, sem log. */
class Desistiu extends Error {
  override name = 'Desistiu';
}

/** 23505 do índice por consulta: a nutricionista enviou um questionário para a consulta nova no meio da rodada (RN-535). */
function consultaOcupada(e: unknown): boolean {
  let x: unknown = e;
  for (let i = 0; i < 3 && x !== null && typeof x === 'object'; i++, x = (x as { cause?: unknown }).cause) {
    const c = x as { code?: unknown; constraint?: unknown };
    if (c.code === '23505') return c.constraint === 'questionario_envios_um_por_consulta';
  }
  return false;
}

/**
 * RN-533 a RN-535: uma rodada. `o.tenantId` (só os testes) limita a um tenant; `appUrl` monta o link do e-mail. Um tenant com
 * erro não para os outros, e um envio com erro não para o resto do tenant (o próximo ciclo tenta de novo).
 */
export async function processarQuestionariosAutomaticos(db: Db, agora: Date, o: { appUrl: string; tenantId?: string }): Promise<ResultadoAutomatico> {
  const r: ResultadoAutomatico = { criados: 0, remarcados: 0, realinhados: 0, expirados: 0, cancelados: 0, falhas: 0 };
  const tenantIds = o.tenantId ? [o.tenantId] : (await listarTenantsParaVarredura(db)).map((t) => t.id);
  for (const tenantId of tenantIds) {
    const ctx: TenantContext = { tenantId, role: 'worker' };
    const falha = (err: unknown, etapa: string, id?: string) => {
      r.falhas++;
      logger.warn({ err: nomeDoErro(err), sqlstate: sqlstateDoErro(err), tenantId, etapa, ...(id ? { id } : {}) }, 'falha no envio automático de questionário');
    };
    // QP-D52: (a) numa transação; só depois do COMMIT dela, a manutenção noutra
    try {
      await withTenant(ctx, (tx) => criar(tx, tenantId, agora, o.appUrl, r, falha), db);
    } catch (err) {
      falha(err, 'criar');
    }
    try {
      await withTenant(ctx, (tx) => manter(tx, agora, r, falha), db);
    } catch (err) {
      falha(err, 'manter');
    }
  }
  if (r.criados || r.remarcados || r.realinhados || r.expirados || r.cancelados || r.falhas) logger.info({ ...r }, 'questionários automáticos');
  return r;
}

type Falha = (err: unknown, etapa: string, id?: string) => void;

/** O modelo automático do consultório, como `modeloAutomaticoNaTransacao` o devolve. */
type ModeloAutomatico = NonNullable<Awaited<ReturnType<typeof modeloAutomaticoNaTransacao>>>;

/**
 * RN-533: a consulta do lote — um paciente por vez (a consulta mais próxima), as consultas mais próximas primeiro, até
 * `LOTE_POR_TENANT`. Sem travas (leitura comum). Exportada só para o teste de plano (`EXPLAIN` sem estatísticas).
 */
export function consultaDoLote(tx: Tx, modelo: ModeloAutomatico, agora: Date) {

  const doPaciente = eq(questionarioEnvios.patientId, appointments.patientId);
  const desteModelo = and(doPaciente, eq(questionarioEnvios.modeloId, modelo.id));
  const respondidoDesteModelo = and(desteModelo, eq(questionarioEnvios.situacao, 'respondido'));
  // RN-535 (1), QP-D10: o envio aberto de consulta cancelada com remarcação que serve vai para a consulta nova na manutenção
  // desta rodada; um envio novo agora (para a nova ou outra consulta do paciente) mandaria um segundo e-mail e mataria o link.
  // O conjunto de pacientes nessa situação não depende da consulta candidata: sai UMA vez por rodada (subconsulta sem
  // correlação, que o planner executa uma só vez e liga por anti-junção), não por consulta candidata. Correlacionada por
  // `patient_id`, a consulta × envio aberto × consulta nova era refeita para cada consulta visitada — sem estatísticas
  // (tabelas recém-carregadas) o planner a escolhia em nested loops: ~8 milhões de visitas para 200 pacientes.
  const remarcacaoPendente = tx
    .select({ patientId: questionarioEnvios.patientId })
    .from(questionarioEnvios)
    .innerJoin(antiga, daAntiga)
    .innerJoin(nova, novaQueServe(agora))
    .where(and(eq(questionarioEnvios.situacao, 'enviado'), eq(antiga.status, 'cancelada')))
    .groupBy(questionarioEnvios.patientId)
    .as('remarcacao_pendente');
  const semRemarcacaoPendente = notExists(tx.select({ x: sql`1` }).from(remarcacaoPendente).where(eq(remarcacaoPendente.patientId, appointments.patientId)));
  const regra =
    modelo.quando === 'primeira'
      ? // `primeira`: sem atendimento registrado, sem envio respondido deste modelo e sem envio aberto dele (ENVIO_VISIVEL;
        // decisão da orquestradora de 24/11: com duas consultas na janela, o paciente não recebe o segundo enquanto o primeiro
        // está aberto)
        and(
          notExists(tx.select({ x: sql`1` }).from(consultations).where(eq(consultations.patientId, appointments.patientId))),
          notExists(tx.select({ x: sql`1` }).from(questionarioEnvios).where(respondidoDesteModelo)),
          notExists(tx.select({ x: sql`1` }).from(questionarioEnvios).where(and(desteModelo, ENVIO_VISIVEL(agora)))),
        )
      : // `todas`: sem envio deste modelo respondido nos 7 dias anteriores nem aberto (ENVIO_VISIVEL)
        and(
          notExists(tx.select({ x: sql`1` }).from(questionarioEnvios).where(and(respondidoDesteModelo, gt(questionarioEnvios.respondidoEm, new Date(agora.getTime() - DIAS_SEM_REPETIR * DIA_MS))))),
          notExists(tx.select({ x: sql`1` }).from(questionarioEnvios).where(and(desteModelo, ENVIO_VISIVEL(agora)))),
        );
  // um por paciente (a consulta mais próxima), e o lote pelas consultas mais próximas
  const porPaciente = tx
    .selectDistinctOn([appointments.patientId], { appointmentId: appointments.id, patientId: appointments.patientId, inicio: appointments.inicio })
    .from(appointments)
    .innerJoin(patients, and(eq(patients.tenantId, appointments.tenantId), eq(patients.id, appointments.patientId)))
    .where(
      and(
        // lista positiva (RN-533): `solicitada` (Plano 23), `cancelada`, `realizada` e `faltou` ficam fora
        inArray(appointments.status, ATIVAS),
        gt(appointments.inicio, agora),
        lte(appointments.inicio, new Date(agora.getTime() + modelo.dias * DIA_MS)),
        eq(patients.status, 'ativo'),
        isNull(patients.anonimizadoEm),
        sql`btrim(coalesce(${patients.email}, '')) <> ''`,
        // sem envio da consulta, em qualquer situação: um cancelado pela nutricionista não volta sozinho
        notExists(tx.select({ x: sql`1` }).from(questionarioEnvios).where(eq(questionarioEnvios.appointmentId, appointments.id))),
        semRemarcacaoPendente,
        regra,
      ),
    )
    .orderBy(appointments.patientId, asc(appointments.inicio), asc(appointments.id))
    .as('por_paciente');
  return tx.select().from(porPaciente).orderBy(asc(porPaciente.inicio), asc(porPaciente.appointmentId)).limit(LOTE_POR_TENANT);
}

/** (a) RN-533: os envios que faltam, só no consultório `ativa` com modelo automático. */
async function criar(tx: Tx, tenantId: string, agora: Date, appUrl: string, r: ResultadoAutomatico, falha: Falha): Promise<void> {
  // leitura comum, sem trava (QP-D52): o consultório suspenso não manda e-mail em nome de ninguém
  const [t] = await tx.select({ status: tenants.status, dadosEliminadosEm: tenants.dadosEliminadosEm, ...COLUNAS_DA_ASSINATURA }).from(tenants).where(eq(tenants.id, tenantId));
  if (!t || acessoDoConsultorio(t) !== 'aberto') return; // E2-05: nem o consultório fora de uso
  // Planos e Cobrança (E1-03): só o criar pula; a manutenção dos envios já feitos segue no mesmo laço
  if (!podeUsar(t, 'questionarios_pre_consulta')) return;
  const modelo = await modeloAutomaticoNaTransacao(tx);
  if (!modelo) return;
  const snapshot = snapshotDoModelo(modelo);

  const lote = await consultaDoLote(tx, modelo, agora);

  for (const c of lote) {
    try {
      const criou = await tx.transaction(async (sp) => {
        // o prazo é o início da consulta lido pelo banco (sem perder microssegundos no Date); `enviado_em` vem do gatilho
        const [e] = await sp
          .insert(questionarioEnvios)
          .values({
            tenantId,
            patientId: c.patientId,
            appointmentId: c.appointmentId,
            modeloId: modelo.id,
            modeloSnapshot: snapshot,
            origem: 'automatico',
            enviadoPor: null,
            expiraEm: sql`(select ${appointments.inicio} from ${appointments} where ${appointments.id} = ${c.appointmentId})`,
          })
          .onConflictDoNothing(UM_POR_CONSULTA)
          .returning({ id: questionarioEnvios.id, enviadoEm: questionarioEnvios.enviadoEm, expiraEm: questionarioEnvios.expiraEm });
        if (!e) return false; // outra rodada (ou a nutricionista) chegou antes: nada de aviso
        // avisarEnvio não reconfere: o titular e a consulta como estão agora (o gatilho já esperou o bloqueio em curso)
        const [x] = await sp
          .select({ nome: patients.nome, email: patients.email, userId: patients.userId, status: patients.status, anonimizadoEm: patients.anonimizadoEm, consulta: appointments.status, inicio: appointments.inicio })
          .from(patients)
          .innerJoin(appointments, and(eq(appointments.tenantId, patients.tenantId), eq(appointments.patientId, patients.id)))
          .where(and(eq(patients.id, c.patientId), eq(appointments.id, c.appointmentId)));
        if (!x || impedimentoDoPaciente(x) || !ATIVAS.includes(x.consulta) || x.inicio.getTime() <= agora.getTime()) throw new Desistiu();
        await avisarEnvio(sp, {
          tenantId,
          paciente: { id: c.patientId, nome: x.nome, email: x.email, userId: x.userId },
          envioId: e.id,
          emitidoEm: e.enviadoEm,
          consultaInicio: x.inicio,
          expiraEm: e.expiraEm,
          agora,
          appUrl,
        });
        return true;
      });
      if (criou) r.criados++;
    } catch (err) {
      // titular bloqueado no meio da rodada (42501 do gatilho) e afins: só este envio volta (ROLLBACK TO SAVEPOINT)
      if (!(err instanceof Desistiu)) falha(err, 'criar', c.appointmentId);
    }
  }
}

/**
 * RN-559: o envio ainda `enviado` e a consulta que o UPDATE vai ler (a nova na remarcação, a atual nos outros passos; nula →
 * só o envio), travados nesta ordem para esta mudança **sem esperar**: se outra transação está com o envio (o UPDATE único
 * dos envios do bloqueio, a resposta, o cancelamento pela nutricionista) ou com a consulta FOR UPDATE (o bloqueio, em
 * `cancelarFuturasPelaExclusao`, antes de chegar aos envios), fica para a próxima rodada. A manutenção segura as linhas que já
 * mudou até o COMMIT; esperar uma linha alheia fecharia um ciclo com quem já espera uma delas (40P01). A consulta vai
 * `FOR KEY SHARE`, a mesma trava do gatilho e da FK: não barra a agenda que só muda status ou horário (`NO KEY UPDATE`).
 */
async function pegarEnvio(sp: Tx, id: string, consultaId: string | null): Promise<boolean> {
  const envio = await sp
    .select({ id: questionarioEnvios.id })
    .from(questionarioEnvios)
    .where(and(eq(questionarioEnvios.id, id), eq(questionarioEnvios.situacao, 'enviado')))
    .for('update', { skipLocked: true });
  if (!envio.length) return false;
  if (!consultaId) return true;
  const consulta = await sp.select({ id: appointments.id }).from(appointments).where(eq(appointments.id, consultaId)).for('key share', { skipLocked: true });
  return consulta.length > 0;
}

/** `pegarEnvio` não conseguiu: o SAVEPOINT volta e solta o envio já pego (não fica preso até o COMMIT da rodada). */
class Pulou extends Error {
  override name = 'Pulou';
}

/** Um passo da manutenção no seu SAVEPOINT, com o envio e a consulta pegos por `pegarEnvio`; devolve se mudou a linha. */
async function noSavepoint(tx: Tx, id: string, consultaId: string | null, fn: (sp: Tx) => Promise<{ id: string }[]>): Promise<boolean> {
  try {
    return await tx.transaction(async (sp) => {
      if (!(await pegarEnvio(sp, id, consultaId))) throw new Pulou();
      return (await fn(sp)).length > 0;
    });
  } catch (err) {
    if (err instanceof Pulou) return false;
    throw err;
  }
}

/** (c) / (d) RN-534, RN-535: cancelado pela consulta cancelada, sem autora (`cancelado_em` vem do gatilho). */
const cancelarPelaConsulta = (sp: Tx, id: string, agora: Date) =>
  sp
    .update(questionarioEnvios)
    .set({ situacao: 'cancelado', canceladoEm: agora, canceladoPor: null, canceladoMotivo: 'consulta_cancelada', updatedAt: agora })
    .where(and(eq(questionarioEnvios.id, id), eq(questionarioEnvios.situacao, 'enviado')))
    .returning({ id: questionarioEnvios.id });

/** (d)–(c): os envios `enviado` existentes, com ou sem modelo automático, também no consultório suspenso. */
async function manter(tx: Tx, agora: Date, r: ResultadoAutomatico, falha: Falha): Promise<void> {
  const novaDaRemarcacao = novaQueServe(agora);
  // (d) RN-535 (1): o envio aberto da consulta cancelada passa para a consulta nova (a mais próxima, se houver mais de uma)
  const remarcadas = await tx
    .selectDistinctOn([questionarioEnvios.id], {
      id: questionarioEnvios.id,
      antiga: antiga.id,
      nova: nova.id,
      novaTemEnvio: sql<boolean>`exists (select 1 from ${questionarioEnvios} as "ocupante" where "ocupante"."tenant_id" = ${nova.tenantId} and "ocupante"."appointment_id" = ${nova.id})`,
    })
    .from(questionarioEnvios)
    .innerJoin(antiga, daAntiga)
    .innerJoin(nova, novaDaRemarcacao)
    .where(and(eq(questionarioEnvios.situacao, 'enviado'), eq(antiga.status, 'cancelada')))
    .orderBy(questionarioEnvios.id, asc(nova.inicio), asc(nova.id));
  for (const e of remarcadas) {
    try {
      if (!e.novaTemEnvio) {
        try {
          if (
            await noSavepoint(tx, e.id, e.nova, (sp) =>
              sp
                .update(questionarioEnvios)
                .set({ appointmentId: e.nova, expiraEm: sql`(select ${appointments.inicio} from ${appointments} where ${appointments.id} = ${e.nova})`, updatedAt: agora })
                .where(and(eq(questionarioEnvios.id, e.id), eq(questionarioEnvios.situacao, 'enviado'), eq(questionarioEnvios.appointmentId, e.antiga)))
                .returning({ id: questionarioEnvios.id }),
            )
          )
            r.remarcados++;
          continue;
        } catch (err) {
          // a nutricionista enviou um questionário para a consulta nova no meio da rodada: o antigo é cancelado
          if (!consultaOcupada(err)) throw err;
        }
      }
      if (await noSavepoint(tx, e.id, e.antiga, (sp) => cancelarPelaConsulta(sp, e.id, agora))) r.cancelados++;
    } catch (err) {
      falha(err, 'remarcar', e.id);
    }
  }

  // (e) RN-535 (2), QP-D53: a consulta movida na mesma linha — o prazo acompanha o início novo, se ainda é futuro
  const consulta = alias(appointments, 'consulta');
  const consultaMovidaQueServe = and(
    eq(consulta.tenantId, questionarioEnvios.tenantId),
    eq(consulta.id, questionarioEnvios.appointmentId),
    inArray(consulta.status, ATIVAS),
    gt(consulta.inicio, agora),
    gt(consulta.inicio, questionarioEnvios.enviadoEm),
  );
  const movidas = await tx
    .select({ id: questionarioEnvios.id, consulta: consulta.id })
    .from(questionarioEnvios)
    .innerJoin(consulta, consultaMovidaQueServe)
    .where(and(eq(questionarioEnvios.situacao, 'enviado'), ne(consulta.inicio, questionarioEnvios.expiraEm)))
    .orderBy(asc(questionarioEnvios.id));
  for (const e of movidas) {
    try {
      const mudou = await noSavepoint(tx, e.id, e.consulta, (sp) =>
        sp
          .update(questionarioEnvios)
          .set({
            expiraEm: sql`(select ${appointments.inicio} from ${appointments} where ${appointments.tenantId} = ${questionarioEnvios.tenantId} and ${appointments.id} = ${questionarioEnvios.appointmentId})`,
            updatedAt: agora,
          })
          // relido no UPDATE: a consulta cancelada ou já começada no meio da rodada fica para (b) e (c)
          .where(and(eq(questionarioEnvios.id, e.id), eq(questionarioEnvios.situacao, 'enviado'), exists(tx.select({ x: sql`1` }).from(consulta).where(consultaMovidaQueServe))))
          .returning({ id: questionarioEnvios.id }),
      );
      if (mudou) r.realinhados++;
    } catch (err) {
      falha(err, 'realinhar', e.id);
    }
  }

  // (b) RN-534: vencido — `expira_em` passou ou a consulta já começou (o gatilho confere pelo relógio do banco)
  const vencidos = await tx
    .select({ id: questionarioEnvios.id, consulta: questionarioEnvios.appointmentId })
    .from(questionarioEnvios)
    .leftJoin(consulta, and(eq(consulta.tenantId, questionarioEnvios.tenantId), eq(consulta.id, questionarioEnvios.appointmentId)))
    .where(and(eq(questionarioEnvios.situacao, 'enviado'), or(lte(questionarioEnvios.expiraEm, agora), lte(consulta.inicio, agora))))
    .orderBy(asc(questionarioEnvios.id));
  for (const e of vencidos) {
    try {
      // a consulta só é lida pelo gatilho quando o prazo ainda não passou, mas vai junto sempre (nunca esperar por ela)
      const mudou = await noSavepoint(tx, e.id, e.consulta, (sp) =>
        sp
          .update(questionarioEnvios)
          .set({ situacao: 'expirado', updatedAt: agora })
          .where(and(eq(questionarioEnvios.id, e.id), eq(questionarioEnvios.situacao, 'enviado')))
          .returning({ id: questionarioEnvios.id }),
      );
      if (mudou) r.expirados++;
    } catch (err) {
      falha(err, 'expirar', e.id);
    }
  }

  // (c) RN-534: consulta cancelada sem remarcação que sirva (QP-D59: o gatilho só aceita com a consulta em `cancelada`)
  const cancelados = await tx
    .select({ id: questionarioEnvios.id, consulta: antiga.id })
    .from(questionarioEnvios)
    .innerJoin(antiga, daAntiga)
    .where(and(eq(questionarioEnvios.situacao, 'enviado'), eq(antiga.status, 'cancelada'), notExists(tx.select({ x: sql`1` }).from(nova).where(novaDaRemarcacao))))
    .orderBy(asc(questionarioEnvios.id));
  for (const e of cancelados) {
    try {
      if (await noSavepoint(tx, e.id, e.consulta, (sp) => cancelarPelaConsulta(sp, e.id, agora))) r.cancelados++;
    } catch (err) {
      falha(err, 'cancelar', e.id);
    }
  }
}
