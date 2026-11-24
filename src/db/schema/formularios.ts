import { sql } from 'drizzle-orm';
import { check, foreignKey, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { anamnesisTemplates } from './pacientes';
import { storedFiles, tenants } from './platform';

/** Plano 29 (RN-622, TN-D49): os tipos de formulário em branco. `questionario` já no PR 1 (o Plano 27 guarda o modelo em `anamnesis_templates`). */
export const TIPOS_DE_FORMULARIO = ['anamnese', 'avaliacao_fisica', 'questionario'] as const;
export type TipoDeFormulario = (typeof TIPOS_DE_FORMULARIO)[number];

/** Plano 29 (RN-622, RN-623, TN-D50): situação do pedido de PDF. */
export const STATUS_DO_FORMULARIO = ['pendente', 'pronto', 'falhou', 'sem_cota'] as const;
export type StatusDoFormulario = (typeof STATUS_DO_FORMULARIO)[number];

const lista = (valores: readonly string[]) => sql.raw(valores.map((v) => `'${v}'`).join(', '));

/**
 * Plano 29 (spec §9.3, RN-622 a RN-627): um pedido de PDF de formulário em branco por (consultório, tipo, modelo) — a
 * avaliação física não tem modelo (`NULLS NOT DISTINCT`: uma linha por consultório). Sem paciente, só a equipe (staff_only),
 * sem auditoria. O ponteiro do PDF (`pdf_path`, FK `NO ACTION` para `stored_files`, regra 9) é gravado só pelo worker no
 * `registrar` de `salvarArquivo`; a sessão `nutri` só pede (`pendente`, `chave`, `pedido_por`, `pedido_em`) — gatilho
 * formularios_impressao_regras. `pedido_por` sem FK para `user` (a semente do E2E recria as contas).
 */
export const formulariosImpressao = pgTable(
  'formularios_impressao',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    tipo: text('tipo').$type<TipoDeFormulario>().notNull(),
    modeloId: uuid('modelo_id'),
    chave: text('chave').notNull(),
    status: text('status').$type<StatusDoFormulario>().notNull().default('pendente'),
    pdfPath: text('pdf_path').references(() => storedFiles.caminho),
    pedidoEm: timestamp('pedido_em', { withTimezone: true }).notNull().defaultNow(),
    geradoEm: timestamp('gerado_em', { withTimezone: true }),
    pedidoPor: uuid('pedido_por'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('formularios_impressao_tipo', sql`${t.tipo} in (${lista(TIPOS_DE_FORMULARIO)})`),
    check('formularios_impressao_status', sql`${t.status} in (${lista(STATUS_DO_FORMULARIO)})`),
    check('formularios_impressao_modelo', sql`(${t.tipo} = 'avaliacao_fisica') = (${t.modeloId} is null)`),
    // o PDF é do próprio consultório; pronto sempre aponta para um PDF (a limpeza apaga a linha, nunca anula o ponteiro, RN-627)
    check(
      'formularios_impressao_pdf',
      sql`(${t.pdfPath} is null or ${t.pdfPath} like ${t.tenantId}::text || '/formulario_pdf/%') and (${t.status} <> 'pronto' or ${t.pdfPath} is not null)`,
    ),
    // NO ACTION: modelo só se arquiva; a mesma FK para anamnese e questionário (a finalidade é do módulo, TN-D49)
    foreignKey({ columns: [t.tenantId, t.modeloId], foreignColumns: [anamnesisTemplates.tenantId, anamnesisTemplates.id], name: 'formularios_impressao_modelo_fk' }),
    unique('formularios_impressao_tipo_modelo_unique').on(t.tenantId, t.tipo, t.modeloId).nullsNotDistinct(),
  ],
);
export type FormularioImpressaoRow = typeof formulariosImpressao.$inferSelect;
