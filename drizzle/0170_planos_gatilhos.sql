-- Planos e Cobrança, Entrega 1 (E1-01). Plano efetivo do consultório pelo estado da assinatura e pelo plano contratado
-- (spec §4): isenta e teste → completo; ativa e em_atraso → o plano; pausada → o plano, ou completo sem plano; so_exportar e
-- encerrada → nenhum. A mesma tabela está em `planoEfetivo` (src/modules/planos/recursos.ts); mudou aqui, muda lá.
CREATE OR REPLACE FUNCTION app_plano_efetivo(p_estado text, p_plano text) RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE
    WHEN p_estado IN ('isenta', 'teste') THEN 'completo'
    WHEN p_estado IN ('ativa', 'em_atraso') THEN p_plano
    WHEN p_estado = 'pausada' THEN coalesce(p_plano, 'completo')
    ELSE NULL
  END
$$;
--> statement-breakpoint
-- O plano e a assinatura só mudam pela admin (contexto vazio) e pelo worker (a cobrança da Entrega 3). Toda outra sessão,
-- inclusive a `nutri`, recebe 42501; o UPDATE sem mudança dessas colunas passa.
CREATE OR REPLACE FUNCTION app_tenants_assinatura_da_admin() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF coalesce(app_current_role(), '') NOT IN ('', 'worker')
     AND (NEW.plano, NEW.assinatura_estado, NEW.assinatura_estado_em)
         IS DISTINCT FROM (OLD.plano, OLD.assinatura_estado, OLD.assinatura_estado_em) THEN
    RAISE EXCEPTION 'só a admin muda o plano e a assinatura do consultório' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tenants_assinatura_da_admin BEFORE UPDATE ON tenants FOR EACH ROW EXECUTE FUNCTION app_tenants_assinatura_da_admin();
--> statement-breakpoint
-- Limite de 30 pacientes ativos do Essencial (plano efetivo; spec §4, LIMITE_PACIENTES_ESSENCIAL em
-- src/modules/planos/catalogo.ts — mudou lá, muda aqui). Age no cadastro e na reativação (o paciente que passa a `ativo`).
-- SECURITY INVOKER: a contagem roda com a RLS da sessão — `nutri`, `recepcao` (paciente ativo é visível a ela), `worker` e
-- `publico` (`gravarPedido` insere a pessoa nova na sessão `publico`, src/modules/agenda/agendamento-publico.ts; ela lê
-- `patients` só com a `tenant_isolation`) veem todos os ativos do tenant; as sessões de paciente e de conta não inserem nem
-- reativam paciente. A trava por consultório serializa dois cadastros simultâneos no 30º (READ COMMITTED: a contagem depois
-- da trava enxerga o que o outro gravou). P0001 com mensagem fixa (MENSAGEM_SEGURA em src/db/errors.ts).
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
  SELECT app_plano_efetivo(t.assinatura_estado, t.plano) INTO v_plano FROM tenants t WHERE t.id = NEW.tenant_id;
  IF v_plano IS DISTINCT FROM 'essencial' THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('patients_limite_do_plano'), hashtext(NEW.tenant_id::text));
  SELECT count(*) INTO v_ativos FROM patients p WHERE p.tenant_id = NEW.tenant_id AND p.status = 'ativo' AND p.id <> NEW.id;
  IF v_ativos >= 30 THEN
    RAISE EXCEPTION 'limite de pacientes ativos do plano' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER patients_limite_do_plano BEFORE INSERT OR UPDATE OF status ON patients FOR EACH ROW EXECUTE FUNCTION app_patients_limite_do_plano();
