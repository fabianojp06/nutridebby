import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { patients } from './pacientes';
import { tenants } from './platform';

/**
 * Plano 29 (spec §9.1, RN-601 a RN-607, RN-612): tarefas da equipe do consultório, ligadas ou não a um paciente. Só a equipe
 * (staff_only: o paciente nunca vê, nem as próprias; recebe as dele pela exportação). Com paciente, as escritas viram
 * `audit_log` (entidade `tarefas`); sem paciente, a linha de auditoria sai com `patient_id` nulo. `criada_por` e
 * `concluida_por`/`concluida_em` vêm do gatilho tarefas_regras (a usuária da sessão e o relógio do banco) e não têm FK para
 * `user` (molde do Plano 20: a semente do E2E recria as contas). Paciente bloqueado ou anonimizado: o gatilho recusa a
 * escrita da sessão `nutri` (TN-D72); a anonimização apaga as linhas no contexto `worker` (sem SECURITY DEFINER, TN-D41).
 */
export const tarefas = pgTable(
  'tarefas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    patientId: uuid('patient_id'),
    titulo: text('titulo').notNull(),
    detalhes: text('detalhes'),
    prazo: date('prazo', { mode: 'string' }),
    concluidaEm: timestamp('concluida_em', { withTimezone: true }),
    concluidaPor: uuid('concluida_por'),
    criadaPor: uuid('criada_por').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('tarefas_titulo', sql`char_length(${t.titulo}) between 1 and 200`),
    check('tarefas_detalhes', sql`${t.detalhes} is null or char_length(${t.detalhes}) <= 2000`),
    check('tarefas_conclusao', sql`(${t.concluidaEm} is null) = (${t.concluidaPor} is null)`),
    // NO ACTION: a anonimização apaga as tarefas antes (RN-612) e não apaga a linha de `patients`
    foreignKey({ columns: [t.tenantId, t.patientId], foreignColumns: [patients.tenantId, patients.id], name: 'tarefas_paciente_fk' }),
    // lista "Abertas"/"Para hoje"/"Atrasadas" e contador do menu (RN-605, RN-606)
    index('tarefas_abertas_idx').on(t.tenantId, t.prazo).where(sql`${t.concluidaEm} is null`),
    // lista "Concluídas" (concluida_em desc)
    index('tarefas_concluidas_idx').on(t.tenantId, t.concluidaEm.desc()).where(sql`${t.concluidaEm} is not null`),
    // seção da ficha, filtro por paciente e a limpeza da anonimização
    index('tarefas_paciente_idx').on(t.tenantId, t.patientId).where(sql`${t.patientId} is not null`),
  ],
);
export type TarefaRow = typeof tarefas.$inferSelect;

/**
 * Plano 29 (spec §9.2, RN-610): notas gerais do consultório — sem paciente (sem coluna), só a equipe (staff_only), sem
 * auditoria. `criada_por` e `atualizada_por` vêm do gatilho notas_regras (a usuária da sessão); sem FK para `user`.
 */
export const notas = pgTable(
  'notas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    titulo: text('titulo').notNull(),
    texto: text('texto').notNull(),
    fixada: boolean('fixada').notNull().default(false),
    criadaPor: uuid('criada_por').notNull(),
    atualizadaPor: uuid('atualizada_por').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('notas_titulo', sql`char_length(${t.titulo}) between 1 and 120`),
    check('notas_texto', sql`char_length(${t.texto}) between 1 and 10000`),
    // ordem da lista: fixadas primeiro, depois a mais recente (RN-610)
    index('notas_lista_idx').on(t.tenantId, t.fixada.desc(), t.updatedAt.desc()),
  ],
);
export type NotaRow = typeof notas.$inferSelect;
