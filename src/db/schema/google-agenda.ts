import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './platform';

/** Plano 29 (spec §9.4, TN-D44): estados da conexão com o Google Agenda. */
export const ESTADOS_DA_CONEXAO = ['ativa', 'reconectar', 'desconectando'] as const;
export type EstadoDaConexao = (typeof ESTADOS_DA_CONEXAO)[number];

/** Plano 29 (RN-619): por que a conexão pede para conectar de novo (só com `reconectar`). */
export const MOTIVOS_DA_CONEXAO = ['token_revogado', 'agenda_apagada'] as const;
export type MotivoDaConexao = (typeof MOTIVOS_DA_CONEXAO)[number];

/** Plano 29 (spec §9.5): de onde vem o evento enviado ao Google. */
export const ORIGENS_DO_EVENTO = ['consulta', 'bloqueio'] as const;
export type OrigemDoEvento = (typeof ORIGENS_DO_EVENTO)[number];

const lista = (valores: readonly string[]) => sql.raw(valores.map((v) => `'${v}'`).join(', '));

/**
 * Plano 29 (spec §9.4, TN-D4, TN-D11, TN-D44): uma conexão com o Google Agenda por consultório, com o refresh token selado
 * (`sealSecret`, finalidade `google-agenda-refresh:{tenantId}`; só `src/modules/google-agenda/token.ts` lê a coluna, RN-638).
 * Só a equipe e o worker (staff_only), sem auditoria por linha (sem paciente). Colunas e transições por papel no gatilho
 * google_agenda_conexoes_regras; a sessão `nutri` não apaga (o worker apaga na desconexão, só com `desconectando`).
 * `conectado_por` e `enviar_nome_alterado_por` sem FK para `user` (a semente do E2E recria as contas).
 */
export const googleAgendaConexoes = pgTable(
  'google_agenda_conexoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    conectadoPor: uuid('conectado_por').notNull(),
    conectadoEm: timestamp('conectado_em', { withTimezone: true }).notNull().defaultNow(),
    googleEmail: text('google_email').notNull(),
    refreshTokenSelado: text('refresh_token_selado').notNull(),
    calendarioId: text('calendario_id').notNull(),
    enviarNome: boolean('enviar_nome').notNull().default(false),
    enviarNomeAlteradoEm: timestamp('enviar_nome_alterado_em', { withTimezone: true }),
    enviarNomeAlteradoPor: uuid('enviar_nome_alterado_por'),
    estado: text('estado').$type<EstadoDaConexao>().notNull(),
    motivo: text('motivo').$type<MotivoDaConexao>(),
    ultimoEnvioEm: timestamp('ultimo_envio_em', { withTimezone: true }),
    ultimaFalhaEm: timestamp('ultima_falha_em', { withTimezone: true }),
    falhandoDesde: timestamp('falhando_desde', { withTimezone: true }),
    avisoReconectarEm: timestamp('aviso_reconectar_em', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('google_agenda_conexoes_estado', sql`${t.estado} in (${lista(ESTADOS_DA_CONEXAO)})`),
    check('google_agenda_conexoes_motivo', sql`${t.motivo} is null or (${t.estado} = 'reconectar' and ${t.motivo} in (${lista(MOTIVOS_DA_CONEXAO)}))`),
    check('google_agenda_conexoes_selado', sql`${t.refreshTokenSelado} ~ '^v1\\.'`),
    check('google_agenda_conexoes_email', sql`char_length(${t.googleEmail}) between 1 and 320`),
    check('google_agenda_conexoes_calendario', sql`char_length(${t.calendarioId}) between 1 and 300`),
    // uma por consultório (TN-D4); alvo do `ON CONFLICT (tenant_id) DO NOTHING` do retorno do OAuth (RN-621)
    unique('google_agenda_conexoes_tenant_unique').on(t.tenantId),
  ],
);
export type GoogleAgendaConexaoRow = typeof googleAgendaConexoes.$inferSelect;

/**
 * Plano 29 (spec §9.5, RN-616, RN-617, TN-D71): registro técnico do que foi enviado ao Google — escrito só pelo worker
 * (gatilho google_agenda_eventos_do_worker); a sessão `nutri` só lê. `origem_id` sem FK (a varredura apaga no Google o
 * evento cuja origem sumiu). `conteudo_hash` nulo = intenção gravada antes da chamada ("pode existir no Google").
 */
export const googleAgendaEventos = pgTable(
  'google_agenda_eventos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    origem: text('origem').$type<OrigemDoEvento>().notNull(),
    origemId: uuid('origem_id').notNull(),
    calendarioId: text('calendario_id').notNull(),
    googleEventId: text('google_event_id').notNull(),
    conteudoHash: text('conteudo_hash'),
    comNome: boolean('com_nome').notNull().default(false),
    enviadoEm: timestamp('enviado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('google_agenda_eventos_origem', sql`${t.origem} in (${lista(ORIGENS_DO_EVENTO)})`),
    unique('google_agenda_eventos_origem_unique').on(t.tenantId, t.origem, t.origemId),
    // linhas da agenda antiga (outra calendario_id) contam como ausentes e saem da tabela (RN-616)
    index('google_agenda_eventos_calendario_idx').on(t.tenantId, t.calendarioId),
  ],
);
export type GoogleAgendaEventoRow = typeof googleAgendaEventos.$inferSelect;
