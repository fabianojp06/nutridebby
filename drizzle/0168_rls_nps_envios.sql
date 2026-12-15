-- PD-135 (NPS, spec docs/superpowers/specs/2026-12-15-nutridebby-nps-design.md, RN-NPS-01 a RN-NPS-14). CLAUDE.md regras 2 e 8.
-- Só expand: tabela nova, políticas, gatilho e permissões; nenhuma linha existente muda.
--
-- (1) nps_envios: dado do titular (sem staff_only: o paciente lê a própria pesquisa; sem app_allow_publico; negada à recepção
-- pela recepcao_negada de app_enable_tenant_rls, RN-NPS-11). O paciente com conta só responde ou dispensa a própria pesquisa
-- aberta, por UPDATE (RN-NPS-05); as transições de cada papel ficam no gatilho nps_envios_regras.
SELECT app_enable_tenant_rls('nps_envios');
--> statement-breakpoint
SELECT app_enable_patient_rls('nps_envios');
--> statement-breakpoint
-- RN-NPS-12: entidade `nps` ("Pesquisa de satisfação (NPS)"); o gatilho grava só ids (nunca a nota nem o motivo)
SELECT app_enable_audit('nps_envios', 'nps');
--> statement-breakpoint
SELECT app_allow_paciente_escrita('nps_envios', 'update');
--> statement-breakpoint
-- RN-NPS-05: a sessão de paciente sem login (convite, links, webhook, contexto da IA Nutri, "No app do paciente") não lê nem
-- grava a pesquisa, nem a própria (molde patient_cadastro_paciente_com_conta, 0125, e paciente_opiniao_com_conta, 0144)
CREATE POLICY paciente_nps_com_conta ON nps_envios AS RESTRICTIVE FOR ALL
  USING (app_current_role() IS DISTINCT FROM 'paciente' OR app_current_user() IS NOT NULL)
  WITH CHECK (app_current_role() IS DISTINCT FROM 'paciente' OR app_current_user() IS NOT NULL);
--> statement-breakpoint
-- RN-NPS-13: a pesquisa expira ou é anonimizada (o motivo vai a nulo), nunca se apaga
REVOKE DELETE, TRUNCATE ON nps_envios FROM nutri_app_role;
--> statement-breakpoint
-- (2) nps_envios_regras (BEFORE INSERT OR UPDATE), molde questionario_envios_regras (0137) e opinioes_regras (0144). Tudo com
-- IS DISTINCT FROM. Ordem: (0) UPDATE sem mudança passa, para todo papel; (1) tenant ou titular de fora da sessão → RETURN NEW
-- (a RLS da própria tabela recusa, com a mensagem que o teste de isolamento espera); (2) publico, conta e recepcao — e o
-- paciente no INSERT — → RETURN NEW (publico_negado, isolamento da conta, recepcao_negada e paciente_sem_insert recusam).
-- Só depois o gatilho lê outra tabela ou trava (nenhuma leitura com NOT FOUND vira variável nula, fail-open).
--   INSERT: só 'worker' (o envio automático) e o contexto vazio ('': migration, semente, fábrica). Nasce `enviada`, sem nota,
--           motivo, resposta nem dispensa. No 'worker' (RN-NPS-02, RN-NPS-03): pg_advisory_xact_lock(hashtext('nps_envios'),
--           hashtext(tenant_id || ':' || patient_id)) e, só DEPOIS da trava (cada comando da função toma um snapshot novo),
--           o titular FOR KEY SHARE (ativo, não anonimizado, com conta no app), o consultório com a pesquisa ligada, a consulta
--           `realizada` do mesmo titular e nenhuma pesquisa dele com enviado_em nos 90 dias anteriores; enviado_em, created_at
--           e updated_at := clock_timestamp() e expira_em := enviado_em + 14 dias (o valor mandado não vale).
--   UPDATE, colunas fixas para todos: id, tenant_id, patient_id, appointment_id, enviado_em, expira_em, created_at.
--   'paciente' (com conta; sem conta a política paciente_nps_com_conta esconde a linha): só da `enviada`, antes de expira_em
--           (relógio do banco), titular ativo e não anonimizado (FOR KEY SHARE) — `enviada` → `respondida` (só status, nota,
--           motivo, respondido_em e updated_at; nota de 0 a 10 e motivo de 1 a 500 caracteres conferidos aqui, 42501 antes do
--           CHECK: o 23514 levaria a linha, com o motivo, ao log do Postgres; respondido_em := clock_timestamp()) ou
--           `enviada` → `dispensada` (só status, dispensado_em e updated_at; dispensado_em := clock_timestamp()).
--   'worker'/'': `enviada` → `expirada` (só o status), com expira_em vencido ou o titular fora (não ativo, anonimizado ou sem
--           conta); motivo → nulo (só ele), com o titular `bloqueado` ou anonimizado (RN-NPS-13: a rede da varredura).
--   'nutri': só motivo → nulo (só ele, e o updated_at), com o titular já `bloqueado` — a exclusão atendida
--           (atenderPedidoExclusao), na mesma transação do UPDATE que leva a `bloqueado`: o motivo é texto livre e não é
--           prontuário (LGPD, art. 18, VI), como a opinião do Plano 28 (molde opinioes_sem_apagar). Fora disso, 42501: a
--           nutricionista só lê; a pesquisa é do paciente.
--   qualquer outro caso: 42501.
CREATE OR REPLACE FUNCTION app_nps_envios_regras() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(public.app_current_role(), '');
  v_agora timestamptz := clock_timestamp();
  v_status text;
  v_anonimizado timestamptz;
  v_conta text;
  c_resposta CONSTANT text[] := ARRAY['status', 'nota', 'motivo', 'respondido_em', 'updated_at'];
  c_dispensa CONSTANT text[] := ARRAY['status', 'dispensado_em', 'updated_at'];
BEGIN
  -- 0
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
    RETURN NEW;
  END IF;
  -- 1
  IF (r <> '' AND NEW.tenant_id IS DISTINCT FROM public.app_current_tenant())
     OR (r = 'paciente' AND NEW.patient_id IS DISTINCT FROM public.app_current_patient()) THEN
    RETURN NEW;
  END IF;
  -- 2
  IF r IN ('publico', 'conta', 'recepcao') OR (r = 'paciente' AND TG_OP = 'INSERT') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF r NOT IN ('worker', '') THEN
      RAISE EXCEPTION 'a pesquisa de satisfação só sai pelo envio automático' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS DISTINCT FROM 'enviada' OR NEW.nota IS NOT NULL OR NEW.motivo IS NOT NULL
       OR NEW.respondido_em IS NOT NULL OR NEW.dispensado_em IS NOT NULL THEN
      RAISE EXCEPTION 'a pesquisa nasce enviada, sem resposta nem dispensa' USING ERRCODE = '42501';
    END IF;
    IF r = '' THEN
      RETURN NEW; -- contexto vazio (semente do teste pelo dono): grava o mandado
    END IF;
    -- RN-NPS-03: a trava do titular antes de qualquer leitura; o EXISTS dos 90 dias, depois dela, vê o que outra
    -- transação gravou e soltou (snapshot novo por comando, função VOLATILE)
    PERFORM pg_advisory_xact_lock(hashtext('nps_envios'), hashtext(NEW.tenant_id::text || ':' || NEW.patient_id::text));
    SELECT p.status, p.anonimizado_em, p.user_id::text INTO v_status, v_anonimizado, v_conta
      FROM public.patients p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.patient_id
      FOR KEY SHARE;
    IF NOT FOUND THEN
      RETURN NEW; -- a FK nps_envios_paciente_fk recusa
    END IF;
    IF v_status IS DISTINCT FROM 'ativo' OR v_anonimizado IS NOT NULL OR v_conta IS NULL THEN
      RAISE EXCEPTION 'pesquisa só para titular ativo com conta no app' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = NEW.tenant_id AND t.nps_ativado_em IS NOT NULL) THEN
      RAISE EXCEPTION 'a pesquisa de satisfação está desligada no consultório' USING ERRCODE = '42501';
    END IF;
    IF NEW.appointment_id IS NULL OR NOT EXISTS (
         SELECT 1 FROM public.appointments a
          WHERE a.tenant_id = NEW.tenant_id AND a.patient_id = NEW.patient_id AND a.id = NEW.appointment_id AND a.status = 'realizada') THEN
      RAISE EXCEPTION 'a pesquisa só segue uma consulta realizada do titular' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.nps_envios e
                WHERE e.tenant_id = NEW.tenant_id AND e.patient_id = NEW.patient_id AND e.enviado_em > v_agora - interval '90 days') THEN
      RAISE EXCEPTION 'no máximo uma pesquisa de satisfação a cada 90 dias' USING ERRCODE = '42501';
    END IF;
    NEW.enviado_em := v_agora;
    NEW.created_at := v_agora;
    NEW.updated_at := v_agora;
    NEW.expira_em := v_agora + interval '14 days';
    RETURN NEW;
  END IF;

  -- UPDATE: colunas fixas para todos
  IF (NEW.id, NEW.tenant_id, NEW.patient_id, NEW.appointment_id, NEW.enviado_em, NEW.expira_em, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.patient_id, OLD.appointment_id, OLD.enviado_em, OLD.expira_em, OLD.created_at) THEN
    RAISE EXCEPTION 'coluna fixa da pesquisa de satisfação' USING ERRCODE = '42501';
  END IF;

  IF r = 'paciente' THEN
    IF OLD.status IS DISTINCT FROM 'enviada' THEN
      RAISE EXCEPTION 'a pesquisa de satisfação não está mais aberta' USING ERRCODE = '42501';
    END IF;
    IF v_agora >= OLD.expira_em THEN
      RAISE EXCEPTION 'o prazo da pesquisa de satisfação acabou' USING ERRCODE = '42501';
    END IF;
    SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
      FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
      FOR KEY SHARE;
    IF NOT FOUND OR v_status IS DISTINCT FROM 'ativo' OR v_anonimizado IS NOT NULL THEN
      RAISE EXCEPTION 'pesquisa só para titular ativo' USING ERRCODE = '42501';
    END IF;
    IF NEW.status IS NOT DISTINCT FROM 'respondida' THEN
      IF (to_jsonb(NEW) - c_resposta) IS DISTINCT FROM (to_jsonb(OLD) - c_resposta) THEN
        RAISE EXCEPTION 'o paciente só grava a nota e o motivo da resposta' USING ERRCODE = '42501';
      END IF;
      IF NEW.nota IS NULL OR NEW.nota < 0 OR NEW.nota > 10 THEN
        RAISE EXCEPTION 'a nota vai de 0 a 10' USING ERRCODE = '42501';
      END IF;
      IF NEW.motivo IS NOT NULL AND (char_length(NEW.motivo) < 1 OR char_length(NEW.motivo) > 500) THEN
        RAISE EXCEPTION 'o motivo tem de 1 a 500 caracteres' USING ERRCODE = '42501';
      END IF;
      NEW.respondido_em := v_agora;
      NEW.updated_at := v_agora;
      RETURN NEW;
    END IF;
    IF NEW.status IS NOT DISTINCT FROM 'dispensada' THEN
      IF (to_jsonb(NEW) - c_dispensa) IS DISTINCT FROM (to_jsonb(OLD) - c_dispensa) THEN
        RAISE EXCEPTION 'o paciente só dispensa a pesquisa' USING ERRCODE = '42501';
      END IF;
      NEW.dispensado_em := v_agora;
      NEW.updated_at := v_agora;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'o paciente só responde ou dispensa a pesquisa aberta' USING ERRCODE = '42501';
  END IF;

  IF r IN ('worker', '') THEN
    -- RN-NPS-04: a aberta vence (prazo passado) ou sai do ar com o titular fora (bloqueado, arquivado, anonimizado, sem conta)
    IF OLD.status = 'enviada' AND NEW.status IS NOT DISTINCT FROM 'expirada'
       AND (to_jsonb(NEW) - 'status' - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'status' - 'updated_at') THEN
      IF OLD.expira_em <= v_agora THEN
        RETURN NEW;
      END IF;
      SELECT p.status, p.anonimizado_em, p.user_id::text INTO v_status, v_anonimizado, v_conta
        FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
        FOR KEY SHARE;
      IF FOUND AND (v_status IS DISTINCT FROM 'ativo' OR v_anonimizado IS NOT NULL OR v_conta IS NULL) THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'a pesquisa de satisfação ainda não venceu' USING ERRCODE = '42501';
    END IF;
    -- RN-NPS-13: na rede da varredura (titular bloqueado ou anonimizado), só o motivo (texto livre) vai a nulo
    IF OLD.motivo IS NOT NULL AND NEW.motivo IS NULL
       AND (to_jsonb(NEW) - 'motivo' - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'motivo' - 'updated_at') THEN
      SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
        FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id;
      IF FOUND AND (v_status = 'bloqueado' OR v_anonimizado IS NOT NULL) THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'o motivo da pesquisa só sai com o titular bloqueado ou anonimizado' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- RN-NPS-13: a exclusão atendida apaga o motivo (só ele) na hora, com o titular já `bloqueado` na mesma transação
  IF r = 'nutri' AND OLD.motivo IS NOT NULL AND NEW.motivo IS NULL
     AND (to_jsonb(NEW) - 'motivo' - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'motivo' - 'updated_at') THEN
    SELECT p.status INTO v_status
      FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
      FOR KEY SHARE;
    IF FOUND AND v_status = 'bloqueado' THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'o motivo da pesquisa só sai na exclusão atendida (titular bloqueado)' USING ERRCODE = '42501';
  END IF;

  RAISE EXCEPTION 'transição não permitida na pesquisa de satisfação' USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
CREATE TRIGGER nps_envios_regras BEFORE INSERT OR UPDATE ON nps_envios FOR EACH ROW EXECUTE FUNCTION app_nps_envios_regras();
