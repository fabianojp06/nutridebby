import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './platform';

// Planos e Cobrança, Entrega 3 (E3-01a; plano docs/superpowers/plans/2026-12-30-nutrideby-planos-entrega-3.md, Task 1): as
// cobranças pedidas ao Asaas e os eventos do webhook. RLS, gatilhos e REVOKEs na custom 0174 (cobranca_asaas).
// As listas abaixo só montam os CHECKs e não são exportadas (o índice do schema reexporta tudo): os tipos do domínio
// (`Ciclo`, `Forma`, `StatusDaCobranca`, `AmbienteAsaas`) são das Tasks 2 e 3. Mudou uma lista, mude lá e gere a troca do CHECK.

const lista = (xs: readonly string[]) => sql.raw(xs.map((x) => `'${x}'`).join(', '));

/** Ambiente do Asaas (Decisão 19): cada cobrança e cada cliente guardam o seu, e nada de um é lido no outro. */
const AMBIENTES_ASAAS = ['sandbox', 'producao'] as const;

const CICLOS = ['mensal', 'anual'] as const;

const FORMAS_DE_PAGAMENTO = ['cartao', 'pix', 'boleto'] as const;

/** `periodo`: o período pago (primeiro pagamento e renovação); `diferenca`: o proporcional da subida de plano. */
const TIPOS_DE_COBRANCA = ['periodo', 'diferenca'] as const;

/**
 * O status local da cobrança (Decisão 9: só avança). `agendada` só existe na cobrança da assinatura do cartão que ainda não
 * é devida (Decisão 26). Mudou a lista, gere a migration da troca do CHECK `cobrancas_status_valido`.
 */
const STATUS_DE_COBRANCA = ['criando', 'agendada', 'pendente', 'vencida', 'paga', 'cancelada', 'estornada', 'falhou'] as const;

/** As abertas (Decisão 10): uma por tipo, ambiente e consultório (índice `cobrancas_uma_aberta`); a `agendada` fica fora. */
const STATUS_ABERTOS = ['criando', 'pendente', 'vencida'] as const;

const STATUS_DA_NOTA = ['agendada', 'autorizada', 'erro', 'cancelada'] as const;

const RESULTADOS_DO_EVENTO = ['aplicado', 'ignorado', 'sem_consultorio', 'ja_processado'] as const;

/**
 * As cobranças do consultório no Asaas, uma linha por cobrança (o parcelamento do anual no cartão é uma linha só, achada
 * por `asaas_parcelamento_id`; Decisão 3). Staff only e fora da recepção (RLS); `REVOKE DELETE, TRUNCATE`. Gatilho
 * `cobrancas_regras` (0174, ordem tenant → papel → regras): a nutricionista só cria `criando` em nome próprio, só liga a
 * própria `criando` a `pendente` ou `falhou` (gravando os ids do Asaas e o link) e só cancela uma aberta; o worker insere
 * em qualquer status e muda tudo menos `id`, `tenant_id`, `ambiente`, `tipo` e `created_at`.
 */
export const cobrancas = pgTable(
  'cobrancas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    ambiente: text('ambiente').notNull(),
    tipo: text('tipo').notNull(),
    plano: text('plano').notNull(),
    ciclo: text('ciclo').notNull(),
    forma: text('forma').notNull(),
    parcelas: integer('parcelas').notNull().default(1),
    valorCentavos: integer('valor_centavos').notNull(),
    vencimento: date('vencimento', { mode: 'string' }).notNull(),
    status: text('status').notNull(),
    /** O id da cobrança no Asaas (no parcelamento, o da 1ª parcela, gravado na criação e não sobrescrito). */
    asaasId: text('asaas_id'),
    asaasParcelamentoId: text('asaas_parcelamento_id'),
    asaasAssinaturaId: text('asaas_assinatura_id'),
    /** A fatura do Asaas (`invoiceUrl`), onde o cartão é digitado (Decisão 1). */
    linkFatura: text('link_fatura'),
    /** Quem pediu; nulo = o sistema (renovação, cobrança da assinatura). Sem FK. */
    solicitadoPor: uuid('solicitado_por'),
    pagoEm: timestamp('pago_em', { withTimezone: true }),
    estornadoEm: timestamp('estornado_em', { withTimezone: true }),
    /** Pagamento que não comprou período (Decisões 9, 22 e 27): vai ao resumo para o dono conferir e reembolsar. */
    duplicidade: boolean('duplicidade').notNull().default(false),
    notaStatus: text('nota_status'),
    notaAsaasId: text('nota_asaas_id'),
    notaUrl: text('nota_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('cobrancas_ambiente_valido', sql`${t.ambiente} in (${lista(AMBIENTES_ASAAS)})`),
    check('cobrancas_tipo_valido', sql`${t.tipo} in (${lista(TIPOS_DE_COBRANCA)})`),
    check('cobrancas_plano_valido', sql`${t.plano} in ('essencial', 'consultorio', 'completo')`),
    check('cobrancas_ciclo_valido', sql`${t.ciclo} in (${lista(CICLOS)})`),
    check('cobrancas_forma_valida', sql`${t.forma} in (${lista(FORMAS_DE_PAGAMENTO)})`),
    check('cobrancas_parcelas_validas', sql`${t.parcelas} between 1 and 3 and (${t.parcelas} = 1 or ${t.forma} = 'cartao')`),
    check('cobrancas_valor_positivo', sql`${t.valorCentavos} > 0`),
    check('cobrancas_status_valido', sql`${t.status} in (${lista(STATUS_DE_COBRANCA)})`),
    check('cobrancas_agendada_da_assinatura', sql`${t.status} <> 'agendada' or ${t.asaasAssinaturaId} is not null`),
    check('cobrancas_nota_status_valido', sql`${t.notaStatus} is null or ${t.notaStatus} in (${lista(STATUS_DA_NOTA)})`),
    unique('cobrancas_asaas_id_unico').on(t.ambiente, t.asaasId),
    uniqueIndex('cobrancas_uma_aberta')
      .on(t.tenantId, t.ambiente, t.tipo)
      .where(sql`${t.status} in (${lista(STATUS_ABERTOS)})`),
    index('cobrancas_tenant_idx').on(t.tenantId, t.createdAt.desc()),
    index('cobrancas_parcelamento_idx').on(t.ambiente, t.asaasParcelamentoId),
  ],
);
export type CobrancaRow = typeof cobrancas.$inferSelect;

/**
 * Os eventos do webhook do Asaas já recebidos (a idempotência: o `id` do evento), guardados 90 dias (Decisão 25). Sem
 * tenant_id, fora da RLS (como `public_rate_limits` e `assinatura_resumos`): o evento chega antes de se saber o consultório
 * e guarda só ids do Asaas e o tipo, nunca o corpo. Só o contexto vazio grava (gatilho `asaas_eventos_sem_papel`, 0174);
 * `REVOKE TRUNCATE`.
 */
export const asaasEventos = pgTable(
  'asaas_eventos',
  {
    id: text('id').primaryKey(),
    evento: text('evento').notNull(),
    recursoId: text('recurso_id'),
    clienteId: text('cliente_id'),
    recebidoEm: timestamp('recebido_em', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
    processadoEm: timestamp('processado_em', { withTimezone: true }),
    resultado: text('resultado'),
  },
  (t) => [check('asaas_eventos_resultado_valido', sql`${t.resultado} is null or ${t.resultado} in (${lista(RESULTADOS_DO_EVENTO)})`)],
);
export type AsaasEventoRow = typeof asaasEventos.$inferSelect;
