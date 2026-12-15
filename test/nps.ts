import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { appointments } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import type { TenantDeTeste } from './pacientes';

/**
 * PD-135: ajudantes dos testes da pesquisa de satisfação (NPS). `owner` é o dono do banco (contexto vazio: o gatilho
 * nps_envios_regras deixa a semente gravar o que mandar, salvo o status inicial).
 */

/** Liga a pesquisa no consultório com a data pedida (o módulo grava o relógio do banco; o teste precisa do passado). */
export async function ligarNps(owner: Db, tenantId: string, desde = new Date('2020-01-01T00:00:00Z')): Promise<void> {
  await owner.execute(sql`update tenants set nps_ativado_em = ${desde.toISOString()}::timestamptz where id = ${tenantId}`);
}

/** Quantas consultas cada consultório já tem pelo ajudante (a agenda não aceita duas no mesmo horário). */
const porConsultorio = new Map<string, number>();

/**
 * Consulta `realizada` que terminou em `fim` (gravada pela sessão nutri, como a agenda faz). A agenda não aceita sobreposição:
 * a n-ésima consulta do mesmo consultório termina n × 65 min antes de `fim` (a 1ª, em `fim`).
 */
export async function consultaRealizada(db: Db, ctx: TenantContext, patientId: string, fimPedido: Date, minutos = 60): Promise<string> {
  const n = porConsultorio.get(ctx.tenantId) ?? 0;
  porConsultorio.set(ctx.tenantId, n + 1);
  const fim = new Date(fimPedido.getTime() - n * 65 * 60_000);
  const inicio = new Date(fim.getTime() - minutos * 60_000);
  const [c] = await withTenant(
    ctx,
    (tx) =>
      tx
        .insert(appointments)
        .values({ tenantId: ctx.tenantId, patientId, inicio, fim, modalidade: 'presencial', origem: 'nutri', status: 'realizada' })
        .returning({ id: appointments.id }),
    db,
  );
  return c.id;
}

/** A pesquisa gravada pelo dono (contexto vazio): `enviada`, com as datas pedidas (sem consulta). */
export async function pesquisaDireta(owner: Db, T: Pick<TenantDeTeste, 'tenantId'>, patientId: string, o: { enviadoEm?: Date; expiraEm?: Date; appointmentId?: string | null } = {}): Promise<string> {
  const enviado = o.enviadoEm ?? new Date();
  const expira = o.expiraEm ?? new Date(enviado.getTime() + 14 * 86_400_000);
  const { rows } = await owner.execute<{ id: string }>(sql`
    insert into nps_envios (tenant_id, patient_id, appointment_id, enviado_em, expira_em, created_at)
    values (${T.tenantId}, ${patientId}, ${o.appointmentId ?? null}, ${enviado.toISOString()}::timestamptz, ${expira.toISOString()}::timestamptz, ${enviado.toISOString()}::timestamptz)
    returning id`);
  return rows[0].id;
}

/** A linha como está no banco (dono, sem RLS). */
export async function lerPesquisa(owner: Db, id: string): Promise<{ status: string; nota: number | null; motivo: string | null; respondido_em: Date | null; dispensado_em: Date | null; expira_em: Date; enviado_em: Date } | undefined> {
  const { rows } = await owner.execute<{ status: string; nota: number | null; motivo: string | null; respondido_em: Date | null; dispensado_em: Date | null; expira_em: Date; enviado_em: Date }>(
    sql`select status, nota, motivo, respondido_em, dispensado_em, expira_em, enviado_em from nps_envios where id = ${id}`,
  );
  const l = rows[0];
  if (!l) return undefined;
  const data = (v: Date | string | null) => (v === null ? null : new Date(v));
  return { ...l, respondido_em: data(l.respondido_em), dispensado_em: data(l.dispensado_em), expira_em: new Date(l.expira_em), enviado_em: new Date(l.enviado_em) };
}

/** A pesquisa antiga, já vencida e expirada pela manutenção (o dono passa pelo gatilho: o prazo já passou). */
export async function pesquisaExpirada(owner: Db, T: Pick<TenantDeTeste, 'tenantId'>, patientId: string, enviadoEm: Date): Promise<string> {
  const id = await pesquisaDireta(owner, T, patientId, { enviadoEm, expiraEm: new Date(enviadoEm.getTime() + 14 * 86_400_000) });
  await owner.execute(sql`update nps_envios set status = 'expirada' where id = ${id}`);
  return id;
}

/**
 * Resposta já gravada numa data do passado (para os relatórios): o dono grava a linha `respondida` com o gatilho desligado
 * (`session_replication_role = replica`, só nesta transação) — a resposta do paciente pega sempre o relógio do banco.
 */
export async function respostaDireta(owner: Db, T: Pick<TenantDeTeste, 'tenantId'>, patientId: string, o: { nota: number; motivo?: string | null; respondidoEm: Date }): Promise<string> {
  const enviado = new Date(o.respondidoEm.getTime() - 86_400_000);
  return owner.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    const { rows } = await tx.execute<{ id: string }>(sql`
      insert into nps_envios (tenant_id, patient_id, status, enviado_em, expira_em, nota, motivo, respondido_em, created_at)
      values (${T.tenantId}, ${patientId}, 'respondida', ${enviado.toISOString()}::timestamptz, ${new Date(enviado.getTime() + 14 * 86_400_000).toISOString()}::timestamptz,
              ${o.nota}, ${o.motivo ?? null}, ${o.respondidoEm.toISOString()}::timestamptz, ${enviado.toISOString()}::timestamptz)
      returning id`);
    return rows[0].id;
  });
}
