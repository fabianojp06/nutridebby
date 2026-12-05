import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, pgTable, smallint, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { jsonbSeguro } from '../jsonb-seguro';
import { anthropometry, patients } from './pacientes';
import { storedFiles, tenants } from './platform';

/**
 * Plano 21 (spec §9.2, RN-347 a RN-350, AF-D14): fotos e anexos (e o laudo do equipamento) de uma avaliação física. Só da
 * equipe (STAFF_ONLY; a sessão de paciente também não vê as linhas `avaliacao_foto`/`avaliacao_anexo` de `stored_files`,
 * AF-D58); auditada como `antropometria_arquivos`. Gatilhos (custom `rls_avaliacao_fisica`): `anthropometry_files_regras`
 * (só a sessão `nutri` grava; autoria, `created_at` e concordância pelo banco; titular não bloqueado; o arquivo apontado é
 * do mesmo paciente e do tipo certo), `anthropometry_files_imutavel` (sem UPDATE; o sem efeito passa) e
 * `anthropometry_files_sem_apagar` (AF-D62). FKs `NO ACTION` para a avaliação e para o arquivo: a linha sai no
 * `naMesmaTransacao` do `apagarArquivo` dela (regra 9), antes da avaliação.
 */
export const anthropometryFiles = pgTable(
  'anthropometry_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    patientId: uuid('patient_id').notNull(),
    anthropometryId: uuid('anthropometry_id').notNull(),
    tipo: text('tipo').notNull(),
    posicao: text('posicao'),
    arquivoPath: text('arquivo_path')
      .notNull()
      .references(() => storedFiles.caminho),
    /** O formato gravado (rótulo e nome no ZIP); a foto é sempre `jpg`. */
    formato: text('formato').notNull(),
    bytes: integer('bytes').notNull(),
    /** Só na foto, pelo gatilho (relógio do banco), quando o módulo manda preenchido (RN-348). */
    concordanciaEm: timestamp('concordancia_em', { withTimezone: true }),
    /** Gatilho: a usuária da sessão. Sem FK, como `exam_submissions.enviado_por`. */
    concordanciaPor: uuid('concordancia_por'),
    /** Gatilho: a usuária da sessão (o valor mandado pelo módulo é trocado). Sem FK. */
    criadoPor: uuid('criado_por').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.patientId], foreignColumns: [patients.tenantId, patients.id], name: 'anthropometry_files_paciente_fk' }),
    foreignKey({
      columns: [t.tenantId, t.patientId, t.anthropometryId],
      foreignColumns: [anthropometry.tenantId, anthropometry.patientId, anthropometry.id],
      name: 'anthropometry_files_avaliacao_fk',
    }),
    unique('anthropometry_files_arquivo_unique').on(t.arquivoPath),
    check('anthropometry_files_tipo_valido', sql`${t.tipo} in ('foto', 'anexo', 'laudo_equipamento')`),
    check('anthropometry_files_posicao_valida', sql`${t.posicao} is null or ${t.posicao} in ('frente', 'direita', 'esquerda', 'costas', 'livre')`),
    check('anthropometry_files_posicao_so_foto', sql`(${t.tipo} = 'foto') = (${t.posicao} is not null)`),
    check('anthropometry_files_formato_valido', sql`${t.formato} in ('jpg', 'png', 'pdf')`),
    check('anthropometry_files_foto_jpg', sql`${t.tipo} <> 'foto' or ${t.formato} = 'jpg'`),
    check('anthropometry_files_bytes_positivo', sql`${t.bytes} > 0`),
    // revisão do plano (17/11): no lugar do CHECK único da §9.2, que deixava passar anexo com meia concordância
    check('anthropometry_files_concordancia_so_foto', sql`(${t.tipo} = 'foto') = (${t.concordanciaEm} is not null)`),
    check('anthropometry_files_concordancia_par', sql`(${t.concordanciaEm} is null) = (${t.concordanciaPor} is null)`),
    // uma foto por posição (no máximo 5) e no máximo um laudo por avaliação
    uniqueIndex('anthropometry_files_posicao_unica').on(t.anthropometryId, t.posicao).where(sql`${t.tipo} = 'foto'`),
    uniqueIndex('anthropometry_files_laudo_unico').on(t.anthropometryId).where(sql`${t.tipo} = 'laudo_equipamento'`),
    index('anthropometry_files_avaliacao_idx').on(t.tenantId, t.patientId, t.anthropometryId),
  ],
);

export type AnthropometryFileRow = typeof anthropometryFiles.$inferSelect;

/**
 * Plano 21 (spec §9.3, RN-342, RN-343, AF-D31, AF-D55, AF-D57): a avaliação de antes de cada edição, com a justificativa.
 * Só de inclusão (`REVOKE UPDATE, DELETE, TRUNCATE`); sai só pela cascata da avaliação. `dados` é o OLD das colunas de
 * `COLUNAS_DA_VERSAO` (`antropometria-constantes.ts`). `alterado_por`/`alterado_em` pelo gatilho `anthropometry_versoes_regras`.
 * Na anonimização, só `app_anonimizar_avaliacoes` troca a justificativa pelo marcador e tira a chave `observacao` (AF-D48).
 */
export const anthropometryVersoes = pgTable(
  'anthropometry_versoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    patientId: uuid('patient_id').notNull(),
    anthropometryId: uuid('anthropometry_id').notNull(),
    versao: smallint('versao').notNull(),
    dados: jsonbSeguro('dados').$type<Record<string, unknown>>().notNull(),
    justificativa: text('justificativa').notNull(),
    /** Gatilho: a usuária da sessão. Sem FK. */
    alteradoPor: uuid('alterado_por').notNull(),
    /** Gatilho: `clock_timestamp()` (o default só existe para o tipo de inserção; o valor mandado é trocado). */
    alteradoEm: timestamp('alterado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.patientId], foreignColumns: [patients.tenantId, patients.id], name: 'anthropometry_versoes_paciente_fk' }),
    foreignKey({
      columns: [t.tenantId, t.patientId, t.anthropometryId],
      foreignColumns: [anthropometry.tenantId, anthropometry.patientId, anthropometry.id],
      name: 'anthropometry_versoes_avaliacao_fk',
    }).onDelete('cascade'),
    unique('anthropometry_versoes_versao_unique').on(t.anthropometryId, t.versao),
    check('anthropometry_versoes_versao_valida', sql`${t.versao} >= 1`),
    check('anthropometry_versoes_dados_objeto', sql`jsonb_typeof(${t.dados}) = 'object'`),
    check('anthropometry_versoes_justificativa_tamanho', sql`char_length(${t.justificativa}) between 5 and 500`),
    index('anthropometry_versoes_avaliacao_idx').on(t.tenantId, t.patientId, t.anthropometryId, t.versao),
  ],
);

export type AnthropometryVersaoRow = typeof anthropometryVersoes.$inferSelect;
