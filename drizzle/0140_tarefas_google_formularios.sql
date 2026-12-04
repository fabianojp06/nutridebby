CREATE TABLE "formularios_impressao" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"modelo_id" uuid,
	"chave" text NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"pdf_path" text,
	"pedido_em" timestamp with time zone DEFAULT now() NOT NULL,
	"gerado_em" timestamp with time zone,
	"pedido_por" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "formularios_impressao_tipo_modelo_unique" UNIQUE NULLS NOT DISTINCT("tenant_id","tipo","modelo_id"),
	CONSTRAINT "formularios_impressao_tipo" CHECK ("formularios_impressao"."tipo" in ('anamnese', 'avaliacao_fisica', 'questionario')),
	CONSTRAINT "formularios_impressao_status" CHECK ("formularios_impressao"."status" in ('pendente', 'pronto', 'falhou', 'sem_cota')),
	CONSTRAINT "formularios_impressao_modelo" CHECK (("formularios_impressao"."tipo" = 'avaliacao_fisica') = ("formularios_impressao"."modelo_id" is null)),
	CONSTRAINT "formularios_impressao_pdf" CHECK (("formularios_impressao"."pdf_path" is null or "formularios_impressao"."pdf_path" like "formularios_impressao"."tenant_id"::text || '/formulario_pdf/%') and ("formularios_impressao"."status" <> 'pronto' or "formularios_impressao"."pdf_path" is not null))
);
--> statement-breakpoint
CREATE TABLE "google_agenda_conexoes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"conectado_por" uuid NOT NULL,
	"conectado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"google_email" text NOT NULL,
	"refresh_token_selado" text NOT NULL,
	"calendario_id" text NOT NULL,
	"enviar_nome" boolean DEFAULT false NOT NULL,
	"enviar_nome_alterado_em" timestamp with time zone,
	"enviar_nome_alterado_por" uuid,
	"estado" text NOT NULL,
	"motivo" text,
	"ultimo_envio_em" timestamp with time zone,
	"ultima_falha_em" timestamp with time zone,
	"falhando_desde" timestamp with time zone,
	"aviso_reconectar_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "google_agenda_conexoes_tenant_unique" UNIQUE("tenant_id"),
	CONSTRAINT "google_agenda_conexoes_estado" CHECK ("google_agenda_conexoes"."estado" in ('ativa', 'reconectar', 'desconectando')),
	CONSTRAINT "google_agenda_conexoes_motivo" CHECK ("google_agenda_conexoes"."motivo" is null or ("google_agenda_conexoes"."estado" = 'reconectar' and "google_agenda_conexoes"."motivo" in ('token_revogado', 'agenda_apagada'))),
	CONSTRAINT "google_agenda_conexoes_selado" CHECK ("google_agenda_conexoes"."refresh_token_selado" ~ '^v1\.'),
	CONSTRAINT "google_agenda_conexoes_email" CHECK (char_length("google_agenda_conexoes"."google_email") between 1 and 320),
	CONSTRAINT "google_agenda_conexoes_calendario" CHECK (char_length("google_agenda_conexoes"."calendario_id") between 1 and 300)
);
--> statement-breakpoint
CREATE TABLE "google_agenda_eventos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"origem" text NOT NULL,
	"origem_id" uuid NOT NULL,
	"calendario_id" text NOT NULL,
	"google_event_id" text NOT NULL,
	"conteudo_hash" text,
	"com_nome" boolean DEFAULT false NOT NULL,
	"enviado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "google_agenda_eventos_origem_unique" UNIQUE("tenant_id","origem","origem_id"),
	CONSTRAINT "google_agenda_eventos_origem" CHECK ("google_agenda_eventos"."origem" in ('consulta', 'bloqueio'))
);
--> statement-breakpoint
CREATE TABLE "notas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"titulo" text NOT NULL,
	"texto" text NOT NULL,
	"fixada" boolean DEFAULT false NOT NULL,
	"criada_por" uuid NOT NULL,
	"atualizada_por" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notas_titulo" CHECK (char_length("notas"."titulo") between 1 and 120),
	CONSTRAINT "notas_texto" CHECK (char_length("notas"."texto") between 1 and 10000)
);
--> statement-breakpoint
CREATE TABLE "tarefas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"patient_id" uuid,
	"titulo" text NOT NULL,
	"detalhes" text,
	"prazo" date,
	"concluida_em" timestamp with time zone,
	"concluida_por" uuid,
	"criada_por" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tarefas_titulo" CHECK (char_length("tarefas"."titulo") between 1 and 200),
	CONSTRAINT "tarefas_detalhes" CHECK ("tarefas"."detalhes" is null or char_length("tarefas"."detalhes") <= 2000),
	CONSTRAINT "tarefas_conclusao" CHECK (("tarefas"."concluida_em" is null) = ("tarefas"."concluida_por" is null))
);
--> statement-breakpoint
ALTER TABLE "stored_files" DROP CONSTRAINT "stored_files_tipo_valido";--> statement-breakpoint
ALTER TABLE "stored_files" DROP CONSTRAINT "stored_files_dono";--> statement-breakpoint
ALTER TABLE "formularios_impressao" ADD CONSTRAINT "formularios_impressao_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formularios_impressao" ADD CONSTRAINT "formularios_impressao_pdf_path_stored_files_caminho_fk" FOREIGN KEY ("pdf_path") REFERENCES "public"."stored_files"("caminho") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "formularios_impressao" ADD CONSTRAINT "formularios_impressao_modelo_fk" FOREIGN KEY ("tenant_id","modelo_id") REFERENCES "public"."anamnesis_templates"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_agenda_conexoes" ADD CONSTRAINT "google_agenda_conexoes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_agenda_eventos" ADD CONSTRAINT "google_agenda_eventos_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notas" ADD CONSTRAINT "notas_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tarefas" ADD CONSTRAINT "tarefas_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tarefas" ADD CONSTRAINT "tarefas_paciente_fk" FOREIGN KEY ("tenant_id","patient_id") REFERENCES "public"."patients"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "google_agenda_eventos_calendario_idx" ON "google_agenda_eventos" USING btree ("tenant_id","calendario_id");--> statement-breakpoint
CREATE INDEX "notas_lista_idx" ON "notas" USING btree ("tenant_id","fixada" DESC NULLS LAST,"updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tarefas_abertas_idx" ON "tarefas" USING btree ("tenant_id","prazo") WHERE "tarefas"."concluida_em" is null;--> statement-breakpoint
CREATE INDEX "tarefas_concluidas_idx" ON "tarefas" USING btree ("tenant_id","concluida_em" DESC NULLS LAST) WHERE "tarefas"."concluida_em" is not null;--> statement-breakpoint
CREATE INDEX "tarefas_paciente_idx" ON "tarefas" USING btree ("tenant_id","patient_id") WHERE "tarefas"."patient_id" is not null;--> statement-breakpoint
-- Plano 29 (edição à mão, pedida pela orquestradora em 24/11/2026; reaplicar no §5): os dois CHECKs de stored_files só
-- acrescentam o tipo formulario_pdf (superconjunto dos de antes), então toda linha antiga já os cumpre. NOT VALID evita a
-- varredura da tabela no boot: o migrador do drizzle roda todas as migrations numa transação só, e o ACCESS EXCLUSIVE do
-- DROP/ADD fica preso até o commit — um VALIDATE na mesma transação varreria com ele preso. As linhas novas são conferidas
-- desde já; o VALIDATE CONSTRAINT (SHARE UPDATE EXCLUSIVE) pode ir numa migration de um deploy seguinte.
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_tipo_valido" CHECK ("stored_files"."tipo" in ('logo','capa','exame','plano_pdf','diario_foto','diario_foto_original','orientacao_pdf','exportacao','documento_base','documento_assinado','documento_digitalizado','exame_original','exame_pagina','ia_autorizacao_termo','chat_anexo','chat_anexo_original','formulario_pdf')) NOT VALID;--> statement-breakpoint
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_dono" CHECK (("stored_files"."tipo" in ('logo','capa','orientacao_pdf','formulario_pdf')) = ("stored_files"."patient_id" is null)) NOT VALID;