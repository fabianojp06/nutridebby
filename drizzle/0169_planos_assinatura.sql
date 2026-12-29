ALTER TABLE "admin_actions" DROP CONSTRAINT "admin_actions_acao_valida";--> statement-breakpoint
ALTER TABLE "admin_actions" DROP CONSTRAINT "admin_actions_alvo_coerente";--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "plano" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_estado" text DEFAULT 'isenta' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "assinatura_estado_em" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_acao_valida" CHECK ("admin_actions"."acao" in ('reiniciar_2fa', 'codigo_2fa_recusado', 'liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'pausar_ia_nutri', 'retomar_ia_nutri', 'definir_assinatura'));--> statement-breakpoint
ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_alvo_coerente" CHECK ((("admin_actions"."acao" = 'reiniciar_2fa') = ("admin_actions"."alvo_user_id" is not null and "admin_actions"."alvo_papel" is not null))
          and (("admin_actions"."acao" in ('liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'definir_assinatura')) = ("admin_actions"."alvo_tenant_id" is not null))
          and (("admin_actions"."acao" in ('liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'pausar_ia_nutri', 'retomar_ia_nutri', 'definir_assinatura')) <= ("admin_actions"."alvo_user_id" is null and "admin_actions"."alvo_papel" is null)));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_plano_valido" CHECK ("tenants"."plano" is null or "tenants"."plano" in ('essencial', 'consultorio', 'completo'));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_assinatura_estado_valido" CHECK ("tenants"."assinatura_estado" in ('teste', 'ativa', 'em_atraso', 'so_exportar', 'encerrada', 'isenta', 'pausada'));--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_assinatura_plano_coerente" CHECK ("tenants"."assinatura_estado" not in ('ativa', 'em_atraso') or "tenants"."plano" is not null);