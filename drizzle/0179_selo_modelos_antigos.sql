-- Selo de IA (BB-17, spec da biblioteca §7; decisões do dono de 31/12/2026). Por que esta custom existe: antes da regra,
-- modelos e planos de paciente vindos de conteúdo com IA podiam ficar sem marca. Só dados, sempre no mesmo tenant.
-- Raízes: plano com ia_origem_em ou modelo da IA (ia_geracao_id). Descendentes: tudo que chega a uma raiz por
-- origem_plan_id, passando por modelos e planos de paciente. Modelo descendente ganha com_apoio_ia; plano de paciente
-- descendente sem marca ganha ia_origem_em = o próprio created_at. As raízes não mudam; refeicoes_modelo fica fora (não
-- guarda a origem); updated_at, revisao e o PDF não mudam. UNION (não UNION ALL): termina mesmo com ciclo.
-- meal_plans e audit_log têm FORCE RLS e o migrator de produção é NOBYPASSRLS: sem o NO FORCE, o UPDATE não vê linha
-- nenhuma (em silêncio) e o gatilho audit_row_change (regra 8, que fica LIGADO: uma linha "alterar" por linha marcada, ator
-- nulo = Sistema) não consegue inserir. Molde da 0147. Sem a RLS, o filtro por tenant é o das junções abaixo.
ALTER TABLE "meal_plans" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_log" NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
WITH RECURSIVE alcancados AS (
  SELECT id, tenant_id FROM meal_plans WHERE ia_origem_em IS NOT NULL OR ia_geracao_id IS NOT NULL
  UNION
  SELECT filho.id, filho.tenant_id
    FROM meal_plans filho
    JOIN alcancados pai ON pai.tenant_id = filho.tenant_id AND pai.id = filho.origem_plan_id
)
UPDATE meal_plans m
   SET com_apoio_ia = m.com_apoio_ia OR m.is_template,
       ia_origem_em = CASE WHEN m.is_template THEN m.ia_origem_em ELSE coalesce(m.ia_origem_em, m.created_at) END
  FROM alcancados a
 WHERE m.tenant_id = a.tenant_id AND m.id = a.id
   AND ((m.is_template AND NOT m.com_apoio_ia AND m.ia_geracao_id IS NULL) OR (NOT m.is_template AND m.ia_origem_em IS NULL));
--> statement-breakpoint
ALTER TABLE "audit_log" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "meal_plans" FORCE ROW LEVEL SECURITY;
