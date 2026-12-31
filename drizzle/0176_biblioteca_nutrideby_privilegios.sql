-- Biblioteca NutriDeby (BB-06; plano docs/superpowers/plans/2026-12-30-nutrideby-biblioteca-de-planos.md, Task 6).
-- Por que esta custom existe: a 0175 (gerada) cria as tabelas da plataforma; o que o Drizzle não escreve fica aqui. As quatro
-- não têm tenant_id e ficam fora da RLS, como a TACO: o conteúdo é o mesmo para todos os consultórios.
--   1. O padrão da 0000 dá ao app SELECT, INSERT, UPDATE e DELETE: o conteúdo fica só de leitura (a carga é da migration, pelo
--      dono do banco) e o contador nunca se apaga.
--   2. Gatilho `biblioteca_usos_da_nutri`: só a sessão da nutricionista conta um uso; paciente, recepção, público, worker,
--      conta e contexto vazio, 42501.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON biblioteca_planos, biblioteca_refeicoes, biblioteca_itens FROM nutri_app_role;
--> statement-breakpoint
REVOKE DELETE, TRUNCATE ON biblioteca_usos FROM nutri_app_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_biblioteca_usos_da_nutri() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF app_current_role() IS DISTINCT FROM 'nutri' THEN
    RAISE EXCEPTION 'o uso da biblioteca só é contado pela sessão da nutricionista' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER biblioteca_usos_da_nutri BEFORE INSERT OR UPDATE ON biblioteca_usos FOR EACH ROW EXECUTE FUNCTION app_biblioteca_usos_da_nutri();
