CREATE TABLE "nps_envios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"appointment_id" uuid,
	"status" text DEFAULT 'enviada' NOT NULL,
	"enviado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_em" timestamp with time zone NOT NULL,
	"nota" smallint,
	"motivo" text,
	"respondido_em" timestamp with time zone,
	"dispensado_em" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nps_envios_status_valido" CHECK ("nps_envios"."status" in ('enviada', 'respondida', 'dispensada', 'expirada')),
	CONSTRAINT "nps_envios_prazo" CHECK ("nps_envios"."expira_em" > "nps_envios"."enviado_em"),
	CONSTRAINT "nps_envios_nota_faixa" CHECK ("nps_envios"."nota" is null or "nps_envios"."nota" between 0 and 10),
	CONSTRAINT "nps_envios_motivo_tamanho" CHECK ("nps_envios"."motivo" is null or char_length("nps_envios"."motivo") between 1 and 500),
	CONSTRAINT "nps_envios_resposta_coerente" CHECK (("nps_envios"."status" = 'respondida') = ("nps_envios"."nota" is not null and "nps_envios"."respondido_em" is not null)),
	CONSTRAINT "nps_envios_motivo_so_respondida" CHECK ("nps_envios"."motivo" is null or "nps_envios"."status" = 'respondida'),
	CONSTRAINT "nps_envios_dispensa_coerente" CHECK (("nps_envios"."status" = 'dispensada') = ("nps_envios"."dispensado_em" is not null))
);
--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_tipo_valido";--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "nps_ativado_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "nps_envios" ADD CONSTRAINT "nps_envios_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nps_envios" ADD CONSTRAINT "nps_envios_paciente_fk" FOREIGN KEY ("tenant_id","patient_id") REFERENCES "public"."patients"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nps_envios" ADD CONSTRAINT "nps_envios_consulta_fk" FOREIGN KEY ("tenant_id","patient_id","appointment_id") REFERENCES "public"."appointments"("tenant_id","patient_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "nps_envios_uma_por_consulta" ON "nps_envios" USING btree ("tenant_id","appointment_id") WHERE "nps_envios"."appointment_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "nps_envios_uma_aberta" ON "nps_envios" USING btree ("tenant_id","patient_id") WHERE "nps_envios"."status" = 'enviada';--> statement-breakpoint
CREATE INDEX "nps_envios_paciente_idx" ON "nps_envios" USING btree ("tenant_id","patient_id","enviado_em" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "nps_envios_abertas_idx" ON "nps_envios" USING btree ("tenant_id","expira_em") WHERE "nps_envios"."status" = 'enviada';--> statement-breakpoint
CREATE INDEX "nps_envios_respondidas_idx" ON "nps_envios" USING btree ("tenant_id","respondido_em") WHERE "nps_envios"."status" = 'respondida';--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_tipo_valido" CHECK ("notifications"."tipo" in ('lembrete_24h', 'lembrete_2h', 'consulta_marcada', 'consulta_cancelada', 'convite_paciente', 'resposta_confirmacao', 'resposta_remarcar', 'push_teste', 'comentario_diario', 'plano_novo', 'conteudo_novo', 'documento_novo', 'documento_atualizado', 'exame_revisado', 'exame_expirado', 'duvida_vista', 'aniversario', 'pedido_nao_confirmado', 'chat_mensagem', 'recado', 'questionario_novo', 'nps_pesquisa')) NOT VALID;--> statement-breakpoint
-- PD-135 (revisão): o CHECK novo entra NOT VALID e é validado à parte (a lista nova contém a antiga; edição à mão da gerada)
ALTER TABLE "notifications" VALIDATE CONSTRAINT "notifications_tipo_valido";