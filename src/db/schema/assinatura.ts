import { sql } from 'drizzle-orm';
import { boolean, check, date, index, numeric, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { jsonbSeguro } from '../jsonb-seguro';
import { tenants } from './platform';

// Planos e Cobrança, Entrega 2 (E2-01; plano docs/superpowers/plans/2026-12-30-nutrideby-planos-entrega-2.md, Task 1): as
// tabelas do motor da assinatura. RLS, gatilhos e REVOKEs na custom 0172 (assinatura_motor).

const lista = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(', '));

/**
 * Os avisos do ciclo, um por tipo e referência (spec §12.3). A máquina de estados (`src/modules/assinatura/maquina.ts`)
 * usa esta lista: mudou aqui, gere a migration da troca do CHECK `assinatura_avisos_tipo_valido`.
 */
export const TIPOS_DE_AVISO = ['teste_20', 'teste_27', 'teste_30', 'atraso_1', 'atraso_3', 'atraso_6', 'exportar_0', 'exportar_23', 'exportar_29', 'encerrada_0'] as const;
export type TipoDeAviso = (typeof TIPOS_DE_AVISO)[number];

/** O que o motor registrou para o resumo diário: a transição feita, a segurada pelo modo "só avisa" ou a falha. */
export const TIPOS_DE_HISTORICO = ['mudou', 'segurada', 'falhou'] as const;
export type TipoDeHistorico = (typeof TIPOS_DE_HISTORICO)[number];

export const STATUS_EXPORTACAO_CONSULTORIO = ['pendente', 'pronta', 'falhou', 'expirada'] as const;
export type StatusExportacaoConsultorio = (typeof STATUS_EXPORTACAO_CONSULTORIO)[number];

/**
 * A chave global da cobrança: uma linha só, sem tenant_id, fora da RLS (molde de `ia_nutri_pausa`). Gravada só fora de
 * withTenant, pelo painel da admin: o gatilho `cobranca_config_da_admin` recusa com 42501 toda sessão com `app.role`
 * (0172); `REVOKE INSERT, DELETE, TRUNCATE`. Nasce desligada (`ligada_em` nulo: o motor não faz nada) e com o bloqueio
 * desligado (o motor só avisa; o botão do bloqueio é da Entrega 3).
 */
export const cobrancaConfig = pgTable(
  'cobranca_config',
  {
    id: boolean('id').primaryKey().default(true),
    ligadaEm: timestamp('ligada_em', { withTimezone: true }),
    /** A admin que ligou. Sem FK. */
    ligadaPor: uuid('ligada_por'),
    bloqueioLigado: boolean('bloqueio_ligado').notNull().default(false),
    /**
     * Entrega 3 (E3-01a, Decisão 20): os dados fiscais da nota de serviço agendada a cada pagamento, informados pelo contador;
     * sem eles a cobrança real não liga (§12.12).
     */
    nfServicoId: text('nf_servico_id'),
    nfServicoCodigo: text('nf_servico_codigo'),
    nfServicoNome: text('nf_servico_nome'),
    nfAliquotaIss: numeric('nf_aliquota_iss', { precision: 5, scale: 2 }),
    nfDescricao: text('nf_descricao'),
    /** Decisão 28: com o sandbox no servidor de produção, só estes consultórios pagam e só neles os jobs agem. */
    consultoriosDeTeste: uuid('consultorios_de_teste').array().notNull().default(sql`'{}'::uuid[]`),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('cobranca_config_linha_unica', sql`${t.id}`)],
);
export type CobrancaConfigRow = typeof cobrancaConfig.$inferSelect;

/**
 * Os avisos do ciclo já tratados (enviados ou pulados na recuperação do motor parado, Decisão 2): a chave única dá a
 * idempotência. `referencia` é o dia de início do estado no fuso de Brasília (no atraso, o vencimento). Só o worker insere
 * (gatilho `assinatura_avisos_do_worker`); `REVOKE UPDATE, DELETE, TRUNCATE`; staff_only.
 */
export const assinaturaAvisos = pgTable(
  'assinatura_avisos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    tipo: text('tipo').notNull(),
    referencia: date('referencia', { mode: 'string' }).notNull(),
    situacao: text('situacao').notNull(),
    registradoEm: timestamp('registrado_em', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    check('assinatura_avisos_tipo_valido', sql`${t.tipo} in (${lista(TIPOS_DE_AVISO)})`),
    check('assinatura_avisos_situacao_valida', sql`${t.situacao} in ('enviado', 'pulado')`),
    unique('assinatura_avisos_unico').on(t.tenantId, t.tipo, t.referencia),
  ],
);
export type AssinaturaAvisoRow = typeof assinaturaAvisos.$inferSelect;

/**
 * O que o motor fez em cada consultório, por dia (Brasília) e tipo: a fonte do resumo diário aos admins (o resumo é
 * montado do que foi gravado, não da memória de uma execução). Mesmas regras de `assinatura_avisos` (gatilho
 * `assinatura_historico_do_worker`).
 */
export const assinaturaHistorico = pgTable(
  'assinatura_historico',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    dia: date('dia', { mode: 'string' }).notNull(),
    tipo: text('tipo').notNull(),
    de: text('de'),
    para: text('para'),
    registradoEm: timestamp('registrado_em', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    check('assinatura_historico_tipo_valido', sql`${t.tipo} in (${lista(TIPOS_DE_HISTORICO)})`),
    unique('assinatura_historico_unico').on(t.tenantId, t.dia, t.tipo),
  ],
);
export type AssinaturaHistoricoRow = typeof assinaturaHistorico.$inferSelect;

/**
 * O resumo diário enviado aos admins, um por dia: sem tenant_id, fora da RLS (como `ia_gasto_plataforma`). Escrita só por
 * `src/modules/assinatura/resumo.ts` no contexto `worker` (gatilho `assinatura_resumos_do_worker`), num
 * `insert … on conflict do nothing returning` na mesma transação dos e-mails; `REVOKE UPDATE, DELETE, TRUNCATE`.
 */
export const assinaturaResumos = pgTable('assinatura_resumos', {
  dia: date('dia', { mode: 'string' }).primaryKey(),
  enviadoEm: timestamp('enviado_em', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
});

/**
 * A exportação completa do consultório (spec §9, "só exportar"). A nutricionista pede (`pendente`, em nome próprio) e o
 * worker gera; a recepção fica fora (RLS), o paciente também (staff_only). Gatilho `exportacoes_consultorio_regras` (0172);
 * `REVOKE DELETE, TRUNCATE`. `arquivos` fica nulo até `pronta`; cada arquivo traz o `patientId` do ZIP do paciente, para a
 * auditoria e a recusa do anonimizado.
 */
export const exportacoesConsultorio = pgTable(
  'exportacoes_consultorio',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    solicitadoPor: uuid('solicitado_por').notNull(),
    status: text('status').notNull().default('pendente'),
    arquivos: jsonbSeguro('arquivos').$type<{ nome: string; bytes: number; patientId?: string }[]>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    prontaEm: timestamp('pronta_em', { withTimezone: true }),
    expiraEm: timestamp('expira_em', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('exportacoes_consultorio_status_valido', sql`${t.status} in (${lista(STATUS_EXPORTACAO_CONSULTORIO)})`),
    index('exportacoes_consultorio_tenant_idx').on(t.tenantId, t.createdAt),
  ],
);
export type ExportacaoConsultorioRow = typeof exportacoesConsultorio.$inferSelect;
