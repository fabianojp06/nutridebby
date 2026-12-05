CREATE TABLE "anthropometry_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"anthropometry_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"posicao" text,
	"arquivo_path" text NOT NULL,
	"formato" text NOT NULL,
	"bytes" integer NOT NULL,
	"concordancia_em" timestamp with time zone,
	"concordancia_por" uuid,
	"criado_por" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "anthropometry_files_arquivo_unique" UNIQUE("arquivo_path"),
	CONSTRAINT "anthropometry_files_tipo_valido" CHECK ("anthropometry_files"."tipo" in ('foto', 'anexo', 'laudo_equipamento')),
	CONSTRAINT "anthropometry_files_posicao_valida" CHECK ("anthropometry_files"."posicao" is null or "anthropometry_files"."posicao" in ('frente', 'direita', 'esquerda', 'costas', 'livre')),
	CONSTRAINT "anthropometry_files_posicao_so_foto" CHECK (("anthropometry_files"."tipo" = 'foto') = ("anthropometry_files"."posicao" is not null)),
	CONSTRAINT "anthropometry_files_formato_valido" CHECK ("anthropometry_files"."formato" in ('jpg', 'png', 'pdf')),
	CONSTRAINT "anthropometry_files_foto_jpg" CHECK ("anthropometry_files"."tipo" <> 'foto' or "anthropometry_files"."formato" = 'jpg'),
	CONSTRAINT "anthropometry_files_bytes_positivo" CHECK ("anthropometry_files"."bytes" > 0),
	CONSTRAINT "anthropometry_files_concordancia_so_foto" CHECK (("anthropometry_files"."tipo" = 'foto') = ("anthropometry_files"."concordancia_em" is not null)),
	CONSTRAINT "anthropometry_files_concordancia_par" CHECK (("anthropometry_files"."concordancia_em" is null) = ("anthropometry_files"."concordancia_por" is null))
);
--> statement-breakpoint
CREATE TABLE "anthropometry_versoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"anthropometry_id" uuid NOT NULL,
	"versao" smallint NOT NULL,
	"dados" jsonb NOT NULL,
	"justificativa" text NOT NULL,
	"alterado_por" uuid NOT NULL,
	"alterado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "anthropometry_versoes_versao_unique" UNIQUE("anthropometry_id","versao"),
	CONSTRAINT "anthropometry_versoes_versao_valida" CHECK ("anthropometry_versoes"."versao" >= 1),
	CONSTRAINT "anthropometry_versoes_dados_objeto" CHECK (jsonb_typeof("anthropometry_versoes"."dados") = 'object'),
	CONSTRAINT "anthropometry_versoes_justificativa_tamanho" CHECK (char_length("anthropometry_versoes"."justificativa") between 5 and 500)
);
--> statement-breakpoint
ALTER TABLE "stored_files" DROP CONSTRAINT "stored_files_tipo_valido";--> statement-breakpoint
ALTER TABLE "anthropometry" DROP CONSTRAINT "anthropometry_protocolo_valido";--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "metodo_composicao" text;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "fase" text;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "idade_gestacional_dias" integer;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "peso_pre_gestacional_kg" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "diametros_cm" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "bioimpedancia" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "weltman_cm" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "altura_joelho_cm" numeric(4, 1);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "altura_estimada" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "peso_estimado" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "observacao" text;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD COLUMN "versao_formulas" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_tenant_paciente_id_unique" UNIQUE("tenant_id","patient_id","id");--> statement-breakpoint
ALTER TABLE "anthropometry_files" ADD CONSTRAINT "anthropometry_files_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anthropometry_files" ADD CONSTRAINT "anthropometry_files_arquivo_path_stored_files_caminho_fk" FOREIGN KEY ("arquivo_path") REFERENCES "public"."stored_files"("caminho") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anthropometry_files" ADD CONSTRAINT "anthropometry_files_paciente_fk" FOREIGN KEY ("tenant_id","patient_id") REFERENCES "public"."patients"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anthropometry_files" ADD CONSTRAINT "anthropometry_files_avaliacao_fk" FOREIGN KEY ("tenant_id","patient_id","anthropometry_id") REFERENCES "public"."anthropometry"("tenant_id","patient_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anthropometry_versoes" ADD CONSTRAINT "anthropometry_versoes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anthropometry_versoes" ADD CONSTRAINT "anthropometry_versoes_paciente_fk" FOREIGN KEY ("tenant_id","patient_id") REFERENCES "public"."patients"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anthropometry_versoes" ADD CONSTRAINT "anthropometry_versoes_avaliacao_fk" FOREIGN KEY ("tenant_id","patient_id","anthropometry_id") REFERENCES "public"."anthropometry"("tenant_id","patient_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "anthropometry_files_posicao_unica" ON "anthropometry_files" USING btree ("anthropometry_id","posicao") WHERE "anthropometry_files"."tipo" = 'foto';--> statement-breakpoint
CREATE UNIQUE INDEX "anthropometry_files_laudo_unico" ON "anthropometry_files" USING btree ("anthropometry_id") WHERE "anthropometry_files"."tipo" = 'laudo_equipamento';--> statement-breakpoint
CREATE INDEX "anthropometry_files_avaliacao_idx" ON "anthropometry_files" USING btree ("tenant_id","patient_id","anthropometry_id");--> statement-breakpoint
CREATE INDEX "anthropometry_versoes_avaliacao_idx" ON "anthropometry_versoes" USING btree ("tenant_id","patient_id","anthropometry_id","versao");--> statement-breakpoint
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_tipo_valido" CHECK ("stored_files"."tipo" in ('logo','capa','exame','plano_pdf','diario_foto','diario_foto_original','orientacao_pdf','exportacao','documento_base','documento_assinado','documento_digitalizado','exame_original','exame_pagina','ia_autorizacao_termo','chat_anexo','chat_anexo_original','formulario_pdf','site_foto','avaliacao_foto','avaliacao_anexo'));--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_jsonb_objetos" CHECK (jsonb_typeof("anthropometry"."diametros_cm") = 'object' and jsonb_typeof("anthropometry"."bioimpedancia") = 'object' and jsonb_typeof("anthropometry"."weltman_cm") = 'object');--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_metodo_valido" CHECK ("anthropometry"."metodo_composicao" is null or "anthropometry"."metodo_composicao" in ('nenhum', 'dobras', 'bioimpedancia', 'weltman'));--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_metodo_protocolo" CHECK ("anthropometry"."metodo_composicao" is null or (("anthropometry"."metodo_composicao" = 'dobras') = ("anthropometry"."protocolo" <> 'nenhum')));--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_so_dobras" CHECK ("anthropometry"."metodo_composicao" is null or "anthropometry"."metodo_composicao" = 'dobras' or ("anthropometry"."dobras_mm" = '{}'::jsonb and "anthropometry"."densidade" is null));--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_so_bioimpedancia" CHECK ("anthropometry"."metodo_composicao" is null or "anthropometry"."metodo_composicao" = 'bioimpedancia' or "anthropometry"."bioimpedancia" = '{}'::jsonb);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_so_weltman" CHECK ("anthropometry"."metodo_composicao" is null or "anthropometry"."metodo_composicao" = 'weltman' or "anthropometry"."weltman_cm" = '{}'::jsonb);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_nenhum_sem_gordura" CHECK ("anthropometry"."metodo_composicao" is null or "anthropometry"."metodo_composicao" <> 'nenhum' or "anthropometry"."perc_gordura" is null);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_bia_com_gordura" CHECK ("anthropometry"."metodo_composicao" is null or "anthropometry"."metodo_composicao" <> 'bioimpedancia' or "anthropometry"."perc_gordura" is not null);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_faulkner_sem_densidade" CHECK ("anthropometry"."protocolo" <> 'faulkner4' or "anthropometry"."densidade" is null);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_fase_valida" CHECK ("anthropometry"."fase" is null or "anthropometry"."fase" in ('adulto', 'idoso', 'gestante'));--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_fase_e_metodo" CHECK (("anthropometry"."fase" is null) = ("anthropometry"."metodo_composicao" is null));--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_gestacao_ig" CHECK (("anthropometry"."fase" is not distinct from 'gestante') = ("anthropometry"."idade_gestacional_dias" is not null));--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_gestacao_peso_pre" CHECK (("anthropometry"."idade_gestacional_dias" is null) = ("anthropometry"."peso_pre_gestacional_kg" is null));--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_gestante_metodo" CHECK ("anthropometry"."fase" is distinct from 'gestante' or "anthropometry"."metodo_composicao" is not distinct from 'nenhum' or "anthropometry"."metodo_composicao" is not distinct from 'bioimpedancia');--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_ig_faixa" CHECK ("anthropometry"."idade_gestacional_dias" is null or "anthropometry"."idade_gestacional_dias" between 7 and 300);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_peso_pre_faixa" CHECK ("anthropometry"."peso_pre_gestacional_kg" is null or "anthropometry"."peso_pre_gestacional_kg" between 30 and 300);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_joelho_faixa" CHECK ("anthropometry"."altura_joelho_cm" is null or "anthropometry"."altura_joelho_cm" between 30 and 70);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_observacao_tamanho" CHECK ("anthropometry"."observacao" is null or char_length("anthropometry"."observacao") between 1 and 2000);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_versao_formulas_valida" CHECK ("anthropometry"."versao_formulas" >= 1);--> statement-breakpoint
ALTER TABLE "anthropometry" ADD CONSTRAINT "anthropometry_protocolo_valido" CHECK ("anthropometry"."protocolo" in ('jp3', 'jp7', 'guedes3', 'durnin4', 'faulkner4', 'petroski4', 'nenhum'));