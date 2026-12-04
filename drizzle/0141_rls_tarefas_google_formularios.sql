-- Plano 29 (spec §9.1–§9.6; RN-600, RN-604, RN-607, RN-612, RN-615, RN-619 a RN-623; TN-D18, TN-D20, TN-D39, TN-D41,
-- TN-D44, TN-D71, TN-D72, TN-D82). CLAUDE.md regras 1, 2 e 8. Uma custom só, colada de novo a cada regeneração
-- (sessoes-paralelas.md §5), nesta ordem: RLS das cinco tabelas; patient_rls de tarefas; staff_only das cinco; auditoria de
-- tarefas; REVOKE TRUNCATE; gatilhos (todos na ordem tenant → papel → regras, TN-D39). Sem função SECURITY DEFINER (TN-D41):
-- o contexto `worker` apaga as tarefas pela RLS.
--
-- As cinco são só da equipe (staff_only, STAFF_ONLY em src/db/rls-guard.ts) e negadas ao público (publico_negado, de
-- app_enable_tenant_rls): nada em PUBLICO_LIBERADO nem em PACIENTE_ESCREVE.
SELECT app_enable_tenant_rls('tarefas');
--> statement-breakpoint
SELECT app_enable_tenant_rls('notas');
--> statement-breakpoint
SELECT app_enable_tenant_rls('formularios_impressao');
--> statement-breakpoint
SELECT app_enable_tenant_rls('google_agenda_conexoes');
--> statement-breakpoint
SELECT app_enable_tenant_rls('google_agenda_eventos');
--> statement-breakpoint
-- PM-T3: a tarefa sem paciente não casa com app_current_patient() (NULL = x não é verdadeiro): invisível a toda sessão de
-- paciente, mesmo sem o staff_only
SELECT app_enable_patient_rls('tarefas');
--> statement-breakpoint
SELECT app_enable_staff_only('tarefas');
--> statement-breakpoint
SELECT app_enable_staff_only('notas');
--> statement-breakpoint
SELECT app_enable_staff_only('formularios_impressao');
--> statement-breakpoint
SELECT app_enable_staff_only('google_agenda_conexoes');
--> statement-breakpoint
SELECT app_enable_staff_only('google_agenda_eventos');
--> statement-breakpoint
-- RN-607 (regra 8): escritas viram audit_log (entidade `tarefas`, "Tarefas"); a tarefa sem paciente grava patient_id nulo
SELECT app_enable_audit('tarefas', 'tarefas');
--> statement-breakpoint
REVOKE TRUNCATE ON tarefas, notas, formularios_impressao, google_agenda_conexoes, google_agenda_eventos FROM nutri_app_role;
--> statement-breakpoint
-- Gatilhos (T1b). Ordem obrigatória em todos (TN-D39, spec §9.1): o BEFORE roda antes do WITH CHECK da RLS, e um 42501
-- próprio do gatilho quebraria violaRlsDe (test/isolamento.test.ts) — e o "conserto" de tirar o NOT FOUND do paciente viraria
-- fail-open. Então:
--   (1) linha de outro tenant (no DELETE, OLD.tenant_id) → RETURN: a RLS recusa, com a mensagem dela;
--   (2) papel fora de `nutri`/`worker` (paciente, publico, conta, recepcao, contexto vazio) → RETURN: a RLS recusa;
--   (3) só então as regras de `nutri` e de `worker`;
--   (4) comparações com IS DISTINCT FROM; o UPDATE sem mudança (`set tenant_id = tenant_id`, que o teste de isolamento faz
--       em toda tabela) passa em qualquer papel.
-- `SET search_path = public, pg_temp` e nomes qualificados (defesa da tabela temporária, 0007). ERRCODE 42501 em toda recusa.
--
-- tarefas (§9.1, RN-601, RN-602, RN-604, RN-612, TN-D72): na sessão `nutri`, `criada_por` = a usuária da sessão no INSERT
-- e fixo depois; a conclusão pela passagem de `concluida_em` (nulo → não nulo: relógio do banco e a usuária; não nulo → nulo:
-- os dois nulos; nas outras, os de OLD); paciente novo ou trocado precisa existir no próprio tenant, sem bloqueio nem
-- anonimização (FOR KEY SHARE: espera o FOR UPDATE de um bloqueio em andamento e lê a versão nova); UPDATE e DELETE de
-- tarefa de titular bloqueado ou anonimizado são recusados (TN-D72). O `worker` não insere nem altera; apaga livremente
-- (anonimização e a rede apagarTarefasDosAnonimizados, RN-612).
CREATE OR REPLACE FUNCTION app_tarefas_regras() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
  v_status text;
  v_anonimizado timestamptz;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.tenant_id IS DISTINCT FROM app_current_tenant() THEN RETURN OLD; END IF;  -- (1)
    IF r NOT IN ('nutri', 'worker') THEN RETURN OLD; END IF;                        -- (2)
    IF r = 'worker' THEN RETURN OLD; END IF;
    IF OLD.patient_id IS NOT NULL THEN
      SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
        FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
        FOR KEY SHARE;
      IF v_status = 'bloqueado' OR v_anonimizado IS NOT NULL THEN
        RAISE EXCEPTION 'tarefa de paciente bloqueado ou anonimizado não muda' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN RETURN NEW; END IF;   -- (1)
  IF r NOT IN ('nutri', 'worker') THEN RETURN NEW; END IF;                          -- (2)
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;  -- (4)
  IF r = 'worker' THEN
    RAISE EXCEPTION 'tarefa só pela sessão da nutricionista' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.criada_por := app_current_user();
    IF NEW.concluida_em IS NOT NULL THEN
      NEW.concluida_em := clock_timestamp();
      NEW.concluida_por := app_current_user();
    ELSE
      NEW.concluida_por := NULL;
    END IF;
  ELSE
    IF (NEW.id, NEW.created_at) IS DISTINCT FROM (OLD.id, OLD.created_at) THEN
      RAISE EXCEPTION 'id e criação da tarefa não mudam' USING ERRCODE = '42501';
    END IF;
    IF OLD.patient_id IS NOT NULL THEN
      SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
        FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
        FOR KEY SHARE;
      IF v_status = 'bloqueado' OR v_anonimizado IS NOT NULL THEN
        RAISE EXCEPTION 'tarefa de paciente bloqueado ou anonimizado não muda' USING ERRCODE = '42501';
      END IF;
    END IF;
    NEW.criada_por := OLD.criada_por;
    IF OLD.concluida_em IS NULL AND NEW.concluida_em IS NOT NULL THEN
      NEW.concluida_em := clock_timestamp();
      NEW.concluida_por := app_current_user();
    ELSIF OLD.concluida_em IS NOT NULL AND NEW.concluida_em IS NULL THEN
      NEW.concluida_por := NULL;
    ELSE
      NEW.concluida_em := OLD.concluida_em;
      NEW.concluida_por := OLD.concluida_por;
    END IF;
  END IF;

  IF NEW.patient_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.patient_id IS DISTINCT FROM OLD.patient_id) THEN
    SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
      FROM public.patients p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.patient_id
      FOR KEY SHARE;
    IF NOT FOUND OR v_status = 'bloqueado' OR v_anonimizado IS NOT NULL THEN
      RAISE EXCEPTION 'tarefa só de paciente ativo do consultório' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tarefas_regras BEFORE INSERT OR UPDATE OR DELETE ON tarefas FOR EACH ROW EXECUTE FUNCTION app_tarefas_regras();
--> statement-breakpoint
-- notas (§9.2, RN-610): autoria pela sessão — `criada_por` no INSERT e fixo depois; `atualizada_por` no INSERT e em todo
-- UPDATE que muda alguma coluna. O `worker` não grava. O DELETE fica com a RLS (a equipe exclui a nota).
CREATE OR REPLACE FUNCTION app_notas_regras() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN RETURN NEW; END IF;   -- (1)
  IF r NOT IN ('nutri', 'worker') THEN RETURN NEW; END IF;                          -- (2)
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;  -- (4)
  IF r = 'worker' THEN
    RAISE EXCEPTION 'nota só pela sessão da nutricionista' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.criada_por := app_current_user();
  ELSE
    IF (NEW.id, NEW.created_at) IS DISTINCT FROM (OLD.id, OLD.created_at) THEN
      RAISE EXCEPTION 'id e criação da nota não mudam' USING ERRCODE = '42501';
    END IF;
    NEW.criada_por := OLD.criada_por;
  END IF;
  NEW.atualizada_por := app_current_user();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER notas_regras BEFORE INSERT OR UPDATE ON notas FOR EACH ROW EXECUTE FUNCTION app_notas_regras();
--> statement-breakpoint
-- formularios_impressao (§9.3, RN-622, RN-623, RN-627): a sessão `nutri` só pede — `status = 'pendente'`, `chave`,
-- `pedido_por` (a usuária da sessão) e `pedido_em` (relógio do banco: conta para os 2 min e os 30 min da RN-622) e, no
-- INSERT, `tipo`/`modelo_id`; `pdf_path` e `gerado_em` nunca. O `worker` só leva o pedido adiante (`status`, `pdf_path`,
-- `gerado_em`) e não cria pedido. `id`, `tenant_id`, `tipo` e `modelo_id` fixos no UPDATE. O DELETE fica com a RLS (a limpeza
-- apaga a linha, sem anular o ponteiro, RN-627).
CREATE OR REPLACE FUNCTION app_formularios_impressao_regras() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN RETURN NEW; END IF;   -- (1)
  IF r NOT IN ('nutri', 'worker') THEN RETURN NEW; END IF;                          -- (2)
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;  -- (4)
  IF TG_OP = 'UPDATE' AND (NEW.id, NEW.tenant_id, NEW.tipo, NEW.modelo_id) IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.tipo, OLD.modelo_id) THEN
    RAISE EXCEPTION 'tipo e modelo do formulário não mudam' USING ERRCODE = '42501';
  END IF;

  IF r = 'worker' THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'o pedido de formulário é da sessão da nutricionista' USING ERRCODE = '42501';
    END IF;
    IF (to_jsonb(NEW) - 'status' - 'pdf_path' - 'gerado_em' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'pdf_path' - 'gerado_em' - 'updated_at') THEN
      RAISE EXCEPTION 'o worker só leva o pedido de formulário adiante' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- nutri
  IF NEW.status IS DISTINCT FROM 'pendente' THEN
    RAISE EXCEPTION 'a nutricionista só pede o formulário (pendente)' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.pdf_path IS NOT NULL OR NEW.gerado_em IS NOT NULL THEN
      RAISE EXCEPTION 'o PDF do formulário é gravado só pelo worker' USING ERRCODE = '42501';
    END IF;
  ELSIF (NEW.pdf_path, NEW.gerado_em) IS DISTINCT FROM (OLD.pdf_path, OLD.gerado_em) THEN
    RAISE EXCEPTION 'o PDF do formulário é gravado só pelo worker' USING ERRCODE = '42501';
  END IF;
  NEW.pedido_por := app_current_user();
  NEW.pedido_em := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER formularios_impressao_regras BEFORE INSERT OR UPDATE ON formularios_impressao FOR EACH ROW EXECUTE FUNCTION app_formularios_impressao_regras();
--> statement-breakpoint
-- google_agenda_conexoes (§9.4, RN-615, RN-619 a RN-621, TN-D44, TN-D82), por lista branca de colunas e transições:
--   `nutri`: INSERT só `ativa`, em nome da própria usuária, com o nome desligado (ligar passa pela confirmação e pelo
--     recordAudit da RN-615) e sem as marcas do worker; UPDATE só (a) de `enviar_nome` (com `enviar_nome_alterado_*` da
--     sessão e do relógio), (b) de `estado` para `desconectando` a partir de `ativa` ou `reconectar` (o `motivo` sai junto), ou
--     (c) a reconexão, só de `reconectar` para `ativa`: token, agenda e e-mail novos, `motivo` e `falhando_desde` nulos,
--     `conectado_por` = a usuária e `conectado_em` = relógio do banco; com outro `google_email`, o nome desligado (TN-D82);
--     DELETE recusado;
--   `worker`: não insere; `estado` só `ativa` → `reconectar` (nunca a volta), `motivo`, `ultimo_envio_em`, `ultima_falha_em`,
--     `falhando_desde` e `aviso_reconectar_em`; DELETE só com `desconectando`.
CREATE OR REPLACE FUNCTION app_google_agenda_conexoes_regras() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.tenant_id IS DISTINCT FROM app_current_tenant() THEN RETURN OLD; END IF;  -- (1)
    IF r NOT IN ('nutri', 'worker') THEN RETURN OLD; END IF;                        -- (2)
    IF r = 'worker' AND OLD.estado = 'desconectando' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'a conexão do Google Agenda só sai pela desconexão' USING ERRCODE = '42501';
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN RETURN NEW; END IF;   -- (1)
  IF r NOT IN ('nutri', 'worker') THEN RETURN NEW; END IF;                          -- (2)
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;  -- (4)

  IF r = 'worker' THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'a conexão do Google Agenda é da sessão da nutricionista' USING ERRCODE = '42501';
    END IF;
    IF (to_jsonb(NEW) - 'estado' - 'motivo' - 'ultimo_envio_em' - 'ultima_falha_em' - 'falhando_desde' - 'aviso_reconectar_em' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'motivo' - 'ultimo_envio_em' - 'ultima_falha_em' - 'falhando_desde' - 'aviso_reconectar_em' - 'updated_at')
       OR (NEW.estado IS DISTINCT FROM OLD.estado AND NOT (OLD.estado = 'ativa' AND NEW.estado = 'reconectar')) THEN
      RAISE EXCEPTION 'o worker só marca a saúde da conexão e o pedido de reconectar' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- nutri
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado IS DISTINCT FROM 'ativa' OR NEW.conectado_por IS DISTINCT FROM app_current_user() THEN
      RAISE EXCEPTION 'a conexão nasce ativa, em nome da usuária da sessão' USING ERRCODE = '42501';
    END IF;
    NEW.conectado_em := clock_timestamp();
    NEW.enviar_nome := false;
    NEW.enviar_nome_alterado_em := NULL;
    NEW.enviar_nome_alterado_por := NULL;
    NEW.motivo := NULL;
    NEW.ultimo_envio_em := NULL;
    NEW.ultima_falha_em := NULL;
    NEW.falhando_desde := NULL;
    NEW.aviso_reconectar_em := NULL;
    RETURN NEW;
  END IF;

  IF OLD.estado = 'reconectar' AND NEW.estado = 'ativa' THEN
    -- (c) a reconexão
    IF (to_jsonb(NEW) - 'refresh_token_selado' - 'calendario_id' - 'google_email' - 'estado' - 'motivo' - 'falhando_desde'
          - 'conectado_por' - 'conectado_em' - 'enviar_nome' - 'enviar_nome_alterado_em' - 'enviar_nome_alterado_por' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'refresh_token_selado' - 'calendario_id' - 'google_email' - 'estado' - 'motivo' - 'falhando_desde'
          - 'conectado_por' - 'conectado_em' - 'enviar_nome' - 'enviar_nome_alterado_em' - 'enviar_nome_alterado_por' - 'updated_at') THEN
      RAISE EXCEPTION 'a reconexão só troca a conta, o token e a agenda' USING ERRCODE = '42501';
    END IF;
    NEW.motivo := NULL;
    NEW.falhando_desde := NULL;
    NEW.conectado_por := app_current_user();
    NEW.conectado_em := clock_timestamp();
    IF NEW.google_email IS DISTINCT FROM OLD.google_email THEN
      NEW.enviar_nome := false;
    ELSE
      NEW.enviar_nome := OLD.enviar_nome;
    END IF;
  ELSIF NEW.estado IS DISTINCT FROM OLD.estado THEN
    -- (b) a desconexão
    IF NEW.estado IS DISTINCT FROM 'desconectando' OR OLD.estado NOT IN ('ativa', 'reconectar')
       OR (to_jsonb(NEW) - 'estado' - 'motivo' - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'estado' - 'motivo' - 'updated_at') THEN
      RAISE EXCEPTION 'a nutricionista só desconecta (ativa ou reconectar) ou reconecta (reconectar)' USING ERRCODE = '42501';
    END IF;
    NEW.motivo := NULL;
    RETURN NEW;
  ELSE
    -- (a) o nome no evento
    IF (to_jsonb(NEW) - 'enviar_nome' - 'enviar_nome_alterado_em' - 'enviar_nome_alterado_por' - 'updated_at')
       IS DISTINCT FROM (to_jsonb(OLD) - 'enviar_nome' - 'enviar_nome_alterado_em' - 'enviar_nome_alterado_por' - 'updated_at') THEN
      RAISE EXCEPTION 'a nutricionista só muda o nome no evento, desconecta ou reconecta' USING ERRCODE = '42501';
    END IF;
  END IF;
  -- quem ligou ou desligou o nome por último (a reconexão com outra conta também desliga)
  IF NEW.enviar_nome IS DISTINCT FROM OLD.enviar_nome THEN
    NEW.enviar_nome_alterado_em := clock_timestamp();
    NEW.enviar_nome_alterado_por := app_current_user();
  ELSE
    NEW.enviar_nome_alterado_em := OLD.enviar_nome_alterado_em;
    NEW.enviar_nome_alterado_por := OLD.enviar_nome_alterado_por;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER google_agenda_conexoes_regras BEFORE INSERT OR UPDATE OR DELETE ON google_agenda_conexoes FOR EACH ROW EXECUTE FUNCTION app_google_agenda_conexoes_regras();
--> statement-breakpoint
-- google_agenda_eventos (§9.5, molde lembretes_rotina_envios_do_worker da 0119, COM a ordem da §9.1): linha de outro tenant e
-- papéis fora da equipe passam para a RLS; INSERT, UPDATE com mudança e DELETE só no papel `worker`; na sessão `nutri`, o
-- UPDATE sem mudança passa e o resto recusa. A sessão `nutri` só lê (contagens e `com_nome` para a exportação, RN-631). O
-- molde 0119 só passa no isolamento porque lembretes_rotina_envios está em COM_MAE; esta tabela não tem mãe.
CREATE OR REPLACE FUNCTION app_google_agenda_eventos_do_worker() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.tenant_id IS DISTINCT FROM app_current_tenant() OR r NOT IN ('nutri', 'worker') THEN RETURN OLD; END IF;  -- (1), (2)
    IF r = 'worker' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'o registro do envio ao Google só pelo worker' USING ERRCODE = '42501';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() OR r NOT IN ('nutri', 'worker') THEN RETURN NEW; END IF;   -- (1), (2)
  IF r = 'worker' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND to_jsonb(NEW) IS NOT DISTINCT FROM to_jsonb(OLD) THEN RETURN NEW; END IF;                -- (4)
  RAISE EXCEPTION 'o registro do envio ao Google só pelo worker' USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
CREATE TRIGGER google_agenda_eventos_do_worker BEFORE INSERT OR UPDATE OR DELETE ON google_agenda_eventos FOR EACH ROW EXECUTE FUNCTION app_google_agenda_eventos_do_worker();
