CREATE TABLE "biblioteca_itens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"refeicao_id" uuid NOT NULL,
	"ordem" smallint NOT NULL,
	"food_id" uuid NOT NULL,
	"quantidade_g" numeric(7, 2) NOT NULL,
	"medida" jsonb,
	"substitui_item_id" uuid,
	CONSTRAINT "biblioteca_itens_refeicao_id_unique" UNIQUE("refeicao_id","id"),
	CONSTRAINT "biblioteca_itens_quantidade_faixa" CHECK ("biblioteca_itens"."quantidade_g" between 0.1 and 5000)
);
--> statement-breakpoint
CREATE TABLE "biblioteca_planos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"codigo" text NOT NULL,
	"tipo" text NOT NULL,
	"titulo" text NOT NULL,
	"descricao" text NOT NULL,
	"objetivo" text NOT NULL,
	"condicao" text,
	"padrao" text NOT NULL,
	"publico" text NOT NULL,
	"energia_kcal" integer NOT NULL,
	"contem" text[] NOT NULL,
	"orientacoes" text NOT NULL,
	"fontes" text[] NOT NULL,
	"versao" integer NOT NULL,
	"revisado_em" date NOT NULL,
	"revisado_por" text NOT NULL,
	"crn" text NOT NULL,
	"hash" text NOT NULL,
	"retirado_em" timestamp with time zone,
	CONSTRAINT "biblioteca_planos_codigo_unique" UNIQUE("codigo"),
	CONSTRAINT "biblioteca_planos_objetivo_valido" CHECK ("biblioteca_planos"."objetivo" in ('reeducacao', 'emagrecimento', 'ganho_de_massa', 'manutencao')),
	CONSTRAINT "biblioteca_planos_condicao_valida" CHECK ("biblioteca_planos"."condicao" is null or "biblioteca_planos"."condicao" in ('diabetes_2', 'hipertensao', 'colesterol')),
	CONSTRAINT "biblioteca_planos_padrao_valido" CHECK ("biblioteca_planos"."padrao" in ('onivoro', 'vegetariano', 'vegano', 'sem_lactose', 'sem_gluten')),
	CONSTRAINT "biblioteca_planos_publico_valido" CHECK ("biblioteca_planos"."publico" = 'adulto'),
	CONSTRAINT "biblioteca_planos_contem_valido" CHECK ("biblioteca_planos"."contem" <@ array['leite', 'gluten', 'ovo', 'amendoim', 'castanhas', 'soja', 'peixe', 'crustaceos']::text[]),
	CONSTRAINT "biblioteca_planos_textos_tamanho" CHECK (char_length("biblioteca_planos"."titulo") between 1 and 120 and char_length("biblioteca_planos"."orientacoes") <= 2000),
	CONSTRAINT "biblioteca_planos_energia_faixa" CHECK ("biblioteca_planos"."energia_kcal" between 500 and 10000),
	CONSTRAINT "biblioteca_planos_versao_valida" CHECK ("biblioteca_planos"."versao" >= 1)
);
--> statement-breakpoint
CREATE TABLE "biblioteca_refeicoes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"plano_id" uuid NOT NULL,
	"ordem" smallint NOT NULL,
	"nome" text NOT NULL,
	"horario" time NOT NULL,
	"observacao" text DEFAULT '' NOT NULL,
	CONSTRAINT "biblioteca_refeicoes_textos_tamanho" CHECK (char_length("biblioteca_refeicoes"."nome") between 1 and 60 and char_length("biblioteca_refeicoes"."observacao") <= 2000)
);
--> statement-breakpoint
CREATE TABLE "biblioteca_usos" (
	"plano_id" uuid NOT NULL,
	"dia" date NOT NULL,
	"acao" text NOT NULL,
	"total" integer NOT NULL,
	CONSTRAINT "biblioteca_usos_pk" PRIMARY KEY("plano_id","dia","acao"),
	CONSTRAINT "biblioteca_usos_acao_valida" CHECK ("biblioteca_usos"."acao" in ('paciente', 'modelo')),
	CONSTRAINT "biblioteca_usos_total_positivo" CHECK ("biblioteca_usos"."total" >= 1)
);
--> statement-breakpoint
ALTER TABLE "meal_plans" ADD COLUMN "biblioteca_plano_id" uuid;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD COLUMN "biblioteca_versao" integer;--> statement-breakpoint
ALTER TABLE "biblioteca_itens" ADD CONSTRAINT "biblioteca_itens_refeicao_id_biblioteca_refeicoes_id_fk" FOREIGN KEY ("refeicao_id") REFERENCES "public"."biblioteca_refeicoes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biblioteca_itens" ADD CONSTRAINT "biblioteca_itens_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biblioteca_itens" ADD CONSTRAINT "biblioteca_itens_principal_fk" FOREIGN KEY ("refeicao_id","substitui_item_id") REFERENCES "public"."biblioteca_itens"("refeicao_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biblioteca_refeicoes" ADD CONSTRAINT "biblioteca_refeicoes_plano_id_biblioteca_planos_id_fk" FOREIGN KEY ("plano_id") REFERENCES "public"."biblioteca_planos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "biblioteca_usos" ADD CONSTRAINT "biblioteca_usos_plano_id_biblioteca_planos_id_fk" FOREIGN KEY ("plano_id") REFERENCES "public"."biblioteca_planos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "biblioteca_itens_refeicao_idx" ON "biblioteca_itens" USING btree ("refeicao_id","ordem");--> statement-breakpoint
CREATE INDEX "biblioteca_refeicoes_plano_idx" ON "biblioteca_refeicoes" USING btree ("plano_id","ordem");--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_biblioteca_plano_id_biblioteca_planos_id_fk" FOREIGN KEY ("biblioteca_plano_id") REFERENCES "public"."biblioteca_planos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_biblioteca_coerente" CHECK (("meal_plans"."biblioteca_plano_id" is null) = ("meal_plans"."biblioteca_versao" is null));