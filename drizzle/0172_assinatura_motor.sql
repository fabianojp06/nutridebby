-- Planos e Cobrança, Entrega 2 (E2-01; plano docs/superpowers/plans/2026-12-30-nutrideby-planos-entrega-2.md, Task 1).
-- Por que esta custom existe: a 0171 (gerada) só cria as tabelas e as colunas do ciclo ("expandir": nenhuma linha muda de
-- comportamento). Aqui ficam as regras que o Drizzle não escreve:
--   1. RLS (tenant + staff_only) das três tabelas com tenant_id; REVOKEs das tabelas só de inclusão e da linha única.
--   2. Gatilhos por papel: só o worker registra avisos, histórico e resumos; a exportação completa é pedida pela
--      nutricionista em nome próprio e gerada pelo worker; a chave global da cobrança só muda pela admin (contexto vazio).
--      Na ordem tenant → papel (TN-D39): linha de outro consultório e papel que a RLS já nega (paciente, publico, conta,
--      recepcao) voltam sem erro para a RLS recusar com a mensagem dela.
--   3. app_pacientes_ativos_do_tenant (SECURITY DEFINER, molde da 0083): a contagem de pacientes ativos para a admin, que
--      não lê `patients` (RLS), e para o worker de outro consultório.
--   4. app_tenants_assinatura_da_admin refeita (corpo da 0170): protege também as colunas novas; o worker só passa com o
--      marcador local `app.assinatura_motor` (Decisão 11 b; o motor da Task 3 o liga na própria transação); e a entrada no
--      plano efetivo Essencial com mais de 30 pacientes ativos é recusada (Decisão 11 a, spec §12.8).
--   5. app_patients_limite_do_plano refeita (corpo da 0170): a trava do limite é tomada SEMPRE que o paciente fica ativo,
--      antes de ler o plano. Sem isso, um cadastro concorrente lê "completo", não trava, e a troca para o Essencial (que
--      toma a mesma trava em 4) confirma com 31 (achado 15 da revisão do plano).
--   6. A linha única de cobranca_config, desligada: em produção a Entrega 2 entra adormecida.

-- 1. RLS e privilégios ------------------------------------------------------------------------------------------------
SELECT app_enable_tenant_rls('assinatura_avisos');
--> statement-breakpoint
SELECT app_enable_staff_only('assinatura_avisos');
--> statement-breakpoint
SELECT app_enable_tenant_rls('assinatura_historico');
--> statement-breakpoint
SELECT app_enable_staff_only('assinatura_historico');
--> statement-breakpoint
SELECT app_enable_tenant_rls('exportacoes_consultorio');
--> statement-breakpoint
SELECT app_enable_staff_only('exportacoes_consultorio');
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON assinatura_avisos FROM nutri_app_role;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON assinatura_historico FROM nutri_app_role;
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON assinatura_resumos FROM nutri_app_role;
--> statement-breakpoint
REVOKE DELETE, TRUNCATE ON exportacoes_consultorio FROM nutri_app_role;
--> statement-breakpoint
REVOKE INSERT, DELETE, TRUNCATE ON cobranca_config FROM nutri_app_role;
--> statement-breakpoint

-- 2. Gatilhos por papel -----------------------------------------------------------------------------------------------
-- Os avisos do ciclo: só o motor (worker) registra; a sessão `nutri` recebe 42501. O relógio é o do banco.
CREATE OR REPLACE FUNCTION app_assinatura_avisos_do_worker() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() OR r NOT IN ('nutri', 'worker') THEN RETURN NEW; END IF;
  IF r <> 'worker' THEN
    RAISE EXCEPTION 'só o motor da assinatura registra os avisos' USING ERRCODE = '42501';
  END IF;
  NEW.registrado_em := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER assinatura_avisos_do_worker BEFORE INSERT ON assinatura_avisos FOR EACH ROW EXECUTE FUNCTION app_assinatura_avisos_do_worker();
--> statement-breakpoint
-- O histórico do motor (fonte do resumo diário): as mesmas regras dos avisos.
CREATE OR REPLACE FUNCTION app_assinatura_historico_do_worker() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() OR r NOT IN ('nutri', 'worker') THEN RETURN NEW; END IF;
  IF r <> 'worker' THEN
    RAISE EXCEPTION 'só o motor da assinatura registra o histórico' USING ERRCODE = '42501';
  END IF;
  NEW.registrado_em := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER assinatura_historico_do_worker BEFORE INSERT ON assinatura_historico FOR EACH ROW EXECUTE FUNCTION app_assinatura_historico_do_worker();
--> statement-breakpoint
-- O resumo diário (sem tenant_id, fora da RLS): só o worker marca o dia; toda outra sessão, inclusive a admin, 42501.
CREATE OR REPLACE FUNCTION app_assinatura_resumos_do_worker() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF app_current_role() IS DISTINCT FROM 'worker' THEN
    RAISE EXCEPTION 'só o worker marca o resumo diário da assinatura' USING ERRCODE = '42501';
  END IF;
  NEW.enviado_em := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER assinatura_resumos_do_worker BEFORE INSERT ON assinatura_resumos FOR EACH ROW EXECUTE FUNCTION app_assinatura_resumos_do_worker();
--> statement-breakpoint
-- A chave global da cobrança: só fora de withTenant (o painel da admin), como a pausa da IA Nutri (0116).
CREATE OR REPLACE FUNCTION app_cobranca_config_da_admin() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF app_current_role() IS NOT NULL THEN
    RAISE EXCEPTION 'só a admin liga a cobrança' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER cobranca_config_da_admin BEFORE UPDATE ON cobranca_config FOR EACH ROW EXECUTE FUNCTION app_cobranca_config_da_admin();
--> statement-breakpoint
-- A exportação completa: a sessão `nutri` só insere o pedido `pendente`, em nome próprio e sem arquivos, e não muda a
-- linha depois (o UPDATE sem mudança passa); o `worker` não pede e, na geração, só muda status, arquivos, pronta_em,
-- expira_em e updated_at. A recepção, o paciente, o público e a conta caem na RLS.
CREATE OR REPLACE FUNCTION app_exportacoes_consultorio_regras() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() OR r NOT IN ('nutri', 'worker') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF r = 'nutri' AND NEW.status = 'pendente' AND NEW.solicitado_por IS NOT DISTINCT FROM app_current_user()
       AND NEW.arquivos IS NULL AND NEW.pronta_em IS NULL AND NEW.expira_em IS NULL THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'só a nutricionista pede a exportação completa, em nome próprio' USING ERRCODE = '42501';
  END IF;
  IF to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF r = 'worker' AND (NEW.id, NEW.tenant_id, NEW.solicitado_por, NEW.created_at)
                      IS NOT DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.solicitado_por, OLD.created_at) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'a exportação completa só muda pela geração do worker' USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
CREATE TRIGGER exportacoes_consultorio_regras BEFORE INSERT OR UPDATE ON exportacoes_consultorio FOR EACH ROW EXECUTE FUNCTION app_exportacoes_consultorio_regras();
--> statement-breakpoint

-- 3. Contagem de pacientes ativos -------------------------------------------------------------------------------------
-- A admin (contexto vazio) não lê `patients` (RLS), e o worker de um consultório não lê os de outro. A RLS é FORCE também
-- para o dono: a leitura roda com o papel `worker` do tenant pedido (set_config local à transação, molde da 0083) e o
-- contexto do chamador volta ANTES de retornar. Só o contexto vazio e o worker; toda outra sessão, 42501. Devolve só o
-- número. VOLATILE: dentro do gatilho de `tenants`, a contagem depois da trava enxerga o que o outro cadastro confirmou.
CREATE OR REPLACE FUNCTION app_pacientes_ativos_do_tenant(p_tenant uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := coalesce(current_setting('app.role', true), '');
  v_tenant text := coalesce(current_setting('app.tenant_id', true), '');
  v_patient text := coalesce(current_setting('app.patient_id', true), '');
  v_n integer;
BEGIN
  IF v_role NOT IN ('', 'worker') THEN
    RAISE EXCEPTION 'só a admin e o worker contam os pacientes ativos do consultório' USING ERRCODE = '42501';
  END IF;
  IF p_tenant IS NULL THEN
    RETURN 0;
  END IF;
  PERFORM set_config('app.role', 'worker', true);
  PERFORM set_config('app.tenant_id', p_tenant::text, true);
  PERFORM set_config('app.patient_id', '', true);
  SELECT count(*)::integer INTO v_n FROM public.patients p WHERE p.tenant_id = p_tenant AND p.status = 'ativo';
  PERFORM set_config('app.role', v_role, true);
  PERFORM set_config('app.tenant_id', v_tenant, true);
  PERFORM set_config('app.patient_id', v_patient, true);
  RETURN v_n;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_pacientes_ativos_do_tenant(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_pacientes_ativos_do_tenant(uuid) TO nutri_app_role;
--> statement-breakpoint

-- 4. Gatilho da assinatura (0170 + as colunas do ciclo, o marcador do motor e a entrada no Essencial) -------------------
-- O plano e a assinatura só mudam pela admin (contexto vazio) e pelo worker com `app.assinatura_motor = 'on'` (marcador
-- local, ligado só pelo motor). Toda outra sessão, inclusive a `nutri` e o worker sem o marcador, recebe 42501; o UPDATE
-- sem mudança dessas colunas passa. A entrada no plano efetivo Essencial (vindo de outro plano efetivo) toma a trava do
-- limite de pacientes (a mesma de patients_limite_do_plano) e, com mais de 30 ativos (LIMITE_PACIENTES_ESSENCIAL em
-- src/modules/planos/catalogo.ts — mudou lá, muda aqui), recusa com P0001 e mensagem fixa.
CREATE OR REPLACE FUNCTION app_tenants_assinatura_da_admin() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_role text := coalesce(app_current_role(), '');
BEGIN
  IF (NEW.plano, NEW.assinatura_estado, NEW.assinatura_estado_em, NEW.assinatura_periodo_fim, NEW.assinatura_pausa_de,
      NEW.assinatura_pausa_dias, NEW.assinatura_isenta_pela_admin, NEW.assinatura_ciclo_ref, NEW.eliminacao_avisada_em,
      NEW.eliminacao_inventario, NEW.dados_eliminados_em)
     IS DISTINCT FROM (OLD.plano, OLD.assinatura_estado, OLD.assinatura_estado_em, OLD.assinatura_periodo_fim, OLD.assinatura_pausa_de,
      OLD.assinatura_pausa_dias, OLD.assinatura_isenta_pela_admin, OLD.assinatura_ciclo_ref, OLD.eliminacao_avisada_em,
      OLD.eliminacao_inventario, OLD.dados_eliminados_em)
     AND NOT (v_role = '' OR (v_role = 'worker' AND current_setting('app.assinatura_motor', true) IS NOT DISTINCT FROM 'on')) THEN
    RAISE EXCEPTION 'só a admin muda o plano e a assinatura do consultório' USING ERRCODE = '42501';
  END IF;
  IF app_plano_efetivo(NEW.assinatura_estado, NEW.plano) = 'essencial'
     AND app_plano_efetivo(OLD.assinatura_estado, OLD.plano) IS DISTINCT FROM 'essencial' THEN
    PERFORM pg_advisory_xact_lock(hashtext('patients_limite_do_plano'), hashtext(NEW.id::text));
    IF app_pacientes_ativos_do_tenant(NEW.id) > 30 THEN
      RAISE EXCEPTION 'o plano Essencial não comporta os pacientes ativos do consultório' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint

-- 5. Limite do Essencial no cadastro (0170 + a trava sempre) ----------------------------------------------------------
-- O corpo da 0170, com a trava por consultório tomada sempre que o paciente passa a `ativo`, ANTES de ler o plano: a
-- leitura do plano depois da trava (READ COMMITTED, comando novo) enxerga a troca para o Essencial que a segurava, e a
-- troca, que toma a mesma trava em app_tenants_assinatura_da_admin, enxerga o cadastro confirmado. Em qualquer ordem, uma
-- das duas é recusada. SECURITY INVOKER, como na 0170 (a contagem roda com a RLS da sessão).
CREATE OR REPLACE FUNCTION app_patients_limite_do_plano() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_plano text;
  v_ativos integer;
BEGIN
  IF NEW.status IS DISTINCT FROM 'ativo' OR (TG_OP = 'UPDATE' AND OLD.status = 'ativo') THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('patients_limite_do_plano'), hashtext(NEW.tenant_id::text));
  SELECT app_plano_efetivo(t.assinatura_estado, t.plano) INTO v_plano FROM tenants t WHERE t.id = NEW.tenant_id;
  IF v_plano IS DISTINCT FROM 'essencial' THEN
    RETURN NEW;
  END IF;
  SELECT count(*) INTO v_ativos FROM patients p WHERE p.tenant_id = NEW.tenant_id AND p.status = 'ativo' AND p.id <> NEW.id;
  IF v_ativos >= 30 THEN
    RAISE EXCEPTION 'limite de pacientes ativos do plano' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint

-- 6. A linha única da cobrança, desligada ------------------------------------------------------------------------------
INSERT INTO cobranca_config (id, ligada_em, ligada_por, bloqueio_ligado) VALUES (true, NULL, NULL, false) ON CONFLICT (id) DO NOTHING;
