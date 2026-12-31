ALTER TABLE "meal_plans" ADD COLUMN "pdf_refazer" smallint;--> statement-breakpoint
CREATE INDEX "meal_plans_pdf_refazer_idx" ON "meal_plans" USING btree ("tenant_id") WHERE "meal_plans"."pdf_refazer" > 0;--> statement-breakpoint
ALTER TABLE "meal_plans" ADD CONSTRAINT "meal_plans_pdf_refazer_faixa" CHECK ("meal_plans"."pdf_refazer" is null or "meal_plans"."pdf_refazer" between 0 and 3);