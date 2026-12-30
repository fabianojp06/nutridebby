-- Planos e Cobrança, Entrega 3 (E3-01a; plano docs/superpowers/plans/2026-12-30-nutrideby-planos-entrega-3.md, Task 1).
-- Por que esta custom existe: a 0173 (gerada) só cria `cobrancas` e `asaas_eventos`, as colunas novas de `tenants` e de
-- `cobranca_config` e troca os CHECKs de `admin_actions` ("expandir": nenhuma linha muda de comportamento). Aqui ficam as
-- regras que o Drizzle não escreve:
--   1. RLS de `cobrancas` (tenant, que já fecha para a recepção desde a 0139, e staff_only) e os REVOKEs: a cobrança nunca se
--      apaga (cancela-se ou estorna-se) e o evento do webhook só sai pela limpeza de 90 dias (Decisão 25), nunca por TRUNCATE.
--   2. Gatilho `cobrancas_regras`, na ordem tenant → papel → regras (TN-D39): linha de outro consultório e papel que a RLS já
--      nega (paciente, publico, conta, recepcao, contexto vazio) voltam NEW para a RLS recusar com a mensagem dela. A
--      nutricionista só cria `criando` em nome próprio, ainda sem nada do Asaas; só leva a própria `criando` a `pendente` ou
--      `falhou` (gravando os ids do Asaas e o link da fatura) e uma aberta a `cancelada` (Decisão 10). O worker insere em
--      qualquer status (renovação, cobrança da assinatura desconhecida e duplicidade, Task 4) e muda tudo menos `id`,
--      `tenant_id`, `ambiente`, `tipo` e `created_at`.
--   3. Gatilho `asaas_eventos_sem_papel`: a tabela não tem tenant_id (o evento chega antes de se saber o consultório) e só o
--      contexto vazio (a rota do webhook e o job, fora de withTenant) a escreve; toda sessão com papel, 42501.
--   4. app_tenants_assinatura_da_admin refeita (corpo da 0172): as colunas novas da assinatura e do Asaas entram na lista
--      protegida. A `nutri` e os outros papéis recebem 42501; o worker só passa com `app.assinatura_motor = 'on'`.

-- 1. RLS e privilégios ------------------------------------------------------------------------------------------------
SELECT app_enable_tenant_rls('cobrancas');
--> statement-breakpoint
SELECT app_enable_staff_only('cobrancas');
--> statement-breakpoint
REVOKE DELETE, TRUNCATE ON cobrancas FROM nutri_app_role;
--> statement-breakpoint
REVOKE TRUNCATE ON asaas_eventos FROM nutri_app_role;
--> statement-breakpoint

-- 2. Regras da cobrança por papel ---------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_cobrancas_regras() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
  -- o que a nutricionista grava ao ligar a própria cobrança ao Asaas; o resto da linha fica como estava
  ligar text[] := ARRAY['status', 'asaas_id', 'asaas_parcelamento_id', 'asaas_assinatura_id', 'link_fatura', 'updated_at'];
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() OR r NOT IN ('nutri', 'worker') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF r = 'worker' THEN RETURN NEW; END IF;
    IF NEW.status = 'criando' AND NEW.solicitado_por IS NOT NULL AND NEW.solicitado_por IS NOT DISTINCT FROM app_current_user()
       AND NEW.asaas_id IS NULL AND NEW.asaas_parcelamento_id IS NULL AND NEW.asaas_assinatura_id IS NULL AND NEW.link_fatura IS NULL
       AND NEW.pago_em IS NULL AND NEW.estornado_em IS NULL AND NOT NEW.duplicidade
       AND NEW.nota_status IS NULL AND NEW.nota_asaas_id IS NULL AND NEW.nota_url IS NULL THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'a nutricionista só cria a cobrança em nome próprio, antes de ir ao Asaas' USING ERRCODE = '42501';
  END IF;
  IF to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;
  IF r = 'worker' THEN
    IF (NEW.id, NEW.tenant_id, NEW.ambiente, NEW.tipo, NEW.created_at)
       IS NOT DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.ambiente, OLD.tipo, OLD.created_at) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'o id, o consultório, o ambiente, o tipo e a criação da cobrança não mudam' USING ERRCODE = '42501';
  END IF;
  -- sessão `nutri`
  IF OLD.status = 'criando' AND NEW.status IN ('pendente', 'falhou')
     AND OLD.solicitado_por IS NOT DISTINCT FROM app_current_user()
     AND (to_jsonb(NEW) - ligar) = (to_jsonb(OLD) - ligar) THEN
    RETURN NEW;
  END IF;
  IF OLD.status IN ('criando', 'pendente', 'vencida') AND NEW.status = 'cancelada'
     AND (to_jsonb(NEW) - ARRAY['status', 'updated_at']) = (to_jsonb(OLD) - ARRAY['status', 'updated_at']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'a nutricionista só liga a própria cobrança ao Asaas ou cancela uma aberta' USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
CREATE TRIGGER cobrancas_regras BEFORE INSERT OR UPDATE ON cobrancas FOR EACH ROW EXECUTE FUNCTION app_cobrancas_regras();
--> statement-breakpoint

-- 3. Eventos do webhook: só o contexto vazio ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_asaas_eventos_sem_papel() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF app_current_role() IS NOT NULL THEN
    RAISE EXCEPTION 'os eventos do Asaas só são gravados fora de contexto' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER asaas_eventos_sem_papel BEFORE INSERT OR UPDATE OR DELETE ON asaas_eventos FOR EACH ROW EXECUTE FUNCTION app_asaas_eventos_sem_papel();
--> statement-breakpoint

-- 4. Gatilho da assinatura (0172 + as colunas da Entrega 3) ---------------------------------------------------------------
-- O corpo da 0172, com as colunas novas na lista protegida: ciclo e forma (atuais e da renovação), plano da renovação,
-- renovação cancelada, primeiro pagamento, início do período e o cliente e a assinatura no Asaas. Só a admin (contexto vazio)
-- e o worker com `app.assinatura_motor = 'on'` mudam; toda outra sessão, 42501; o UPDATE sem mudança dessas colunas passa.
-- A entrada no plano efetivo Essencial segue com a trava do limite e a recusa P0001 com mais de 30 ativos
-- (LIMITE_PACIENTES_ESSENCIAL em src/modules/planos/catalogo.ts — mudou lá, muda aqui).
CREATE OR REPLACE FUNCTION app_tenants_assinatura_da_admin() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_role text := coalesce(app_current_role(), '');
BEGIN
  IF (NEW.plano, NEW.assinatura_estado, NEW.assinatura_estado_em, NEW.assinatura_periodo_fim, NEW.assinatura_pausa_de,
      NEW.assinatura_pausa_dias, NEW.assinatura_isenta_pela_admin, NEW.assinatura_ciclo_ref, NEW.eliminacao_avisada_em,
      NEW.eliminacao_inventario, NEW.dados_eliminados_em,
      NEW.assinatura_ciclo, NEW.assinatura_forma, NEW.assinatura_plano_proximo, NEW.assinatura_ciclo_proximo,
      NEW.assinatura_forma_proxima, NEW.assinatura_renovacao_cancelada_em, NEW.assinatura_primeiro_pagamento_em,
      NEW.assinatura_periodo_inicio, NEW.asaas_ambiente, NEW.asaas_cliente_id, NEW.asaas_assinatura_id)
     IS DISTINCT FROM (OLD.plano, OLD.assinatura_estado, OLD.assinatura_estado_em, OLD.assinatura_periodo_fim, OLD.assinatura_pausa_de,
      OLD.assinatura_pausa_dias, OLD.assinatura_isenta_pela_admin, OLD.assinatura_ciclo_ref, OLD.eliminacao_avisada_em,
      OLD.eliminacao_inventario, OLD.dados_eliminados_em,
      OLD.assinatura_ciclo, OLD.assinatura_forma, OLD.assinatura_plano_proximo, OLD.assinatura_ciclo_proximo,
      OLD.assinatura_forma_proxima, OLD.assinatura_renovacao_cancelada_em, OLD.assinatura_primeiro_pagamento_em,
      OLD.assinatura_periodo_inicio, OLD.asaas_ambiente, OLD.asaas_cliente_id, OLD.asaas_assinatura_id)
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
