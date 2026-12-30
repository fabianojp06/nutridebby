CREATE TABLE "assinatura_avisos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"referencia" date NOT NULL,
	"situacao" text NOT NULL,
	"registrado_em" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "assinatura_avisos_unico" UNIQUE("tenant_id","tipo","referencia"),
	CONSTRAINT "assinatura_avisos_tipo_valido" CHECK ("assinatura_avisos"."tipo" in ('teste_20', 'teste_27', 'teste_30', 'atraso_1', 'atraso_3', 'atraso_6', 'exportar_0', 'exportar_23', 'exportar_29', 'encerrada_0')),
	CONSTRAINT "assinatura_avisos_situacao_valida" CHECK ("assinatura_avisos"."situacao" in ('enviado', 'pulado'))
);
--> statement-breakpoint
CREATE TABLE "assinatura_historico" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"dia" date NOT NULL,
	"tipo" text NOT NULL,
	"de" text,
	"para" text,
	"registrado_em" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "assinatura_historico_unico" UNIQUE("tenant_id","dia","tipo"),
	CONSTRAINT "assinatura_historico_tipo_valido" CHECK ("assinatura_historico"."tipo" in ('mudou', 'segurada', 'falhou'))
);
--> statement-breakpoint
CREATE TABLE "assinatura_resumos" (
	"dia" date PRIMARY KEY NOT NULL,
	"enviado_em" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cobranca_config" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"ligada_em" timestamp with time zone,
	"ligada_por" uuid,
	"bloqueio_ligado" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cobranca_config_linha_unica" CHECK ("cobranca_config"."id")
);
--> statement-breakpoint
CREATE TABLE "exportacoes_consultorio" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"solicitado_por" uuid NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"arquivos" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pronta_em" timestamp with time zone,
	"expira_em" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exportacoes_consultorio_status_valido" CHECK ("exportacoes_consultorio"."status" in ('pendente', 'pronta', 'falhou', 'expirada'))
);
--> statement-breakpoint
ALTER TABLE "admin_actions" DROP CONSTRAINT "admin_actions_acao_valida";--> statement-breakpoint
ALTER TABLE "admin_actions" DROP CONSTRAINT "admin_actions_alvo_coerente";--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_periodo_fim" date;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_pausa_de" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_pausa_dias" integer;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_isenta_pela_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_ciclo_ref" date;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "eliminacao_avisada_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "eliminacao_inventario" jsonb;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "dados_eliminados_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "assinatura_avisos" ADD CONSTRAINT "assinatura_avisos_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assinatura_historico" ADD CONSTRAINT "assinatura_historico_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exportacoes_consultorio" ADD CONSTRAINT "exportacoes_consultorio_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exportacoes_consultorio_tenant_idx" ON "exportacoes_consultorio" USING btree ("tenant_id","created_at");--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_acao_valida" CHECK ("admin_actions"."acao" in ('reiniciar_2fa', 'codigo_2fa_recusado', 'liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'pausar_ia_nutri', 'retomar_ia_nutri', 'definir_assinatura', 'ligar_cobranca'));--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_alvo_coerente" CHECK ((("admin_actions"."acao" = 'reiniciar_2fa') = ("admin_actions"."alvo_user_id" is not null and "admin_actions"."alvo_papel" is not null))
          and (("admin_actions"."acao" in ('liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'definir_assinatura')) = ("admin_actions"."alvo_tenant_id" is not null))
          and (("admin_actions"."acao" in ('liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'pausar_ia_nutri', 'retomar_ia_nutri', 'definir_assinatura', 'ligar_cobranca')) <= ("admin_actions"."alvo_user_id" is null and "admin_actions"."alvo_papel" is null)));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_pausa_coerente" CHECK ("tenants"."assinatura_estado" = 'pausada' or ("tenants"."assinatura_pausa_de" is null and "tenants"."assinatura_pausa_dias" is null));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_pausa_de_valida" CHECK ("tenants"."assinatura_pausa_de" is null or "tenants"."assinatura_pausa_de" in ('teste', 'ativa', 'em_atraso', 'so_exportar'));