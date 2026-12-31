-- Selo de IA (BB-17, spec da biblioteca §7; decisões do dono de 31/12/2026). Por que esta custom existe: antes da regra,
-- modelos e planos de paciente vindos de conteúdo com IA podiam ficar sem marca. Só dados, sempre no mesmo tenant.
-- Raízes: plano com ia_origem_em ou modelo da IA (ia_geracao_id). Descendentes: tudo que chega a uma raiz por
-- origem_plan_id, passando por modelos e planos de paciente. Modelo descendente ganha com_apoio_ia; plano de paciente
-- descendente sem marca ganha ia_origem_em = o próprio created_at. As raízes não mudam; refeicoes_modelo fica fora (não
-- guarda a origem); updated_at, revisao e o PDF não mudam. UNION (não UNION ALL): termina mesmo com ciclo.
-- Um consultório por vez, com o contexto dele (molde da 0110): meal_plans e audit_log têm FORCE RLS e o migrator de
-- produção é NOBYPASSRLS; sem o set_config o UPDATE não vê linha nenhuma, em silêncio. Assim não há ALTER TABLE (nenhuma
-- trava exclusiva em audit_log) e a RLS garante o isolamento; o filtro de tenant nas junções fica. O gatilho
-- audit_row_change fica LIGADO (regra 8): uma linha "alterar" por linha marcada, ator nulo = Sistema. Todos os consultórios,
-- inclusive suspensos e encerrados (a marca é obrigação de transparência).
-- O plano publicado ou arquivado que ELA marca e que já tem PDF (ou um pedido em andamento, que um worker antigo pode gerar
-- sem o selo) ganha pdf_refazer = 3: o worker novo gera outro PDF depois do deploy (fila refazer-plano-pdf).
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN SELECT id FROM tenants ORDER BY created_at LOOP
    PERFORM set_config('app.tenant_id', t.id::text, true);
    PERFORM set_config('app.role', 'worker', true);
    PERFORM set_config('app.patient_id', '', true);
    WITH RECURSIVE alcancados AS (
      SELECT id, tenant_id FROM meal_plans WHERE tenant_id = t.id AND (ia_origem_em IS NOT NULL OR ia_geracao_id IS NOT NULL)
      UNION
      SELECT filho.id, filho.tenant_id
        FROM meal_plans filho
        JOIN alcancados pai ON pai.tenant_id = filho.tenant_id AND pai.id = filho.origem_plan_id
    )
    UPDATE meal_plans m
       SET com_apoio_ia = m.com_apoio_ia OR m.is_template,
           ia_origem_em = CASE WHEN m.is_template THEN m.ia_origem_em ELSE coalesce(m.ia_origem_em, m.created_at) END,
           pdf_refazer = CASE WHEN m.status IN ('publicado', 'arquivado') AND m.pdf_status IN ('pronto', 'pendente') THEN 3 END
      FROM alcancados a
     WHERE m.tenant_id = a.tenant_id AND m.id = a.id
       AND ((m.is_template AND NOT m.com_apoio_ia AND m.ia_geracao_id IS NULL) OR (NOT m.is_template AND m.ia_origem_em IS NULL));
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.role', '', true);
  PERFORM set_config('app.patient_id', '', true);
END $$;
