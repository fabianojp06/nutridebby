ALTER TABLE "energy_calcs" DROP CONSTRAINT "energy_calcs_formula_valida";--> statement-breakpoint
ALTER TABLE "energy_calcs" DROP CONSTRAINT "energy_calcs_fator_faixa";--> statement-breakpoint
ALTER TABLE "energy_calcs" ALTER COLUMN "fator_atividade" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "energy_calcs" ALTER COLUMN "tmb" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "nivel_atividade" text;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "mlg_kg" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "mlg_metodo" text;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "anthropometry_id" uuid;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "mlg_anthropometry_id" uuid;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "peso_estimado" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "altura_estimada" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "atividades" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "fator_injuria" numeric(3, 2);--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "injuria_motivo" text;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "fase" text;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "idade_gestacional_dias" integer;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "peso_desejado_kg" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "prazo_dias" integer;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "energia_objetivo" numeric(12, 6);--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD COLUMN "versao_formula" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_eer_sem_tmb" CHECK (("energy_calcs"."formula" in ('eer_2005', 'eer_2023')) = ("energy_calcs"."tmb" is null));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_eer_sem_fator" CHECK (("energy_calcs"."formula" in ('eer_2005', 'eer_2023')) = ("energy_calcs"."fator_atividade" is null));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_eer_nivel" CHECK (("energy_calcs"."formula" in ('eer_2005', 'eer_2023')) = ("energy_calcs"."nivel_atividade" is not null) and ("energy_calcs"."nivel_atividade" is null or "energy_calcs"."nivel_atividade" in ('sedentario', 'pouco_ativo', 'ativo', 'muito_ativo')));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_eer_idade" CHECK ("energy_calcs"."formula" not in ('eer_2005', 'eer_2023') or "energy_calcs"."idade" >= 19);--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_mlg" CHECK (("energy_calcs"."formula" in ('katch_mcardle', 'tinsley_mlg')) = ("energy_calcs"."mlg_kg" is not null and "energy_calcs"."mlg_metodo" is not null) and ("energy_calcs"."mlg_kg" is null or "energy_calcs"."mlg_kg" between 10 and 200) and ("energy_calcs"."mlg_metodo" is null or "energy_calcs"."mlg_metodo" in ('dobras', 'bioimpedancia', 'weltman')));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_mlg_avaliacao" CHECK (("energy_calcs"."formula" in ('katch_mcardle', 'tinsley_mlg')) = ("energy_calcs"."mlg_anthropometry_id" is not null));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_atividades" CHECK (jsonb_typeof("energy_calcs"."atividades") = 'array' and jsonb_array_length("energy_calcs"."atividades") <= 10 and ("energy_calcs"."formula" not in ('eer_2005', 'eer_2023') or "energy_calcs"."atividades" = '[]'::jsonb));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_injuria" CHECK (("energy_calcs"."fator_injuria" is null) = ("energy_calcs"."injuria_motivo" is null) and ("energy_calcs"."formula" not in ('eer_2005', 'eer_2023') or "energy_calcs"."fator_injuria" is null));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_injuria_faixa" CHECK ("energy_calcs"."fator_injuria" is null or "energy_calcs"."fator_injuria" between 1.00 and 2.50);--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_fase_valida" CHECK ("energy_calcs"."fase" is null or "energy_calcs"."fase" in ('adulto', 'idoso', 'gestante'));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_gestacao_ig" CHECK (("energy_calcs"."fase" is not distinct from 'gestante') = ("energy_calcs"."idade_gestacional_dias" is not null) and ("energy_calcs"."idade_gestacional_dias" is null or "energy_calcs"."idade_gestacional_dias" between 7 and 300));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_gestante_eer_2005" CHECK ("energy_calcs"."fase" is distinct from 'gestante' or "energy_calcs"."formula" = 'eer_2005');--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_objetivo" CHECK (("energy_calcs"."peso_desejado_kg" is null) = ("energy_calcs"."prazo_dias" is null) and ("energy_calcs"."peso_desejado_kg" is null) = ("energy_calcs"."energia_objetivo" is null) and ("energy_calcs"."peso_desejado_kg" is null or "energy_calcs"."peso_desejado_kg" between 30 and 300) and ("energy_calcs"."prazo_dias" is null or "energy_calcs"."prazo_dias" between 7 and 730));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_versao_formula_valida" CHECK ("energy_calcs"."versao_formula" >= 1);--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_formula_valida" CHECK ("energy_calcs"."formula" in ('harris_benedict', 'mifflin', 'fao_oms', 'fao_oms_2001', 'schofield', 'henry_rees', 'katch_mcardle', 'tinsley_mlg', 'tinsley_peso', 'eer_2005', 'eer_2023'));--> statement-breakpoint
ALTER TABLE "energy_calcs" ADD CONSTRAINT "energy_calcs_fator_faixa" CHECK ("energy_calcs"."fator_atividade" is null or "energy_calcs"."fator_atividade" between 1.00 and 2.50);--> statement-breakpoint
-- Plano 21 (RN-366, AF-D38, AF-D56; SQL extra da migration gerada, nunca custom intercalada): o cálculo é um retrato do
-- momento e não se edita. O UPDATE que muda algo dá 42501; o UPDATE sem efeito passa (o teste de isolamento roda
-- `set tenant_id = tenant_id` em toda tabela fora de SO_INSERE). Vale para todo papel (a anonimização não toca energy_calcs).
-- O DELETE continua só com a RLS (nenhum DELETE no código; o teste de isolamento apaga).
CREATE OR REPLACE FUNCTION app_energy_calcs_imutavel() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'cálculo de gasto energético não muda (salve um cálculo novo)' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER energy_calcs_imutavel BEFORE UPDATE ON energy_calcs FOR EACH ROW EXECUTE FUNCTION app_energy_calcs_imutavel();
