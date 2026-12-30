CREATE TABLE "asaas_eventos" (
	"id" text PRIMARY KEY NOT NULL,
	"evento" text NOT NULL,
	"recurso_id" text,
	"cliente_id" text,
	"recebido_em" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"processado_em" timestamp with time zone,
	"resultado" text,
	CONSTRAINT "asaas_eventos_resultado_valido" CHECK ("asaas_eventos"."resultado" is null or "asaas_eventos"."resultado" in ('aplicado', 'ignorado', 'sem_consultorio', 'ja_processado'))
);
--> statement-breakpoint
CREATE TABLE "cobrancas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"ambiente" text NOT NULL,
	"tipo" text NOT NULL,
	"plano" text NOT NULL,
	"ciclo" text NOT NULL,
	"forma" text NOT NULL,
	"parcelas" integer DEFAULT 1 NOT NULL,
	"valor_centavos" integer NOT NULL,
	"vencimento" date NOT NULL,
	"status" text NOT NULL,
	"asaas_id" text,
	"asaas_parcelamento_id" text,
	"asaas_assinatura_id" text,
	"link_fatura" text,
	"solicitado_por" uuid,
	"pago_em" timestamp with time zone,
	"estornado_em" timestamp with time zone,
	"duplicidade" boolean DEFAULT false NOT NULL,
	"nota_status" text,
	"nota_asaas_id" text,
	"nota_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cobrancas_asaas_id_unico" UNIQUE("ambiente","asaas_id"),
	CONSTRAINT "cobrancas_ambiente_valido" CHECK ("cobrancas"."ambiente" in ('sandbox', 'producao')),
	CONSTRAINT "cobrancas_tipo_valido" CHECK ("cobrancas"."tipo" in ('periodo', 'diferenca')),
	CONSTRAINT "cobrancas_plano_valido" CHECK ("cobrancas"."plano" in ('essencial', 'consultorio', 'completo')),
	CONSTRAINT "cobrancas_ciclo_valido" CHECK ("cobrancas"."ciclo" in ('mensal', 'anual')),
	CONSTRAINT "cobrancas_forma_valida" CHECK ("cobrancas"."forma" in ('cartao', 'pix', 'boleto')),
	CONSTRAINT "cobrancas_parcelas_validas" CHECK ("cobrancas"."parcelas" between 1 and 3 and ("cobrancas"."parcelas" = 1 or "cobrancas"."forma" = 'cartao')),
	CONSTRAINT "cobrancas_valor_positivo" CHECK ("cobrancas"."valor_centavos" > 0),
	CONSTRAINT "cobrancas_status_valido" CHECK ("cobrancas"."status" in ('criando', 'agendada', 'pendente', 'vencida', 'paga', 'cancelada', 'estornada', 'falhou')),
	CONSTRAINT "cobrancas_agendada_da_assinatura" CHECK ("cobrancas"."status" <> 'agendada' or "cobrancas"."asaas_assinatura_id" is not null),
	CONSTRAINT "cobrancas_nota_status_valido" CHECK ("cobrancas"."nota_status" is null or "cobrancas"."nota_status" in ('agendada', 'autorizada', 'erro', 'cancelada'))
);
--> statement-breakpoint
ALTER TABLE "admin_actions" DROP CONSTRAINT "admin_actions_acao_valida";--> statement-breakpoint
ALTER TABLE "admin_actions" DROP CONSTRAINT "admin_actions_alvo_coerente";--> statement-breakpoint
ALTER TABLE "cobranca_config" ADD COLUMN "nf_servico_id" text;--> statement-breakpoint
ALTER TABLE "cobranca_config" ADD COLUMN "nf_servico_codigo" text;--> statement-breakpoint
ALTER TABLE "cobranca_config" ADD COLUMN "nf_servico_nome" text;--> statement-breakpoint
ALTER TABLE "cobranca_config" ADD COLUMN "nf_aliquota_iss" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "cobranca_config" ADD COLUMN "nf_descricao" text;--> statement-breakpoint
ALTER TABLE "cobranca_config" ADD COLUMN "consultorios_de_teste" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_ciclo" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_forma" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_plano_proximo" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_ciclo_proximo" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_forma_proxima" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_renovacao_cancelada_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_primeiro_pagamento_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_periodo_inicio" date;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "asaas_ambiente" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "asaas_cliente_id" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "asaas_assinatura_id" text;--> statement-breakpoint
ALTER TABLE "cobrancas" ADD CONSTRAINT "cobrancas_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cobrancas_uma_aberta" ON "cobrancas" USING btree ("tenant_id","ambiente","tipo") WHERE "cobrancas"."status" in ('criando', 'pendente', 'vencida');--> statement-breakpoint
CREATE INDEX "cobrancas_tenant_idx" ON "cobrancas" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "cobrancas_parcelamento_idx" ON "cobrancas" USING btree ("ambiente","asaas_parcelamento_id");--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_asaas_cliente_unico" UNIQUE("asaas_ambiente","asaas_cliente_id");--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_acao_valida" CHECK ("admin_actions"."acao" in ('reiniciar_2fa', 'codigo_2fa_recusado', 'liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'pausar_ia_nutri', 'retomar_ia_nutri', 'definir_assinatura', 'ligar_cobranca', 'ligar_bloqueio', 'desligar_bloqueio', 'configurar_nota_fiscal', 'definir_consultorios_teste'));--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_alvo_coerente" CHECK ((("admin_actions"."acao" = 'reiniciar_2fa') = ("admin_actions"."alvo_user_id" is not null and "admin_actions"."alvo_papel" is not null))
          and (("admin_actions"."acao" in ('liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'definir_assinatura')) = ("admin_actions"."alvo_tenant_id" is not null))
          and (("admin_actions"."acao" in ('liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'pausar_ia_nutri', 'retomar_ia_nutri', 'definir_assinatura', 'ligar_cobranca', 'ligar_bloqueio', 'desligar_bloqueio', 'configurar_nota_fiscal', 'definir_consultorios_teste')) <= ("admin_actions"."alvo_user_id" is null and "admin_actions"."alvo_papel" is null)));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_assinatura_ciclo_valido" CHECK ("tenants"."assinatura_ciclo" is null or "tenants"."assinatura_ciclo" in ('mensal', 'anual'));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_assinatura_forma_valida" CHECK ("tenants"."assinatura_forma" is null or "tenants"."assinatura_forma" in ('cartao', 'pix', 'boleto'));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_assinatura_plano_proximo_valido" CHECK ("tenants"."assinatura_plano_proximo" is null or "tenants"."assinatura_plano_proximo" in ('essencial', 'consultorio', 'completo'));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_assinatura_ciclo_proximo_valido" CHECK ("tenants"."assinatura_ciclo_proximo" is null or "tenants"."assinatura_ciclo_proximo" in ('mensal', 'anual'));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_assinatura_forma_proxima_valida" CHECK ("tenants"."assinatura_forma_proxima" is null or "tenants"."assinatura_forma_proxima" in ('cartao', 'pix', 'boleto'));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_asaas_ambiente_valido" CHECK ("tenants"."asaas_ambiente" is null or "tenants"."asaas_ambiente" in ('sandbox', 'producao'));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_asaas_coerente" CHECK (("tenants"."asaas_ambiente" is null) = ("tenants"."asaas_cliente_id" is null));