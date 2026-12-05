-- Plano 28 (spec §9.1, §9.2, §9.5, §9.6; SP-D3, SP-D50, SP-D51, SP-D58). CLAUDE.md regras 2, 8 e 9.
-- Uma custom só, colada de novo a cada regeneração (sessoes-paralelas.md §5). Ordem da §9.5: RLS de site_profissional;
-- RLS de opinioes; funções SECURITY DEFINER da §9.3 (app_opinioes_config na T4b, app_opinioes_publicadas e
-- app_opinioes_resumo na T4c; provadas com dono NOBYPASSRLS em src/db/migrate-owner.test.ts, SP-D57); gatilhos
-- opinioes_regras, opinioes_eventos e opinioes_sem_apagar (T4b), a função app_opiniao_apagar_a_pedido (onda de correções da
-- T4b, D1 de 24/11/2026; SECURITY INVOKER desde a T4c) e site_profissional_sem_apagar_com_foto (T4b, M4); REVOKE TRUNCATE.
-- Recepção (Plano 26): enquanto o 26 PR 2 não estiver na main, app_enable_tenant_rls não nega a recepção; quando ele entrar
-- (antes ou depois deste), as duas tabelas ficam negadas a ela (recepcao_negada) — nenhuma recebe app_allow_recepcao (C-570).
--
-- site_profissional (SP-D3): staff_only — o rascunho do site não é do paciente. O publico lê só a linha publicada:
-- app_allow_publico('select') + a RESTRICTIVE site_so_publicado_ao_publico. O nome NÃO começa com `publico` (SP-D50, molde
-- AG-D64): findPublicoViolations lê toda política `publico%` e, numa tabela de PUBLICO_LIBERADO, aceita só as
-- publico_sem_<comando>. FOR SELECT basta: INSERT, UPDATE e DELETE do publico já caem em publico_sem_*; o SELECT … FOR
-- UPDATE do publico também (publico_sem_update esconde a linha). Sem patient_id: sem auditoria (RN-599).
SELECT app_enable_tenant_rls('site_profissional');
--> statement-breakpoint
SELECT app_enable_staff_only('site_profissional');
--> statement-breakpoint
SELECT app_allow_publico('site_profissional', 'select');
--> statement-breakpoint
CREATE POLICY site_so_publicado_ao_publico ON site_profissional AS RESTRICTIVE FOR SELECT
  USING (app_current_role() IS DISTINCT FROM 'publico' OR publicado_em IS NOT NULL);
--> statement-breakpoint
-- opinioes (RN-574 a RN-582): o paciente vê só a própria (patient_isolation) e cria, altera e apaga a própria (as regras de
-- cada papel ficam no gatilho opinioes_regras, T4b); escritas auditadas (entidade `opinioes`, "Opiniões sobre o
-- atendimento", regra 8). Fora de staff_only e de PUBLICO_LIBERADO: o publico só lê pelas funções de projeção (§9.3).
SELECT app_enable_tenant_rls('opinioes');
--> statement-breakpoint
SELECT app_enable_patient_rls('opinioes');
--> statement-breakpoint
SELECT app_enable_audit('opinioes', 'opinioes');
--> statement-breakpoint
SELECT app_allow_paciente_escrita('opinioes', 'insert', 'update', 'delete');
--> statement-breakpoint
-- A sessão de paciente sem login (convite, links, webhook, contexto da IA Nutri, "No app do paciente") não lê nem grava a
-- opinião, nem a própria: dar, alterar, retirar e apagar exigem o app com a conta do titular (molde
-- patient_cadastro_paciente_com_conta, 0125).
CREATE POLICY paciente_opiniao_com_conta ON opinioes AS RESTRICTIVE FOR ALL
  USING (app_current_role() IS DISTINCT FROM 'paciente' OR app_current_user() IS NOT NULL)
  WITH CHECK (app_current_role() IS DISTINCT FROM 'paciente' OR app_current_user() IS NOT NULL);
--> statement-breakpoint
-- ↓ Funções SECURITY DEFINER (§9.3, molde 0083): app_opinioes_config (T4b: o gatilho opinioes_regras a confere no INSERT;
-- desvio da divisão SP-D58, sem ela a T4b não teria como provar o "pedido desligado"), app_opinioes_publicadas e
-- app_opinioes_resumo (T4c).
-- app_opinioes_config() (RN-574, RN-576; SP-D3, SP-D76): o paciente não lê site_profissional (staff_only) — a função lê, como
-- worker, só as duas chaves do próprio consultório. `ativas` = pedido ligado; `no_site` = site publicado, com CRN e nome
-- profissional, e "Mostrar opiniões no site". Falso e falso sem linha, com o consultório suspenso (tenants.status, SP-D76),
-- fora da sessão de paciente (nutri, publico, worker, conta e, com o Plano 26, recepcao) e com tenant ou paciente nulos.
-- Guarda app.role e app.patient_id e os devolve antes de cada RETURN (a política e o gatilho que a chamam continuam vendo
-- `paciente`).
CREATE OR REPLACE FUNCTION app_opinioes_config()
RETURNS TABLE (ativas boolean, no_site boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := current_setting('app.role', true);
  v_patient text := current_setting('app.patient_id', true);
  v_tenant uuid := public.app_current_tenant();
  v_ativas boolean;
  v_no_site boolean;
BEGIN
  IF v_role IS DISTINCT FROM 'paciente' OR nullif(v_patient, '') IS NULL OR v_tenant IS NULL THEN
    ativas := false;
    no_site := false;
    RETURN NEXT;
    RETURN;
  END IF;
  PERFORM set_config('app.role', 'worker', true);
  PERFORM set_config('app.patient_id', '', true);
  SELECT s.opinioes_ativas,
         s.opinioes_no_site AND s.publicado_em IS NOT NULL
           AND nullif(btrim(t.crn), '') IS NOT NULL AND nullif(btrim(t.nome_profissional), '') IS NOT NULL
    INTO v_ativas, v_no_site
    FROM public.site_profissional s
    JOIN public.tenants t ON t.id = s.tenant_id
   WHERE s.tenant_id = v_tenant AND t.status = 'ativa';
  PERFORM set_config('app.role', v_role, true);
  PERFORM set_config('app.patient_id', v_patient, true);
  ativas := coalesce(v_ativas, false);
  no_site := coalesce(v_no_site, false);
  RETURN NEXT;
  RETURN;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_opinioes_config() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_opinioes_config() TO nutri_app_role;
--> statement-breakpoint
-- app_opinioes_publicadas(p_limite) (RN-569, CS-561; SP-D40, SP-D76; T4c): o site lê as opiniões só por aqui — opinioes é
-- negada ao publico (publico_negado). Só na sessão `publico`, com o consultório ativo, com CRN e nome profissional (as
-- mesmas condições do `no_site` da app_opinioes_config), o site publicado e "Mostrar opiniões no site"; só `publicada`
-- com a autorização de pé, de titular com acesso ao portal (`ativo`, não anonimizado, com conta; SP-D40: quem não entra
-- no app não teria como retirar a autorização) e com 18 anos ou mais hoje no fuso do consultório (data de nascimento não
-- nula; a mesma conta do gatilho opinioes_regras no INSERT — decisão provisória da orquestradora de 24/11/2026, até o
-- advogado, E-09 item 23, LGPD art. 14: o titular que a data corrigida deixa menor, ou sem data, sai do site sem a
-- opinião ser apagada e volta quando a data volta). Chaves fechadas: nota, comentário, nome no site, o
-- mês (primeiro dia do mês de created_at no fuso do consultório) e a resposta — nunca id, patient_id, datas exatas ou quem
-- moderou. Ordem moderada_em desc (id para desempatar); p_limite cortado a 1..20 (nulo = 1). Vazio fora do publico, com
-- tenant nulo ou com o site sem opiniões. Lê como `worker` (troca de papel do molde 0083), filtra à mão pelo tenant da
-- sessão e devolve app.role e app.patient_id antes do RETURN.
CREATE OR REPLACE FUNCTION app_opinioes_publicadas(p_limite int)
RETURNS TABLE (nota smallint, comentario text, nome_no_site text, mes date, resposta text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := current_setting('app.role', true);
  v_patient text := current_setting('app.patient_id', true);
  v_tenant uuid := public.app_current_tenant();
  v_limite int := least(greatest(p_limite, 1), 20);
BEGIN
  IF v_role IS DISTINCT FROM 'publico' OR v_tenant IS NULL THEN
    RETURN;
  END IF;
  PERFORM set_config('app.role', 'worker', true);
  PERFORM set_config('app.patient_id', '', true);
  RETURN QUERY
    SELECT o.nota, o.comentario, o.nome_no_site, date_trunc('month', o.created_at AT TIME ZONE t.fuso)::date, o.resposta
      FROM public.opinioes o
      JOIN public.tenants t ON t.id = o.tenant_id
      JOIN public.site_profissional s ON s.tenant_id = o.tenant_id
      JOIN public.patients p ON p.tenant_id = o.tenant_id AND p.id = o.patient_id
     WHERE o.tenant_id = v_tenant AND t.status = 'ativa' AND s.publicado_em IS NOT NULL AND s.opinioes_no_site
       AND nullif(btrim(t.crn), '') IS NOT NULL AND nullif(btrim(t.nome_profissional), '') IS NOT NULL
       AND o.situacao = 'publicada' AND o.autorizou_publicar_em IS NOT NULL
       AND p.status = 'ativo' AND p.anonimizado_em IS NULL AND p.user_id IS NOT NULL
       AND p.data_nascimento IS NOT NULL
       AND p.data_nascimento <= ((now() AT TIME ZONE t.fuso)::date - interval '18 years')::date
     ORDER BY o.moderada_em DESC, o.id
     LIMIT v_limite;
  PERFORM set_config('app.role', v_role, true);
  PERFORM set_config('app.patient_id', v_patient, true);
  RETURN;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_opinioes_publicadas(int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_opinioes_publicadas(int) TO nutri_app_role;
--> statement-breakpoint
-- app_opinioes_resumo() (RN-582, CS-563; SP-D40, SP-D76; T4c): a média (uma casa) e o total de TODAS as opiniões dos últimos
-- 24 meses (created_at) de titulares com acesso ao portal e com 18 anos ou mais hoje (data de nascimento não nula; o mesmo
-- filtro provisório da app_opinioes_publicadas, 24/11/2026) — publicadas ou não, autorizadas ou não (a média não conta só as
-- boas; CDC, art. 37) —, só com 5 notas ou mais (o agregado menor identificaria alguém; LGPD, art. 12). Mesmas condições da
-- app_opinioes_publicadas (sessão `publico`, consultório ativo com CRN e nome profissional, site publicado com "Mostrar
-- opiniões no site"). Sempre uma linha: (null, null) abaixo de 5 e em toda recusa. Mesma troca de papel e mesma
-- restauração do contexto.
CREATE OR REPLACE FUNCTION app_opinioes_resumo()
RETURNS TABLE (media numeric(2,1), total int)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := current_setting('app.role', true);
  v_patient text := current_setting('app.patient_id', true);
  v_tenant uuid := public.app_current_tenant();
  v_media numeric;
  v_total int;
BEGIN
  media := NULL;
  total := NULL;
  IF v_role IS DISTINCT FROM 'publico' OR v_tenant IS NULL THEN
    RETURN NEXT;
    RETURN;
  END IF;
  PERFORM set_config('app.role', 'worker', true);
  PERFORM set_config('app.patient_id', '', true);
  SELECT avg(o.nota), count(*)::int INTO v_media, v_total
    FROM public.opinioes o
    JOIN public.tenants t ON t.id = o.tenant_id
    JOIN public.site_profissional s ON s.tenant_id = o.tenant_id
    JOIN public.patients p ON p.tenant_id = o.tenant_id AND p.id = o.patient_id
   WHERE o.tenant_id = v_tenant AND t.status = 'ativa' AND s.publicado_em IS NOT NULL AND s.opinioes_no_site
     AND nullif(btrim(t.crn), '') IS NOT NULL AND nullif(btrim(t.nome_profissional), '') IS NOT NULL
     AND o.created_at >= now() - interval '24 months'
     AND p.status = 'ativo' AND p.anonimizado_em IS NULL AND p.user_id IS NOT NULL
     AND p.data_nascimento IS NOT NULL
     AND p.data_nascimento <= ((now() AT TIME ZONE t.fuso)::date - interval '18 years')::date;
  PERFORM set_config('app.role', v_role, true);
  PERFORM set_config('app.patient_id', v_patient, true);
  IF v_total >= 5 THEN
    media := round(v_media, 1)::numeric(2,1);
    total := v_total;
  END IF;
  RETURN NEXT;
  RETURN;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_opinioes_resumo() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_opinioes_resumo() TO nutri_app_role;
--> statement-breakpoint
--
-- Gatilho opinioes_regras (§9.2, RN-574, RN-576, RN-577, RN-579, RN-581; SP-D41, SP-D51, SP-D66, SP-D68; molde 0116/0119).
-- Tudo com IS DISTINCT FROM: o UPDATE sem mudança passa. Primeiro decide o papel, antes de ler qualquer outra tabela
-- (SP-D51): o RETURN NEW antecipado deixa a RLS recusar (mensagem "row-level security") o tenant de fora, o publico, a conta
-- e o paciente gravando para outro titular, e nenhuma leitura com NOT FOUND vira variável nula (fail-open).
-- Papéis: contexto vazio passa sem conferir; INSERT só do paciente com conta e elegível; UPDATE do paciente só no que é dele
-- (sem conferir o pedido nem a elegibilidade: alterar e retirar valem sempre, SP-D41); UPDATE da nutri só a moderação e a
-- resposta; todo o resto (worker e, com o Plano 26, a recepção — e qualquer papel novo) → 42501.
-- R-M4 (revisão da T4b): o UPDATE de cada papel é por lista branca (to_jsonb(NEW) - permitidas = to_jsonb(OLD) - permitidas),
-- comparada ANTES de o gatilho atribuir as colunas dele (versao, situacao e moderada_* do paciente; moderada_* e
-- respondida_* da nutri): o cliente nunca as manda diferentes do que estão, e uma coluna nova fica fora das duas listas — o
-- 42501 a recusa até ser decidida aqui (teste "toda coluna de opinioes está decidida", banco.test.ts).
-- N-M1 (revisão da T4b, RN-576): a autorização (no INSERT e na religação) só com app_opinioes_config().no_site — a tela só
-- mostra o texto da autorização nesse caso; sem ele, seria um consentimento não informado.
-- R-M3 (revisão da T4b): no UPDATE do paciente, só a autorizacao_versao decide — nula retira, diferente da de antes autoriza
-- (data do relógio), igual mantém (a data de antes). A autorizou_publicar_em mandada pelo cliente é sempre ignorada, também
-- no INSERT. Com isso o CHECK opinioes_autorizacao_par fica inalcançável pela sessão de paciente (M5 da T4a).
-- R-M1 e R-M2 (revisão da T4b): publicar sem autorização e as colunas NOT NULL nulas (nota, mostrar_como, nome_no_site do
-- paciente; situacao da nutri) dão 42501 do gatilho, antes do CHECK/NOT NULL — o 23514/23502 levaria a linha, com o
-- comentário, ao log do Postgres ("Failing row contains").
-- Versão nova do texto com a autorização ligada (o paciente autoriza de novo, com outro texto): é autorização nova — data do
-- relógio e, se estava não publicada, volta a nova (desvio da T4b: a §9.2 não trata a troca direta de versão).
CREATE OR REPLACE FUNCTION app_opinioes_regras() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(public.app_current_role(), '');
  v_agora timestamptz := clock_timestamp();
  -- R-M4: o que cada papel pode mandar no UPDATE (o resto tem que vir igual ao OLD)
  c_do_paciente CONSTANT text[] := ARRAY['nota', 'comentario', 'mostrar_como', 'nome_no_site', 'autorizacao_versao', 'autorizou_publicar_em', 'updated_at'];
  c_da_nutri CONSTANT text[] := ARRAY['situacao', 'resposta', 'updated_at'];
  v_ativas boolean;
  v_no_site boolean;
  v_status text;
  v_anonimizado timestamptz;
  v_nascimento date;
  v_fuso text;
  v_texto boolean;
  v_retirou boolean;
  v_ligou boolean;
BEGIN
  -- a RLS recusa: outro tenant (inclui o contexto vazio, sem tenant), publico, conta e paciente gravando para outro titular
  IF NEW.tenant_id IS DISTINCT FROM public.app_current_tenant() OR r IN ('publico', 'conta')
     OR (r = 'paciente' AND NEW.patient_id IS DISTINCT FROM public.app_current_patient()) THEN
    RETURN NEW;
  END IF;
  -- colunas fixas para todos: para outro paciente do mesmo tenant a RLS da equipe deixaria passar
  IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
    RAISE EXCEPTION 'coluna fixa da opinião' USING ERRCODE = '42501';
  END IF;
  IF r = '' THEN
    RETURN NEW; -- contexto vazio (migrations, semente do teste pelo dono)
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF r IS DISTINCT FROM 'paciente' THEN
      RAISE EXCEPTION 'só o paciente dá a opinião' USING ERRCODE = '42501';
    END IF;
    IF public.app_current_user() IS NULL THEN
      RAISE EXCEPTION 'a opinião exige o app com a conta do titular' USING ERRCODE = '42501';
    END IF;
    SELECT c.ativas, c.no_site INTO v_ativas, v_no_site FROM public.app_opinioes_config() c;
    IF v_ativas IS NOT TRUE THEN
      RAISE EXCEPTION 'o pedido de opinião está desligado' USING ERRCODE = '42501';
    END IF;
    IF NEW.autorizacao_versao IS NOT NULL AND v_no_site IS NOT TRUE THEN
      RAISE EXCEPTION 'a autorização de publicar só vale com o site mostrando opiniões' USING ERRCODE = '42501';
    END IF;
    -- o paciente pela RLS dele
    SELECT p.status, p.anonimizado_em, p.data_nascimento INTO v_status, v_anonimizado, v_nascimento
      FROM public.patients p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.patient_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'titular sem acesso ao portal' USING ERRCODE = '42501';
    END IF;
    IF v_status IS DISTINCT FROM 'ativo' OR v_anonimizado IS NOT NULL THEN
      RAISE EXCEPTION 'titular sem acesso ao portal' USING ERRCODE = '42501';
    END IF;
    SELECT t.fuso INTO v_fuso FROM public.tenants t WHERE t.id = NEW.tenant_id;
    IF v_nascimento IS NULL OR v_fuso IS NULL
       OR v_nascimento > ((v_agora AT TIME ZONE v_fuso)::date - interval '18 years')::date THEN
      RAISE EXCEPTION 'a opinião é de maiores de 18 anos' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.appointments a
                    WHERE a.tenant_id = NEW.tenant_id AND a.patient_id = NEW.patient_id AND a.status = 'realizada')
       AND NOT EXISTS (SELECT 1 FROM public.consultations c
                        WHERE c.tenant_id = NEW.tenant_id AND c.patient_id = NEW.patient_id) THEN
      RAISE EXCEPTION 'a opinião é de quem já foi atendido' USING ERRCODE = '42501';
    END IF;
    NEW.situacao := 'nova';
    NEW.versao := 1;
    NEW.moderada_por := NULL;
    NEW.moderada_em := NULL;
    NEW.resposta := NULL;
    NEW.respondida_por := NULL;
    NEW.respondida_em := NULL;
    NEW.created_at := v_agora;
    NEW.updated_at := v_agora;
    IF NEW.mostrar_como = 'anonimo' THEN
      NEW.nome_no_site := 'Paciente';
    END IF;
    IF NEW.nota IS NULL OR NEW.mostrar_como IS NULL OR NEW.nome_no_site IS NULL THEN
      RAISE EXCEPTION 'opinião sem nota, sem "mostrar como" ou sem o nome no site' USING ERRCODE = '42501';
    END IF;
    NEW.autorizou_publicar_em := CASE WHEN NEW.autorizacao_versao IS NOT NULL THEN v_agora END;
    RETURN NEW;
  END IF;

  IF r = 'paciente' THEN
    IF public.app_current_user() IS NULL THEN
      RAISE EXCEPTION 'a opinião exige o app com a conta do titular' USING ERRCODE = '42501';
    END IF;
    IF (to_jsonb(NEW) - c_do_paciente) IS DISTINCT FROM (to_jsonb(OLD) - c_do_paciente) THEN
      RAISE EXCEPTION 'o paciente só altera a nota, o comentário, a autorização e como aparece' USING ERRCODE = '42501';
    END IF;
    NEW.updated_at := v_agora;
    IF NEW.mostrar_como = 'anonimo' THEN
      NEW.nome_no_site := 'Paciente';
    END IF;
    IF NEW.nota IS NULL OR NEW.mostrar_como IS NULL OR NEW.nome_no_site IS NULL THEN
      RAISE EXCEPTION 'opinião sem nota, sem "mostrar como" ou sem o nome no site' USING ERRCODE = '42501';
    END IF;
    -- autorização (R-M3): só a versão decide; a data é sempre do gatilho
    v_retirou := OLD.autorizacao_versao IS NOT NULL AND NEW.autorizacao_versao IS NULL;
    v_ligou := NEW.autorizacao_versao IS NOT NULL AND NEW.autorizacao_versao IS DISTINCT FROM OLD.autorizacao_versao;
    IF v_ligou THEN
      SELECT c.no_site INTO v_no_site FROM public.app_opinioes_config() c;
      IF v_no_site IS NOT TRUE THEN
        RAISE EXCEPTION 'a autorização de publicar só vale com o site mostrando opiniões' USING ERRCODE = '42501';
      END IF;
      NEW.autorizou_publicar_em := v_agora;
    ELSIF NEW.autorizacao_versao IS NULL THEN
      NEW.autorizou_publicar_em := NULL;
    ELSE
      NEW.autorizou_publicar_em := OLD.autorizou_publicar_em;
    END IF;
    v_texto := NEW.nota IS DISTINCT FROM OLD.nota OR NEW.comentario IS DISTINCT FROM OLD.comentario
               OR NEW.mostrar_como IS DISTINCT FROM OLD.mostrar_como OR NEW.nome_no_site IS DISTINCT FROM OLD.nome_no_site;
    IF v_texto THEN
      -- SP-D66: o que vai ao site nunca muda sem nova leitura da nutricionista (a resposta fica, RN-581)
      NEW.versao := OLD.versao + 1;
      NEW.situacao := 'nova';
      NEW.moderada_por := NULL;
      NEW.moderada_em := NULL;
    ELSIF v_retirou THEN
      -- sai do site e da fila "Novas"; quem decidiu antes fica no evento do audit_log (RN-576)
      NEW.situacao := 'nao_publicada';
      NEW.moderada_em := v_agora;
      NEW.moderada_por := NULL;
    ELSIF v_ligou AND OLD.situacao = 'nao_publicada' THEN
      -- SP-D68: autorização nova é consentimento novo e pede nova decisão
      NEW.situacao := 'nova';
      NEW.moderada_em := NULL;
      NEW.moderada_por := NULL;
    END IF;
    RETURN NEW;
  END IF;

  IF r = 'nutri' THEN
    IF (to_jsonb(NEW) - c_da_nutri) IS DISTINCT FROM (to_jsonb(OLD) - c_da_nutri) THEN
      RAISE EXCEPTION 'a nutricionista só publica, não publica e responde' USING ERRCODE = '42501';
    END IF;
    IF NEW.situacao IS DISTINCT FROM OLD.situacao OR NEW.resposta IS DISTINCT FROM OLD.resposta THEN
      IF public.app_current_user() IS NULL THEN
        RAISE EXCEPTION 'moderação sem usuária na sessão' USING ERRCODE = '42501';
      END IF;
    END IF;
    IF NEW.situacao IS DISTINCT FROM OLD.situacao THEN
      IF NEW.situacao IS NULL OR NEW.situacao NOT IN ('publicada', 'nao_publicada') THEN
        RAISE EXCEPTION 'a nutricionista só publica ou não publica' USING ERRCODE = '42501';
      END IF;
      NEW.moderada_por := public.app_current_user();
      NEW.moderada_em := v_agora;
    END IF;
    IF NEW.situacao = 'publicada' AND NEW.autorizou_publicar_em IS NULL THEN
      RAISE EXCEPTION 'opinião sem autorização de publicar' USING ERRCODE = '42501';
    END IF;
    IF NEW.resposta IS DISTINCT FROM OLD.resposta THEN
      NEW.respondida_por := CASE WHEN NEW.resposta IS NOT NULL THEN public.app_current_user() END;
      NEW.respondida_em := CASE WHEN NEW.resposta IS NOT NULL THEN v_agora END;
    END IF;
    NEW.updated_at := v_agora;
    RETURN NEW;
  END IF;

  -- worker (não há fluxo: a anonimização apaga), recepção (Plano 26) e qualquer outro papel
  RAISE EXCEPTION 'papel sem escrita em opiniões' USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
CREATE TRIGGER opinioes_regras BEFORE INSERT OR UPDATE ON opinioes FOR EACH ROW EXECUTE FUNCTION app_opinioes_regras();
--> statement-breakpoint
-- Gatilho opinioes_eventos (§9.2, RN-576, SP-D46, SP-D63): a prova da autorização e da moderação, só de inclusão (acao
-- `criar`), com o ator, o IP, o relógio e o titular (patient_id = NEW.patient_id nos quatro: a patient_isolation do
-- audit_log, 0007, recusaria o evento da sessão de paciente com patient_id nulo, e o Histórico filtra por patient_id).
-- Nada do conteúdo: só o id, a versão da autorização ('{id}|{autorizacao_versao}') ou a da opinião ('{id}|v{versao}').
-- A retirada leva a nao_publicada com moderada_por nulo e grava só opiniao_retirou. Não olha o papel.
CREATE OR REPLACE FUNCTION app_opinioes_eventos() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp AS $$
DECLARE
  v_antes_autorizou timestamptz := CASE WHEN TG_OP = 'UPDATE' THEN OLD.autorizou_publicar_em END;
  v_antes_versao text := CASE WHEN TG_OP = 'UPDATE' THEN OLD.autorizacao_versao END;
  v_antes_situacao text := CASE WHEN TG_OP = 'UPDATE' THEN OLD.situacao END;
BEGIN
  IF NEW.autorizou_publicar_em IS NOT NULL
     AND (v_antes_autorizou IS NULL OR NEW.autorizacao_versao IS DISTINCT FROM v_antes_versao) THEN
    INSERT INTO public.audit_log (tenant_id, actor_user_id, acao, entidade, entidade_id, patient_id, ip, criado_em)
    VALUES (NEW.tenant_id, public.app_current_user(), 'criar', 'opiniao_autorizou', NEW.id::text || '|' || NEW.autorizacao_versao,
            NEW.patient_id, public.app_current_ip(), clock_timestamp());
  END IF;
  IF TG_OP = 'UPDATE' AND v_antes_autorizou IS NOT NULL AND NEW.autorizou_publicar_em IS NULL THEN
    INSERT INTO public.audit_log (tenant_id, actor_user_id, acao, entidade, entidade_id, patient_id, ip, criado_em)
    VALUES (NEW.tenant_id, public.app_current_user(), 'criar', 'opiniao_retirou', NEW.id::text || '|' || v_antes_versao,
            NEW.patient_id, public.app_current_ip(), clock_timestamp());
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.situacao IS DISTINCT FROM v_antes_situacao THEN
    IF NEW.situacao = 'publicada' THEN
      INSERT INTO public.audit_log (tenant_id, actor_user_id, acao, entidade, entidade_id, patient_id, ip, criado_em)
      VALUES (NEW.tenant_id, public.app_current_user(), 'criar', 'opiniao_publicou', NEW.id::text || '|v' || NEW.versao,
              NEW.patient_id, public.app_current_ip(), clock_timestamp());
    ELSIF NEW.situacao = 'nao_publicada' AND NEW.moderada_por IS NOT NULL THEN
      INSERT INTO public.audit_log (tenant_id, actor_user_id, acao, entidade, entidade_id, patient_id, ip, criado_em)
      VALUES (NEW.tenant_id, public.app_current_user(), 'criar', 'opiniao_nao_publicou', NEW.id::text || '|v' || NEW.versao,
              NEW.patient_id, public.app_current_ip(), clock_timestamp());
    END IF;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER opinioes_eventos AFTER INSERT OR UPDATE ON opinioes FOR EACH ROW EXECUTE FUNCTION app_opinioes_eventos();
--> statement-breakpoint
-- Gatilho opinioes_sem_apagar (§9.2, RN-580; SP-D19, SP-D48; molde 0120 e 0125): o paciente apaga a própria (a RLS já limita
-- à dele); a nutricionista não apaga opinião (só "Não publicar": a média contaria só as boas), salvo com o titular já
-- `bloqueado` (a exclusão atendida, na mesma transação) ou, a pedido do titular sem acesso ao portal (critério da SP-D40:
-- não `ativo`, anonimizado ou sem conta; LGPD art. 18, VI e § 3º — D1, decisão do dono de 24/11/2026), só dentro de
-- app_opiniao_apagar_a_pedido, que grava o evento do pedido e liga o marcador local app.opiniao_a_pedido com o id da
-- opinião (molde app.ia_nutri_revogando, 0116/0117); o worker (que também roda no processo web) só com o titular bloqueado
-- ou anonimizado; o contexto vazio (migrations, testes). O resto (recepção, com o Plano 26) → 42501.
CREATE OR REPLACE FUNCTION app_opinioes_sem_apagar() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(public.app_current_role(), '');
  v_bloqueado boolean;
  v_sem_acesso boolean;
BEGIN
  IF r IN ('', 'paciente') THEN
    RETURN OLD;
  END IF;
  IF r = 'nutri' THEN
    SELECT p.status = 'bloqueado', NOT (p.status = 'ativo' AND p.anonimizado_em IS NULL AND p.user_id IS NOT NULL)
      INTO v_bloqueado, v_sem_acesso
      FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id;
    IF v_bloqueado IS TRUE THEN
      RETURN OLD;
    END IF;
    IF v_sem_acesso IS TRUE AND current_setting('app.opiniao_a_pedido', true) = OLD.id::text THEN
      RETURN OLD;
    END IF;
  END IF;
  IF r = 'worker' AND EXISTS (SELECT 1 FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
                                 AND (p.status = 'bloqueado' OR p.anonimizado_em IS NOT NULL)) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'a opinião só é apagada pelo paciente, a pedido dele ou com o titular bloqueado' USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
CREATE TRIGGER opinioes_sem_apagar BEFORE DELETE ON opinioes FOR EACH ROW EXECUTE FUNCTION app_opinioes_sem_apagar();
--> statement-breakpoint
-- app_opiniao_apagar_a_pedido(p_opiniao, p_canal) (RN-580, SP-D19; D1, decisão do dono de 24/11/2026; LGPD art. 18, VI e
-- § 3º; molde app_ia_nutri_revogar, 0117): a nutricionista apaga a opinião a pedido do titular que está sem acesso ao portal
-- (critério da SP-D40) e, por isso, não apaga ele mesmo. Só a sessão `nutri` com usuária; o resto → 42501. O canal do pedido
-- é de uma lista fechada, nunca texto livre (regra 3: texto livre pode levar dado de saúde) — fora dela → 42501. Titular
-- ativo, não anonimizado e com conta → 42501 (ele apaga no app). Opinião que a sessão não enxerga (outro consultório, já
-- apagada) → false, sem evento. Ordem de travas: paciente (FOR SHARE: ninguém o reativa no meio) → opinião (FOR UPDATE).
-- Grava, antes do DELETE, o evento do pedido no audit_log (`criar` de `opiniao_apagada_a_pedido`, entidade_id =
-- '{id}|{canal}', ator = a usuária da sessão, patient_id = o titular, clock_timestamp()); o DELETE grava o `excluir` de
-- sempre (gatilho de auditoria) com a mesma atora. SECURITY INVOKER (revisão da T4b, M1; T4c): lê, trava, grava o evento e
-- apaga como a sessão da nutri (não troca app.role nem app.patient_id: a RLS dela e o gatilho opinioes_sem_apagar valem) —
-- ela já tem tudo isso; ser dona não daria nada além de furar a RLS no banco com dono superusuário. search_path fixo, REVOKE
-- de PUBLIC e EXECUTE só para nutri_app_role, como as SECURITY DEFINER. O marcador app.opiniao_a_pedido só vive em volta do
-- DELETE. No rebase sobre o 26 PR 2: entra em FUNCOES_COM_PAPEL — o critério da guarda é citar o papel, não ser SECURITY
-- DEFINER ("recusa": só a sessão nutri; a recepção recebe 42501).
CREATE OR REPLACE FUNCTION app_opiniao_apagar_a_pedido(p_opiniao uuid, p_canal text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := current_setting('app.role', true);
  v_tenant uuid := public.app_current_tenant();
  v_user uuid := public.app_current_user();
  v_patient uuid;
  v_status text;
  v_anonimizado timestamptz;
  v_conta text;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL OR v_role IS DISTINCT FROM 'nutri' THEN
    RAISE EXCEPTION 'app_opiniao_apagar_a_pedido() só roda na sessão da nutricionista' USING ERRCODE = '42501';
  END IF;
  IF p_canal IS NULL OR p_canal NOT IN ('whatsapp', 'email', 'telefone', 'presencial', 'outro') THEN
    RAISE EXCEPTION 'app_opiniao_apagar_a_pedido(): canal do pedido fora da lista' USING ERRCODE = '42501';
  END IF;
  SELECT o.patient_id INTO v_patient FROM public.opinioes o WHERE o.tenant_id = v_tenant AND o.id = p_opiniao;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  SELECT p.status, p.anonimizado_em, p.user_id::text INTO v_status, v_anonimizado, v_conta
    FROM public.patients p WHERE p.tenant_id = v_tenant AND p.id = v_patient FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'app_opiniao_apagar_a_pedido(): titular fora deste consultório' USING ERRCODE = '42501';
  END IF;
  IF v_status = 'ativo' AND v_anonimizado IS NULL AND v_conta IS NOT NULL THEN
    RAISE EXCEPTION 'app_opiniao_apagar_a_pedido(): o titular entra no portal e apaga a opinião ele mesmo' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.opinioes o WHERE o.tenant_id = v_tenant AND o.id = p_opiniao FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false; -- o paciente apagou entre a leitura e a trava
  END IF;
  INSERT INTO public.audit_log (tenant_id, actor_user_id, acao, entidade, entidade_id, patient_id, ip, criado_em)
  VALUES (v_tenant, v_user, 'criar', 'opiniao_apagada_a_pedido', p_opiniao::text || '|' || p_canal, v_patient,
          public.app_current_ip(), clock_timestamp());
  PERFORM set_config('app.opiniao_a_pedido', p_opiniao::text, true);
  DELETE FROM public.opinioes o WHERE o.tenant_id = v_tenant AND o.id = p_opiniao;
  PERFORM set_config('app.opiniao_a_pedido', '', true);
  RETURN true;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_opiniao_apagar_a_pedido(uuid, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_opiniao_apagar_a_pedido(uuid, text) TO nutri_app_role;
--> statement-breakpoint
-- M4 (revisão da T4a; regra 9): a linha do site com foto não se apaga, para ninguém — a site_foto ficaria órfã em
-- stored_files, contada na cota. A foto sai antes por removerFotoDoSite (apagarArquivo; a FK ON DELETE SET NULL solta o
-- ponteiro) e só então a linha (a semente do E2E faz isso a partir da T5).
CREATE OR REPLACE FUNCTION app_site_profissional_sem_apagar_com_foto() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.foto_path IS NOT NULL THEN
    RAISE EXCEPTION 'a foto do site sai antes da linha (removerFotoDoSite)' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER site_profissional_sem_apagar_com_foto BEFORE DELETE ON site_profissional FOR EACH ROW EXECUTE FUNCTION app_site_profissional_sem_apagar_com_foto();
--> statement-breakpoint
REVOKE TRUNCATE ON site_profissional, opinioes FROM nutri_app_role;
