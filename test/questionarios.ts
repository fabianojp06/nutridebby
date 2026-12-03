import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { questionarioEnvios, type SnapshotQuestionario } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import type { Pergunta } from '@/modules/pacientes/anamnese-tipos';
import type { TenantDeTeste } from './pacientes';

/**
 * Plano 27, Tarefa 4: o envio do questionário pronto para responder, sem passar pelo `enviarQuestionario` (sem e-mail na
 * fila, snapshot à escolha do teste). INSERT pela sessão `nutri`, como o gatilho `questionario_envios_regras` exige.
 */
export const MOTIVO = 'b1f1a7d0-0000-4000-8000-000000000001';
export const REMEDIO = 'b1f1a7d0-0000-4000-8000-000000000002';
export const SINTOMAS = 'b1f1a7d0-0000-4000-8000-000000000003';
export const PERGUNTAS: Pergunta[] = [
  { id: MOTIVO, tipo: 'texto_longo', rotulo: 'Qual é o principal motivo da consulta?', obrigatoria: true },
  { id: REMEDIO, tipo: 'sim_nao', rotulo: 'Usa algum medicamento?', obrigatoria: false },
  { id: SINTOMAS, tipo: 'multipla_escolha', rotulo: 'Sente algum destes?', obrigatoria: false, opcoes: ['Azia', 'Cansaço', 'Inchaço'] },
];
/** O nome do modelo é marcador: nunca pode aparecer na página do link, na lista do portal, no `<title>`, em log ou fila. */
export const NOME_MARCADOR = 'Questionário gestante MARCADOR-MODELO-527';
export const SNAPSHOT: SnapshotQuestionario = { nome: NOME_MARCADOR, introducao: 'Responda com calma.', perguntas: PERGUNTAS };
export const RESPOSTAS_OK = { [MOTIVO]: 'Emagrecer com saúde', [REMEDIO]: 'nao', [SINTOMAS]: ['Azia'] };

export async function envioDireto(
  db: Db,
  T: TenantDeTeste,
  patientId: string,
  o: { snapshot?: SnapshotQuestionario; appointmentId?: string | null; expiraEm?: Date } = {},
): Promise<string> {
  const [e] = await withTenant(
    T.ctx,
    (tx) =>
      tx
        .insert(questionarioEnvios)
        .values({
          tenantId: T.tenantId,
          patientId,
          appointmentId: o.appointmentId ?? null,
          modeloSnapshot: o.snapshot ?? SNAPSHOT,
          origem: 'nutri',
          enviadoPor: T.nutriId,
          expiraEm: o.expiraEm ?? new Date(Date.now() + 7 * 86_400_000),
        })
        .returning({ id: questionarioEnvios.id }),
    db,
  );
  return e.id;
}

/** A linha como está no banco (dono, sem RLS). */
export const lerEnvio = async (owner: Db, id: string) => (await owner.select().from(questionarioEnvios).where(eq(questionarioEnvios.id, id)))[0];

/** As leituras auditadas (acao 'ler') do paciente, com o ator e o IP. */
export const leiturasDo = async (owner: Db, patientId: string) =>
  (
    await owner.execute<{ entidade: string; entidade_id: string; ator: string | null; ip: string | null }>(
      sql`select entidade, entidade_id, actor_user_id as ator, ip from audit_log where patient_id = ${patientId} and acao = 'ler' order by criado_em`,
    )
  ).rows;

/** Uma conexão própria com o contexto da sessão (transação aberta), para segurar travas nos testes de concorrência. */
export async function conexaoCom(pool: { connect(): Promise<PoolClient> }, ctx: TenantContext): Promise<PoolClient> {
  const c = await pool.connect();
  await c.query('begin');
  await c.query(
    `select set_config('app.tenant_id', $1, true), set_config('app.role', $2, true), set_config('app.patient_id', $3, true), set_config('app.user_id', $4, true)`,
    [ctx.tenantId, ctx.role, ctx.patientId ?? '', ctx.actorUserId ?? ''],
  );
  return c;
}

/** Espera alguma conexão ficar parada numa trava, com a consulta que casa com `trecho` (até ~10 s). */
export async function esperarTravaDe(owner: { query(q: string, p?: unknown[]): Promise<{ rows: { n: number }[] }> }, trecho: string) {
  for (let i = 0; i < 400; i++) {
    const { rows } = await owner.query(`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query ilike $1`, [trecho]);
    if (rows[0].n > 0) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`nenhuma conexão esperou a trava (${trecho})`);
}

/** IP único por teste (o limite do link é por IP; a chave guarda só o HMAC). */
export const ipDeTeste = () => `10.9.127.${Math.floor(Math.random() * 250)}-${randomUUID().slice(0, 8)}`;

/**
 * Plano 23 no Plano 27 (rebase do PR 2): liga a chave "confirmar pedidos" do consultório (só a sessão `nutri` muda,
 * `tenants_agenda_da_equipe`) e grava, na sessão do paciente, o pedido que o gatilho `appointments_regras_pedido` faz nascer
 * `solicitada` (RN-421). Com `remarcadaDe`, a consulta de origem é cancelada pelo paciente numa transação anterior: o
 * marcador `app.agenda_remarcavel` é local a ela, então a "remarcação" vira pedido, não consulta marcada.
 */
export async function pedidoDoPaciente(db: Db, T: TenantDeTeste, patientId: string, inicio: Date, o: { remarcadaDe?: string } = {}): Promise<string> {
  await withTenant(T.ctx, (tx) => tx.execute(sql`update tenants set agenda_confirmar_pedidos = true where id = ${T.tenantId}`), db);
  const ctx: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId, actorUserId: randomUUID() };
  if (o.remarcadaDe)
    await withTenant(ctx, (tx) => tx.execute(sql`update appointments set status = 'cancelada', cancelado_por = 'paciente', cancelada_em = now() where id = ${o.remarcadaDe}`), db);
  const fim = new Date(inicio.getTime() + 30 * 60_000);
  const [c] = (
    await withTenant(
      ctx,
      (tx) =>
        tx.execute(sql`insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem, status, remarcada_de)
          values (${T.tenantId}, ${patientId}, ${inicio.toISOString()}::timestamptz, ${fim.toISOString()}::timestamptz, 'presencial', 'paciente', 'agendada', ${o.remarcadaDe ?? null})
          returning id, status`),
      db,
    )
  ).rows as { id: string; status: string }[];
  if (c.status !== 'solicitada') throw new Error(`pedidoDoPaciente: nasceu ${c.status}`);
  return c.id;
}
