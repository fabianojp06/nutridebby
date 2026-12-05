CREATE TABLE "opinioes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"nota" smallint NOT NULL,
	"comentario" text,
	"autorizou_publicar_em" timestamp with time zone,
	"autorizacao_versao" text,
	"mostrar_como" text DEFAULT 'anonimo' NOT NULL,
	"nome_no_site" text NOT NULL,
	"situacao" text DEFAULT 'nova' NOT NULL,
	"moderada_por" uuid,
	"moderada_em" timestamp with time zone,
	"resposta" text,
	"respondida_por" uuid,
	"respondida_em" timestamp with time zone,
	"versao" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "opinioes_tenant_paciente_unique" UNIQUE("tenant_id","patient_id"),
	CONSTRAINT "opinioes_nota_faixa" CHECK ("opinioes"."nota" between 1 and 5),
	CONSTRAINT "opinioes_comentario_tamanho" CHECK ("opinioes"."comentario" is null or char_length("opinioes"."comentario") <= 600),
	CONSTRAINT "opinioes_autorizacao_par" CHECK (("opinioes"."autorizou_publicar_em" is null) = ("opinioes"."autorizacao_versao" is null)),
	CONSTRAINT "opinioes_autorizacao_versao_formato" CHECK ("opinioes"."autorizacao_versao" is null or "opinioes"."autorizacao_versao" ~ '^opiniao-publicar-[0-9]+\.[0-9]+$'),
	CONSTRAINT "opinioes_mostrar_como_valido" CHECK ("opinioes"."mostrar_como" in ('iniciais', 'anonimo')),
	CONSTRAINT "opinioes_nome_no_site_tamanho" CHECK (char_length("opinioes"."nome_no_site") <= 40),
	CONSTRAINT "opinioes_situacao_valida" CHECK ("opinioes"."situacao" in ('nova', 'publicada', 'nao_publicada')),
	CONSTRAINT "opinioes_publicada_autorizada" CHECK ("opinioes"."situacao" <> 'publicada' or "opinioes"."autorizou_publicar_em" is not null),
	CONSTRAINT "opinioes_moderada_por_com_data" CHECK ("opinioes"."moderada_por" is null or "opinioes"."moderada_em" is not null),
	CONSTRAINT "opinioes_moderada_em_situacao" CHECK (("opinioes"."situacao" = 'nova') = ("opinioes"."moderada_em" is null)),
	CONSTRAINT "opinioes_resposta_tamanho" CHECK ("opinioes"."resposta" is null or char_length("opinioes"."resposta") <= 600),
	CONSTRAINT "opinioes_resposta_completa" CHECK (("opinioes"."resposta" is null) = ("opinioes"."respondida_por" is null) and ("opinioes"."resposta" is null) = ("opinioes"."respondida_em" is null))
);
--> statement-breakpoint
CREATE TABLE "site_profissional" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"publicado_em" timestamp with time zone,
	"indexavel" boolean DEFAULT true NOT NULL,
	"estilo" text DEFAULT 'claro' NOT NULL,
	"foto_path" text,
	"chamada" text,
	"apresentacao" text,
	"areas_atuacao" text[] DEFAULT '{}'::text[] NOT NULL,
	"formacao" text[] DEFAULT '{}'::text[] NOT NULL,
	"link_instagram" text,
	"link_facebook" text,
	"link_tiktok" text,
	"link_youtube" text,
	"link_linkedin" text,
	"link_site" text,
	"mostrar_email" boolean DEFAULT false NOT NULL,
	"mostrar_telefone" boolean DEFAULT false NOT NULL,
	"mostrar_whatsapp" boolean DEFAULT false NOT NULL,
	"mostrar_locais" boolean DEFAULT true NOT NULL,
	"opinioes_ativas" boolean DEFAULT false NOT NULL,
	"opinioes_no_site" boolean DEFAULT false NOT NULL,
	"opinioes_aviso_lido_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_profissional_foto_path_unique" UNIQUE("foto_path"),
	CONSTRAINT "site_profissional_estilo_valido" CHECK ("site_profissional"."estilo" in ('claro', 'verde', 'areia')),
	CONSTRAINT "site_profissional_foto_do_tenant" CHECK ("site_profissional"."foto_path" is null or starts_with("site_profissional"."foto_path", "site_profissional"."tenant_id"::text || '/site_foto/')),
	CONSTRAINT "site_profissional_chamada_tamanho" CHECK ("site_profissional"."chamada" is null or char_length("site_profissional"."chamada") <= 80),
	CONSTRAINT "site_profissional_apresentacao_tamanho" CHECK ("site_profissional"."apresentacao" is null or char_length("site_profissional"."apresentacao") <= 1500),
	CONSTRAINT "site_profissional_areas_limite" CHECK (cardinality("site_profissional"."areas_atuacao") <= 8),
	CONSTRAINT "site_profissional_formacao_limite" CHECK (cardinality("site_profissional"."formacao") <= 8),
	CONSTRAINT "site_profissional_link_instagram_valido" CHECK ("site_profissional"."link_instagram" is null or ("site_profissional"."link_instagram" ~ '^https://\S+$' and char_length("site_profissional"."link_instagram") <= 200)),
	CONSTRAINT "site_profissional_link_facebook_valido" CHECK ("site_profissional"."link_facebook" is null or ("site_profissional"."link_facebook" ~ '^https://\S+$' and char_length("site_profissional"."link_facebook") <= 200)),
	CONSTRAINT "site_profissional_link_tiktok_valido" CHECK ("site_profissional"."link_tiktok" is null or ("site_profissional"."link_tiktok" ~ '^https://\S+$' and char_length("site_profissional"."link_tiktok") <= 200)),
	CONSTRAINT "site_profissional_link_youtube_valido" CHECK ("site_profissional"."link_youtube" is null or ("site_profissional"."link_youtube" ~ '^https://\S+$' and char_length("site_profissional"."link_youtube") <= 200)),
	CONSTRAINT "site_profissional_link_linkedin_valido" CHECK ("site_profissional"."link_linkedin" is null or ("site_profissional"."link_linkedin" ~ '^https://\S+$' and char_length("site_profissional"."link_linkedin") <= 200)),
	CONSTRAINT "site_profissional_link_site_valido" CHECK ("site_profissional"."link_site" is null or ("site_profissional"."link_site" ~ '^https://\S+$' and char_length("site_profissional"."link_site") <= 200)),
	CONSTRAINT "site_profissional_opinioes_aviso_lido" CHECK (not "site_profissional"."opinioes_no_site" or "site_profissional"."opinioes_aviso_lido_em" is not null)
);
--> statement-breakpoint
ALTER TABLE "stored_files" DROP CONSTRAINT "stored_files_tipo_valido";--> statement-breakpoint
ALTER TABLE "stored_files" DROP CONSTRAINT "stored_files_dono";--> statement-breakpoint
ALTER TABLE "opinioes" ADD CONSTRAINT "opinioes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opinioes" ADD CONSTRAINT "opinioes_paciente_fk" FOREIGN KEY ("tenant_id","patient_id") REFERENCES "public"."patients"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_profissional" ADD CONSTRAINT "site_profissional_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_profissional" ADD CONSTRAINT "site_profissional_foto_path_stored_files_caminho_fk" FOREIGN KEY ("foto_path") REFERENCES "public"."stored_files"("caminho") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "opinioes_situacao_idx" ON "opinioes" USING btree ("tenant_id","situacao","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "opinioes_criada_idx" ON "opinioes" USING btree ("tenant_id","created_at");--> statement-breakpoint
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_tipo_valido" CHECK ("stored_files"."tipo" in ('logo','capa','exame','plano_pdf','diario_foto','diario_foto_original','orientacao_pdf','exportacao','documento_base','documento_assinado','documento_digitalizado','exame_original','exame_pagina','ia_autorizacao_termo','chat_anexo','chat_anexo_original','formulario_pdf','site_foto'));--> statement-breakpoint
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_dono" CHECK (("stored_files"."tipo" in ('logo','capa','orientacao_pdf','formulario_pdf','site_foto')) = ("stored_files"."patient_id" is null));