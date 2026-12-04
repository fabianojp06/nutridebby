-- Plano 27 PR 2 (P27-01g, defesa em profundidade): o gatilho do envio recusa também o pedido ainda não confirmado (consulta
-- 'solicitada', Plano 23), no INSERT e na troca de consulta. A função da 0137 troca de corpo; o gatilho já existe e segue ligado.
--> statement-breakpoint
-- (6) Gatilhos de regras (spec §9.2–§9.4, QP-D35): UPDATE sem mudança passa para todo papel; tenant ou titular de fora da
-- sessão e papéis que não são donos da operação → RETURN NEW (a RLS da própria tabela recusa, com a mensagem que o teste de
-- isolamento espera, violaRlsDe); 42501 só depois. O contexto vazio ('': migration, semente, fábrica) não tem tenant na sessão:
-- para ele não há "tenant de fora", e as regras valem como escritas abaixo. Comparações com IS DISTINCT FROM.
--
-- questionario_envios_regras (BEFORE INSERT OR UPDATE), molde 0119/0116, tudo com IS DISTINCT FROM (QP-D35):
--   0. UPDATE sem mudança (to_jsonb(NEW) - 'updated_at' = to_jsonb(OLD) - 'updated_at') → RETURN NEW, qualquer papel
--   1. NEW.tenant_id ≠ app_current_tenant(), ou papel 'paciente' com NEW.patient_id ≠ app_current_patient() → RETURN NEW
--      (a RLS da própria tabela recusa: os testes negativos do isolamento esperam a mensagem dela, violaRlsDe)
--   2. papel 'publico', 'conta', 'recepcao' — e 'paciente' no INSERT — → RETURN NEW (publico_negado, isolamento da conta,
--      recepcao_negada e paciente_sem_insert recusam)
--   INSERT ('nutri', 'worker', ''): lê o titular FOR KEY SHARE (NOT FOUND → RETURN NEW; status ≠ 'ativo' ou anonimizado_em
--           → 42501): espera o bloqueio em curso e nunca cria envio para titular bloqueado (RN-533);
--           'nutri' e 'worker', com appointment_id: lê a consulta FOR KEY SHARE por (tenant_id, patient_id, id), depois do
--           titular (QP-D33; NOT FOUND → a FK recusa); consulta 'solicitada' (pedido do paciente ainda não confirmado,
--           Plano 23) ou 'cancelada' → 42501 (P27-01g, defesa em profundidade: o módulo já recusa, RN-533, RN-539);
--           'nutri': origem 'nutri', enviado_por = app_current_user(); 'worker'/'': origem 'automatico', enviado_por nulo;
--           para os dois: situacao 'enviado', sem respostas, sem cancelamento, sem anamnese_id;
--           'nutri' e 'worker': enviado_em e created_at := clock_timestamp() (o valor mandado não vale) e expira_em nulo ou
--           <= enviado_em → 42501, antes do CHECK (P27-01d); '' grava o mandado (semente)
--   UPDATE, colunas fixas para todos: id, tenant_id, patient_id, modelo_id, modelo_snapshot, origem, enviado_por, enviado_em,
--           created_at; respostas, respondido_em e respondido_via nunca mudam depois de gravadas
--   'paciente': só enviado → respondido (RN-529), clock_timestamp() < OLD.expira_em, titular ativo e não anonimizado
--           (lê patients FOR KEY SHARE — visível: a sessão de paciente tem update em patients; o módulo já travou antes,
--           QP-D33), respondido_em := clock_timestamp(), respondido_via 'app' ⇔ app_current_user() IS NOT NULL;
--           nenhuma outra coluna (to_jsonb(NEW) - lista = to_jsonb(OLD) - lista); respondido_via fora de 'app'/'link' (ou
--           nulo) e respostas nulas → 42501 do gatilho, antes do CHECK (P27-01c: o 23514 levaria a linha — snapshot e
--           respostas — ao log do Postgres; regra 3)
--   'nutri': enviado → cancelado (cancelado_por = app_current_user(); motivo 'nutri', ou 'paciente_bloqueado' só com o
--           titular já em status 'bloqueado'; cancelado_em := clock_timestamp()); anamnese_id de nulo para valor só em
--           'respondido'; nada mais
--   'worker'/'': enviado → expirado (só com OLD.expira_em <= clock_timestamp() ou, com consulta, o inicio dela já passado);
--           enviado → cancelado (motivo 'consulta_cancelada', cancelado_por nulo, só com a consulta de OLD.appointment_id
--           em 'cancelada' — QP-D59; cancelado_em := clock_timestamp()); com situacao 'enviado', troca de expira_em, com ou
--           sem troca de appointment_id
--           (remarcação e consulta movida, RN-535: lê a consulta de NEW.appointment_id e exige expira_em = inicio dela;
--           consulta 'solicitada' ou 'cancelada' → 42501 — P27-01d, P27-01g —, e expira_em <= OLD.enviado_em → 42501 antes
--           do CHECK — P27-01d: o 23514 do dono/migrator levaria a linha ao log do Postgres)
--   qualquer outro caso: 42501
-- A consulta é lida com FOR KEY SHARE (ordem de travas RN-559: paciente → envio → consulta; no INSERT, titular → consulta). cancelado_em, como
-- respondido_em, é do relógio do banco: o valor mandado não vale (P27-01c).
CREATE OR REPLACE FUNCTION app_questionario_envios_regras() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
  v_status text;
  v_anonimizado timestamptz;
  v_consulta_status text;
  v_inicio timestamptz;
  v_resposta text[] := ARRAY['situacao', 'respostas', 'respondido_em', 'respondido_via', 'updated_at'];
  v_cancelamento text[] := ARRAY['situacao', 'cancelado_em', 'cancelado_por', 'cancelado_motivo', 'updated_at'];
BEGIN
  -- 0
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
    RETURN NEW;
  END IF;
  -- 1
  IF (r <> '' AND NEW.tenant_id IS DISTINCT FROM app_current_tenant())
     OR (r = 'paciente' AND NEW.patient_id IS DISTINCT FROM app_current_patient()) THEN
    RETURN NEW;
  END IF;
  -- 2
  IF r IN ('publico', 'conta', 'recepcao') OR (r = 'paciente' AND TG_OP = 'INSERT') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF r NOT IN ('nutri', 'worker', '') THEN
      RAISE EXCEPTION 'envio de questionário só pela equipe ou pelo envio automático' USING ERRCODE = '42501';
    END IF;
    SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
      FROM public.patients p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.patient_id
      FOR KEY SHARE;
    IF NOT FOUND THEN
      RETURN NEW; -- a FK questionario_envios_paciente_fk recusa
    END IF;
    IF v_status IS DISTINCT FROM 'ativo' OR v_anonimizado IS NOT NULL THEN
      RAISE EXCEPTION 'questionário só para titular ativo' USING ERRCODE = '42501';
    END IF;
    -- P27-01g: pedido ainda não confirmado (solicitada, Plano 23) ou consulta cancelada não recebe envio; a consulta é lida
    -- depois do titular (QP-D33)
    IF r IN ('nutri', 'worker') AND NEW.appointment_id IS NOT NULL THEN
      SELECT a.status INTO v_consulta_status
        FROM public.appointments a WHERE a.tenant_id = NEW.tenant_id AND a.patient_id = NEW.patient_id AND a.id = NEW.appointment_id
        FOR KEY SHARE;
      IF v_consulta_status IN ('solicitada', 'cancelada') THEN
        RAISE EXCEPTION 'o envio não vai para consulta solicitada nem cancelada' USING ERRCODE = '42501';
      END IF;
    END IF;
    IF r = 'nutri' THEN
      IF NEW.origem IS DISTINCT FROM 'nutri' OR NEW.enviado_por IS DISTINCT FROM app_current_user() THEN
        RAISE EXCEPTION 'o envio manual sai em nome da usuária da sessão' USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.origem IS DISTINCT FROM 'automatico' OR NEW.enviado_por IS NOT NULL THEN
      RAISE EXCEPTION 'o worker só faz o envio automático, sem autora' USING ERRCODE = '42501';
    END IF;
    IF NEW.situacao IS DISTINCT FROM 'enviado'
       OR NEW.respostas IS NOT NULL OR NEW.respondido_em IS NOT NULL OR NEW.respondido_via IS NOT NULL
       OR NEW.cancelado_em IS NOT NULL OR NEW.cancelado_por IS NOT NULL OR NEW.cancelado_motivo IS NOT NULL
       OR NEW.anamnese_id IS NOT NULL THEN
      RAISE EXCEPTION 'o envio nasce enviado, sem resposta, cancelamento nem anamnese' USING ERRCODE = '42501';
    END IF;
    -- P27-01d: a data do envio no prontuário é do relógio do banco, e o prazo vem depois dela (42501 antes do CHECK)
    IF r IN ('nutri', 'worker') THEN
      NEW.enviado_em := clock_timestamp();
      NEW.created_at := NEW.enviado_em;
      IF NEW.expira_em IS NULL OR NEW.expira_em <= NEW.enviado_em THEN
        RAISE EXCEPTION 'o prazo do envio precisa ser depois do envio' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE: colunas fixas para todos
  IF (NEW.id, NEW.tenant_id, NEW.patient_id, NEW.modelo_id, NEW.modelo_snapshot, NEW.origem, NEW.enviado_por, NEW.enviado_em, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.patient_id, OLD.modelo_id, OLD.modelo_snapshot, OLD.origem, OLD.enviado_por, OLD.enviado_em, OLD.created_at) THEN
    RAISE EXCEPTION 'coluna fixa do envio de questionário' USING ERRCODE = '42501';
  END IF;
  IF (OLD.respostas IS NOT NULL AND NEW.respostas IS DISTINCT FROM OLD.respostas)
     OR (OLD.respondido_em IS NOT NULL AND NEW.respondido_em IS DISTINCT FROM OLD.respondido_em)
     OR (OLD.respondido_via IS NOT NULL AND NEW.respondido_via IS DISTINCT FROM OLD.respondido_via) THEN
    RAISE EXCEPTION 'as respostas do questionário não mudam depois de gravadas' USING ERRCODE = '42501';
  END IF;

  IF r = 'paciente' THEN
    IF OLD.situacao IS DISTINCT FROM 'enviado' OR NEW.situacao IS DISTINCT FROM 'respondido'
       OR (to_jsonb(NEW) - v_resposta) IS DISTINCT FROM (to_jsonb(OLD) - v_resposta) THEN
      RAISE EXCEPTION 'o paciente só responde o questionário enviado' USING ERRCODE = '42501';
    END IF;
    IF NEW.respondido_via IS NULL OR NEW.respondido_via NOT IN ('app', 'link') OR NEW.respostas IS NULL THEN
      RAISE EXCEPTION 'resposta do questionário sem respostas ou com canal inválido' USING ERRCODE = '42501';
    END IF;
    IF clock_timestamp() >= OLD.expira_em THEN
      RAISE EXCEPTION 'o prazo do questionário acabou' USING ERRCODE = '42501';
    END IF;
    IF (NEW.respondido_via = 'app' AND app_current_user() IS NULL)
       OR (NEW.respondido_via = 'link' AND app_current_user() IS NOT NULL) THEN
      RAISE EXCEPTION 'resposta pelo app só com login; pelo link só sem login' USING ERRCODE = '42501';
    END IF;
    SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
      FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
      FOR KEY SHARE;
    IF NOT FOUND OR v_status IS DISTINCT FROM 'ativo' OR v_anonimizado IS NOT NULL THEN
      RAISE EXCEPTION 'questionário só para titular ativo' USING ERRCODE = '42501';
    END IF;
    NEW.respondido_em := clock_timestamp();
    RETURN NEW;
  END IF;

  IF r = 'nutri' THEN
    IF OLD.situacao = 'enviado' AND NEW.situacao = 'cancelado'
       AND (to_jsonb(NEW) - v_cancelamento) IS NOT DISTINCT FROM (to_jsonb(OLD) - v_cancelamento) THEN
      IF NEW.cancelado_por IS DISTINCT FROM app_current_user() THEN
        RAISE EXCEPTION 'o cancelamento sai em nome da usuária da sessão' USING ERRCODE = '42501';
      END IF;
      IF NEW.cancelado_motivo IS NOT DISTINCT FROM 'nutri' THEN
        NEW.cancelado_em := clock_timestamp();
        RETURN NEW;
      END IF;
      IF NEW.cancelado_motivo IS NOT DISTINCT FROM 'paciente_bloqueado' THEN
        SELECT p.status INTO v_status
          FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
          FOR KEY SHARE;
        IF v_status IS NOT DISTINCT FROM 'bloqueado' THEN
          NEW.cancelado_em := clock_timestamp();
          RETURN NEW;
        END IF;
        RAISE EXCEPTION 'cancelamento por bloqueio só com o titular bloqueado' USING ERRCODE = '42501';
      END IF;
      RAISE EXCEPTION 'a nutricionista cancela pelo motivo nutri ou paciente_bloqueado' USING ERRCODE = '42501';
    END IF;
    IF OLD.situacao = 'respondido' AND OLD.anamnese_id IS NULL AND NEW.anamnese_id IS NOT NULL
       AND (to_jsonb(NEW) - 'anamnese_id' - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'anamnese_id' - 'updated_at') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'a nutricionista só cancela o envio aberto ou liga a anamnese da cópia' USING ERRCODE = '42501';
  END IF;

  IF r IN ('worker', '') AND OLD.situacao = 'enviado' THEN
    IF NEW.situacao = 'expirado'
       AND (to_jsonb(NEW) - 'situacao' - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'situacao' - 'updated_at') THEN
      IF OLD.expira_em <= clock_timestamp() THEN
        RETURN NEW;
      END IF;
      IF OLD.appointment_id IS NOT NULL THEN
        SELECT a.inicio INTO v_inicio
          FROM public.appointments a WHERE a.tenant_id = OLD.tenant_id AND a.id = OLD.appointment_id
          FOR KEY SHARE;
        IF v_inicio <= clock_timestamp() THEN
          RETURN NEW;
        END IF;
      END IF;
      RAISE EXCEPTION 'o envio ainda não venceu' USING ERRCODE = '42501';
    END IF;
    IF NEW.situacao = 'cancelado'
       AND (to_jsonb(NEW) - v_cancelamento) IS NOT DISTINCT FROM (to_jsonb(OLD) - v_cancelamento) THEN
      IF NEW.cancelado_motivo IS DISTINCT FROM 'consulta_cancelada' OR NEW.cancelado_por IS NOT NULL OR OLD.appointment_id IS NULL THEN
        RAISE EXCEPTION 'o worker só cancela pela consulta cancelada, sem autora' USING ERRCODE = '42501';
      END IF;
      SELECT a.status INTO v_consulta_status
        FROM public.appointments a WHERE a.tenant_id = OLD.tenant_id AND a.id = OLD.appointment_id
        FOR KEY SHARE;
      IF v_consulta_status IS NOT DISTINCT FROM 'cancelada' THEN
        NEW.cancelado_em := clock_timestamp();
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'a consulta do envio não foi cancelada' USING ERRCODE = '42501';
    END IF;
    IF NEW.situacao = 'enviado'
       AND (to_jsonb(NEW) - 'expira_em' - 'appointment_id' - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'expira_em' - 'appointment_id' - 'updated_at') THEN
      IF NEW.appointment_id IS NOT NULL THEN
        SELECT a.inicio, a.status INTO v_inicio, v_consulta_status
          FROM public.appointments a WHERE a.tenant_id = NEW.tenant_id AND a.patient_id = NEW.patient_id AND a.id = NEW.appointment_id
          FOR KEY SHARE;
        -- P27-01d: consulta cancelada não recebe o envio (o worker cancela pela consulta, RN-534); P27-01g: nem o pedido ainda
        -- não confirmado (solicitada, Plano 23); o prazo vem depois do envio
        IF v_consulta_status IN ('solicitada', 'cancelada') THEN
          RAISE EXCEPTION 'o envio não passa para uma consulta solicitada nem cancelada' USING ERRCODE = '42501';
        END IF;
        IF NEW.expira_em <= OLD.enviado_em THEN
          RAISE EXCEPTION 'o prazo do envio precisa ser depois do envio' USING ERRCODE = '42501';
        END IF;
        IF NEW.expira_em IS NOT DISTINCT FROM v_inicio THEN
          RETURN NEW;
        END IF;
      END IF;
      RAISE EXCEPTION 'o prazo do envio acompanha o início da consulta' USING ERRCODE = '42501';
    END IF;
  END IF;

  RAISE EXCEPTION 'transição não permitida no envio de questionário' USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
