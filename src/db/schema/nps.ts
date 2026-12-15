import { sql } from 'drizzle-orm';
import { check, foreignKey, index, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { appointments } from './agenda';
import { patients } from './pacientes';
import { tenants } from './platform';

/**
 * PD-135 (spec docs/superpowers/specs/2026-12-15-nutridebby-nps-design.md): a pesquisa de satisfação (NPS) enviada ao paciente
 * com conta ~24 h depois de uma consulta `realizada`. Uma linha por envio; o paciente só responde (nota 0–10 e motivo opcional)
 * ou dispensa ("Agora não"), antes de `expira_em` — UPDATE na própria linha, pelo gatilho `nps_envios_regras` (custom
 * rls_nps_envios). INSERT só pelo envio automático (worker), sob a trava do titular e a regra dos 90 dias (RN-NPS-03).
 * Nunca se apaga (REVOKE DELETE, TRUNCATE): na anonimização só o `motivo` (texto livre) vai a nulo. Negada à recepção
 * (`recepcao_negada`) e fora da IA (guarda src/modules/nps/fora-da-ia.test.ts). Auditada como `nps` ("Pesquisa de
 * satisfação (NPS)"). Nada daqui é publicado (separado das opiniões do site, Plano 28).
 */
export const SITUACOES_NPS = ['enviada', 'respondida', 'dispensada', 'expirada'] as const;
export type SituacaoNps = (typeof SITUACOES_NPS)[number];

const lista = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(', '));

export const npsEnvios = pgTable(
  'nps_envios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    patientId: uuid('patient_id').notNull(),
    /** A consulta `realizada` que motivou o envio (uma pesquisa por consulta, no máximo). */
    appointmentId: uuid('appointment_id'),
    status: text('status').$type<SituacaoNps>().notNull().default('enviada'),
    /** Do relógio do banco (gatilho), nunca o valor mandado. */
    enviadoEm: timestamp('enviado_em', { withTimezone: true }).notNull().defaultNow(),
    /** `enviado_em` + 14 dias, gravado pelo gatilho no envio do worker. */
    expiraEm: timestamp('expira_em', { withTimezone: true }).notNull(),
    nota: smallint('nota'),
    /** Texto livre do paciente (até 500 caracteres): dado de saúde possível — nunca a log, e-mail, push, URL, IA ou site. */
    motivo: text('motivo'),
    /** Do relógio do banco (gatilho). */
    respondidoEm: timestamp('respondido_em', { withTimezone: true }),
    /** "Agora não": do relógio do banco (gatilho). */
    dispensadoEm: timestamp('dispensado_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.patientId], foreignColumns: [patients.tenantId, patients.id], name: 'nps_envios_paciente_fk' }),
    // MATCH SIMPLE: sem consulta, a FK não é conferida
    foreignKey({ columns: [t.tenantId, t.patientId, t.appointmentId], foreignColumns: [appointments.tenantId, appointments.patientId, appointments.id], name: 'nps_envios_consulta_fk' }),
    check('nps_envios_status_valido', sql`${t.status} in (${lista(SITUACOES_NPS)})`),
    check('nps_envios_prazo', sql`${t.expiraEm} > ${t.enviadoEm}`),
    check('nps_envios_nota_faixa', sql`${t.nota} is null or ${t.nota} between 0 and 10`),
    check('nps_envios_motivo_tamanho', sql`${t.motivo} is null or char_length(${t.motivo}) between 1 and 500`),
    check('nps_envios_resposta_coerente', sql`(${t.status} = 'respondida') = (${t.nota} is not null and ${t.respondidoEm} is not null)`),
    check('nps_envios_motivo_so_respondida', sql`${t.motivo} is null or ${t.status} = 'respondida'`),
    check('nps_envios_dispensa_coerente', sql`(${t.status} = 'dispensada') = (${t.dispensadoEm} is not null)`),
    // uma pesquisa por consulta (o envio automático é idempotente: ON CONFLICT DO NOTHING)
    uniqueIndex('nps_envios_uma_por_consulta').on(t.tenantId, t.appointmentId).where(sql`${t.appointmentId} is not null`),
    // no máximo uma aberta por paciente (a regra dos 90 dias já impede; o índice é a última defesa)
    uniqueIndex('nps_envios_uma_aberta').on(t.tenantId, t.patientId).where(sql`${t.status} = 'enviada'`),
    // a regra dos 90 dias e a ficha: as do paciente, as mais novas primeiro
    index('nps_envios_paciente_idx').on(t.tenantId, t.patientId, t.enviadoEm.desc()),
    // o worker: as abertas que vencem
    index('nps_envios_abertas_idx').on(t.tenantId, t.expiraEm).where(sql`${t.status} = 'enviada'`),
    // o relatório: as respondidas do período
    index('nps_envios_respondidas_idx').on(t.tenantId, t.respondidoEm).where(sql`${t.status} = 'respondida'`),
  ],
);
export type NpsEnvioRow = typeof npsEnvios.$inferSelect;

