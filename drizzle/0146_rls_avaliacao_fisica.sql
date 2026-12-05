-- Plano 21 (spec §9.1–9.3, §9.5, RN-342, RN-343, RN-347 a RN-352, AF-D14, AF-D31, AF-D48, AF-D55, AF-D57, AF-D58, AF-D62).
-- CLAUDE.md regras 2, 8 e 9. As duas tabelas novas são só da equipe: staff_only, nada em PUBLICO_LIBERADO nem em
-- PACIENTE_ESCREVE (o titular recebe tudo pela exportação). Auditadas (dado de saúde): antropometria_arquivos e
-- antropometria_versoes.
SELECT app_enable_tenant_rls('anthropometry_files');
--> statement-breakpoint
SELECT app_enable_patient_rls('anthropometry_files');
--> statement-breakpoint
SELECT app_enable_staff_only('anthropometry_files');
--> statement-breakpoint
SELECT app_enable_audit('anthropometry_files', 'antropometria_arquivos');
--> statement-breakpoint
SELECT app_enable_tenant_rls('anthropometry_versoes');
--> statement-breakpoint
SELECT app_enable_patient_rls('anthropometry_versoes');
--> statement-breakpoint
SELECT app_enable_staff_only('anthropometry_versoes');
--> statement-breakpoint
SELECT app_enable_audit('anthropometry_versoes', 'antropometria_versoes');
--> statement-breakpoint
-- AF-D55: sem REVOKE UPDATE em anthropometry_files — o gatilho anthropometry_files_imutavel recusa a mudança e deixa passar o
-- UPDATE sem efeito (o teste de isolamento roda `set tenant_id = tenant_id` em toda tabela fora de SO_INSERE)
REVOKE TRUNCATE ON anthropometry_files FROM nutri_app_role;
--> statement-breakpoint
-- RN-343 / AF-D55: versões só de inclusão. Saem só pela cascata da avaliação (FK ON DELETE CASCADE): as ações referenciais
-- rodam como dono da tabela que referencia, sem a RLS forçada nem o REVOKE (precedentes: exam_submission_files e
-- lembretes_rotina_envios). Sem gatilho de profundidade (pg_trigger_depth() > 1 deixaria qualquer gatilho de outra tabela
-- apagar versões). O único UPDATE é o de app_anonimizar_avaliacoes (SECURITY DEFINER, abaixo).
REVOKE UPDATE, DELETE, TRUNCATE ON anthropometry_versoes FROM nutri_app_role;
--> statement-breakpoint
-- AF-D58 (recria a da 0102): a sessão de paciente também não vê as fotos e os anexos da avaliação física — nem quantas
-- existem, nem quando foram incluídas, nem o caminho. No rebase: a última migration que recria esta política vence; juntar
-- a lista de tipos com a da `main` do momento (spec §9.5).
DROP POLICY paciente_arquivos ON stored_files;
--> statement-breakpoint
CREATE POLICY paciente_arquivos ON stored_files AS RESTRICTIVE FOR ALL
  USING (
    app_current_role() IS DISTINCT FROM 'paciente'
    OR (patient_id = app_current_patient() AND tipo NOT IN ('documento_base', 'documento_digitalizado', 'exame_pagina', 'avaliacao_foto', 'avaliacao_anexo'))
    OR tipo = 'logo'
    OR (tipo = 'capa' AND EXISTS (SELECT 1 FROM contents c WHERE c.tenant_id = stored_files.tenant_id AND c.capa_path = stored_files.caminho))
  )
  WITH CHECK (app_current_role() IS DISTINCT FROM 'paciente' OR patient_id = app_current_patient());
--> statement-breakpoint
-- paciente_arquivo_insert (0102) não muda.
--
-- AF-D57 / RN-342 (spec §9.1): gatilho BEFORE UPDATE de anthropometry, no molde de app_fin_lancamentos_regras (0123).
--   (1) id, tenant_id, patient_id, consultation_id e created_at são fixos para todo papel → 42501 (antes do WITH CHECK da
--       RLS: anthropometry em IMUTAVEIS no teste de isolamento);
--   (2) a mudança clínica é detectada POR DIFERENÇA (to_jsonb(NEW) − to_jsonb(OLD), sem updated_at e sem imc — coluna
--       gerada, nula em NEW no BEFORE), não por lista: uma coluna clínica criada por um plano futuro também não muda sem
--       versão. Sem mudança, o UPDATE passa e updated_at fica (o UPDATE sem efeito do teste de isolamento);
--   (3) exceção da anonimização (AF-D48), só quando valem juntas: contexto `worker`; o marcador local
--       app.avaliacao_anonimizando = '1' (ligado só por app_anonimizar_avaliacoes); o titular bloqueado, ainda não
--       anonimizado e com o prazo vencido no fuso do consultório; e `observacao` indo a nula como ÚNICA mudança. As defesas
--       não confiam no marcador: qualquer sessão liga um GUC local com set_config (molde da 0123);
--   (3b) na sessão `nutri` do próprio tenant, o titular bloqueado ou anonimizado → 42501 (FOR KEY SHARE; escrita em tabela
--       de paciente confere o titular no banco, molde da 0123 — revisão da T1a). Outros papéis e outro tenant não leem
--       nada aqui (a recusa, quando houver, é da RLS ou do passo 4); contexto vazio e worker não ganham recusa nova;
--   (4) fora da exceção, exige em anthropometry_versoes uma linha desta avaliação com a `versao` máxima e gravada nesta
--       transação (alterado_em >= transaction_timestamp()); sem ela → 42501 (NGS1.12.01 no banco, não só no módulo);
--   (5) updated_at pelo relógio do banco (concorrência otimista, RN-342): o valor mandado pelo UPDATE não vale.
-- search_path fixo e nomes qualificados (defesa da tabela temporária, 0007, T4-R2a).
CREATE OR REPLACE FUNCTION app_anthropometry_colunas_fixas() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
  v_status text;
  v_anonimizado timestamptz;
  v_vencido boolean;
BEGIN
  IF (NEW.id, NEW.tenant_id, NEW.patient_id, NEW.consultation_id, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.patient_id, OLD.consultation_id, OLD.created_at) THEN
    RAISE EXCEPTION 'coluna fixa da avaliação física' USING ERRCODE = '42501';
  END IF;

  IF (to_jsonb(NEW) - 'updated_at' - 'imc') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'updated_at' - 'imc') THEN
    NEW.updated_at := OLD.updated_at;
    RETURN NEW;
  END IF;

  IF r = 'worker'
     AND coalesce(current_setting('app.avaliacao_anonimizando', true), '') = '1'
     AND NEW.observacao IS NULL
     AND (to_jsonb(NEW) - 'observacao' - 'updated_at' - 'imc') IS NOT DISTINCT FROM (to_jsonb(OLD) - 'observacao' - 'updated_at' - 'imc') THEN
    SELECT p.status, p.anonimizado_em,
           (p.anonimizar_apos IS NOT NULL AND p.anonimizar_apos < (now() AT TIME ZONE t.fuso)::date)
      INTO v_status, v_anonimizado, v_vencido
      FROM public.patients p JOIN public.tenants t ON t.id = p.tenant_id
      WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
      FOR KEY SHARE OF p;
    IF v_status = 'bloqueado' AND v_anonimizado IS NULL AND v_vencido IS TRUE THEN
      NEW.updated_at := clock_timestamp();
      RETURN NEW;
    END IF;
  END IF;

  IF r = 'nutri' AND NEW.tenant_id = app_current_tenant() THEN
    SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
      FROM public.patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
      FOR KEY SHARE;
    IF v_status = 'bloqueado' OR v_anonimizado IS NOT NULL THEN
      RAISE EXCEPTION 'paciente bloqueado ou anonimizado: a avaliação física não é editada' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.anthropometry_versoes v
     WHERE v.tenant_id = OLD.tenant_id AND v.patient_id = OLD.patient_id AND v.anthropometry_id = OLD.id
       AND v.alterado_em >= transaction_timestamp()
       AND v.versao = (SELECT max(m.versao) FROM public.anthropometry_versoes m
                        WHERE m.tenant_id = OLD.tenant_id AND m.patient_id = OLD.patient_id AND m.anthropometry_id = OLD.id)
  ) THEN
    RAISE EXCEPTION 'edição da avaliação física sem a versão gravada nesta transação' USING ERRCODE = '42501';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER anthropometry_colunas_fixas BEFORE UPDATE ON anthropometry FOR EACH ROW EXECUTE FUNCTION app_anthropometry_colunas_fixas();
--> statement-breakpoint
-- RN-347, RN-348 (spec §9.2): gatilho BEFORE INSERT de anthropometry_files, na ordem da 0123. O BEFORE roda antes do WITH
-- CHECK da RLS, então a ordem importa:
--   (1) contexto vazio ou `worker` → 42501 (só a equipe grava);
--   (2) qualquer papel diferente de `nutri` → RETURN NEW SEM ler nada: paciente, publico e conta são recusados pela RLS da
--       própria tabela (staff_only, publico_negado, tenant_isolation);
--   (3) NEW.tenant_id diferente do tenant da sessão → RETURN NEW: a tenant_isolation recusa com a mensagem da RLS.
--       Lendo antes, nesses contextos viria vazio pela RLS e a recusa mudaria de mensagem (test/isolamento.test.ts,
--       violaRlsDe; src/db/avaliacao-fisica-schema.test.ts);
--   (4) só então: autoria e created_at pelo banco; a concordância (só quando o módulo a mandou preenchida) em nome da
--       usuária da sessão, na hora do banco (o CHECK concordancia_so_foto recusa concordância em anexo e foto sem ela; o
--       concordancia_par, meia concordância); o titular bloqueado ou anonimizado → 42501 (FOR KEY SHARE: espera o
--       FOR UPDATE de um bloqueio em andamento e lê a versão nova; escrita nova em tabela filha confere o titular no banco,
--       molde da 0123); o arquivo apontado é do mesmo tenant, do mesmo paciente e do tipo certo — senão 42501 (um
--       ponteiro errado faria a anonimização de um titular apagar o arquivo de outro, ou travar em 23503).
CREATE OR REPLACE FUNCTION app_anthropometry_files_regras() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
  v_agora timestamptz;
  v_status text;
  v_anonimizado timestamptz;
BEGIN
  IF r = '' OR r = 'worker' THEN
    RAISE EXCEPTION 'arquivo da avaliação física só pela sessão da nutricionista' USING ERRCODE = '42501';
  END IF;
  IF r <> 'nutri' THEN
    RETURN NEW;
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN
    RETURN NEW;
  END IF;

  v_agora := clock_timestamp();
  NEW.criado_por := app_current_user();
  NEW.created_at := v_agora;
  IF NEW.concordancia_em IS NOT NULL THEN
    NEW.concordancia_por := app_current_user();
    NEW.concordancia_em := v_agora;
  END IF;

  SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
    FROM public.patients p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.patient_id
    FOR KEY SHARE;
  IF v_status = 'bloqueado' OR v_anonimizado IS NOT NULL THEN
    RAISE EXCEPTION 'paciente bloqueado ou anonimizado: nenhum arquivo novo na avaliação física' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.stored_files s
     WHERE s.caminho = NEW.arquivo_path AND s.tenant_id = NEW.tenant_id AND s.patient_id = NEW.patient_id
       AND s.tipo = CASE WHEN NEW.tipo = 'foto' THEN 'avaliacao_foto' ELSE 'avaliacao_anexo' END
  ) THEN
    RAISE EXCEPTION 'o arquivo apontado não é deste paciente ou não é do tipo da avaliação física' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER anthropometry_files_regras BEFORE INSERT ON anthropometry_files FOR EACH ROW EXECUTE FUNCTION app_anthropometry_files_regras();
--> statement-breakpoint
-- AF-D55: sem UPDATE para todo papel; o UPDATE sem efeito passa (isolamento). Uma posição se troca excluindo e incluindo.
CREATE OR REPLACE FUNCTION app_anthropometry_files_imutavel() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'arquivo da avaliação física não muda (exclua e inclua de novo)' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER anthropometry_files_imutavel BEFORE UPDATE ON anthropometry_files FOR EACH ROW EXECUTE FUNCTION app_anthropometry_files_imutavel();
--> statement-breakpoint
-- AF-D62 (RN-350, RN-352): o DELETE só pela sessão `nutri` com o paciente ativo ou arquivado (nunca bloqueado nem
-- anonimizado: no pedido de exclusão as fotos ficam, como prontuário) e pelo `worker` com o titular bloqueado e o prazo
-- vencido no fuso do consultório (a anonimização) ou já anonimizado (a rede de segurança diária). O resto, inclusive o
-- contexto vazio → 42501. Paciente, publico e conta não veem linha (staff_only): o gatilho nem dispara.
CREATE OR REPLACE FUNCTION app_anthropometry_files_sem_apagar() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
  v_status text;
  v_anonimizado timestamptz;
  v_vencido boolean;
BEGIN
  IF r = 'nutri' OR r = 'worker' THEN
    SELECT p.status, p.anonimizado_em,
           (p.anonimizar_apos IS NOT NULL AND p.anonimizar_apos < (now() AT TIME ZONE t.fuso)::date)
      INTO v_status, v_anonimizado, v_vencido
      FROM public.patients p JOIN public.tenants t ON t.id = p.tenant_id
      WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id
      FOR KEY SHARE OF p;
    IF r = 'nutri' AND v_status IN ('ativo', 'arquivado') AND v_anonimizado IS NULL THEN
      RETURN OLD;
    END IF;
    IF r = 'worker' AND (v_anonimizado IS NOT NULL OR (v_status = 'bloqueado' AND v_vencido IS TRUE)) THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'arquivo da avaliação física de paciente bloqueado só sai na anonimização' USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
CREATE TRIGGER anthropometry_files_sem_apagar BEFORE DELETE ON anthropometry_files FOR EACH ROW EXECUTE FUNCTION app_anthropometry_files_sem_apagar();
--> statement-breakpoint
-- RN-343: quem alterou e quando, pelo banco (o valor mandado pelo módulo não vale). AF-D57: o gatilho de anthropometry
-- confere `alterado_em >= transaction_timestamp()`. Revisão da T1a (molde da 0123): só na sessão `nutri` do próprio tenant,
-- nessa ordem, lê o titular (FOR KEY SHARE) e recusa bloqueado ou anonimizado com 42501; outro tenant e os outros papéis
-- seguem sem ler nada (a recusa é da RLS, com a mensagem dela — violaRlsDe); contexto vazio e worker sem recusa nova.
CREATE OR REPLACE FUNCTION app_anthropometry_versoes_regras() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
  v_status text;
  v_anonimizado timestamptz;
BEGIN
  NEW.alterado_por := app_current_user();
  NEW.alterado_em := clock_timestamp();
  IF r <> 'nutri' THEN
    RETURN NEW;
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN
    RETURN NEW;
  END IF;
  SELECT p.status, p.anonimizado_em INTO v_status, v_anonimizado
    FROM public.patients p WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.patient_id
    FOR KEY SHARE;
  IF v_status = 'bloqueado' OR v_anonimizado IS NOT NULL THEN
    RAISE EXCEPTION 'paciente bloqueado ou anonimizado: nenhuma versão nova da avaliação física' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER anthropometry_versoes_regras BEFORE INSERT ON anthropometry_versoes FOR EACH ROW EXECUTE FUNCTION app_anthropometry_versoes_regras();
--> statement-breakpoint
-- AF-D48 / RN-352 (molde da app_anonimizar_financeiro, 0123, e da app_anonimizar_autorizacoes_ia, 0108): chamada por
-- anonimizarVencidos na transação do UPDATE de `patients`, antes dele. Contexto `worker` de um tenant, titular bloqueado,
-- ainda não anonimizado e com o prazo de guarda vencido no fuso do consultório (FOR UPDATE do paciente). Os textos livres da
-- equipe saem: a justificativa de cada versão vira o marcador (dentro dos 5 a 500 caracteres do CHECK), a chave
-- `observacao` sai de `dados` e anthropometry.observacao vai a nula; a avaliação, as versões (com os valores clínicos,
-- NGS1.12.01) e os cálculos ficam. SECURITY DEFINER: o UPDATE de anthropometry_versoes foi revogado de nutri_app_role. O
-- SECURITY DEFINER não muda app_current_role() (lê o GUC da sessão), então o gatilho anthropometry_colunas_fixas confere de
-- novo papel, titular e coluna. O marcador liga só durante o UPDATE (desligado no fim, para não valer até o fim da
-- transação). search_path fixo e nomes qualificados.
CREATE OR REPLACE FUNCTION app_anonimizar_avaliacoes(p_patient uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant uuid := app_current_tenant();
  v_marcador constant text := 'Texto removido na anonimização.';
BEGIN
  IF v_tenant IS NULL OR app_current_role() IS DISTINCT FROM 'worker' THEN
    RAISE EXCEPTION 'app_anonimizar_avaliacoes() só roda no contexto worker de um tenant' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.patients p JOIN public.tenants t ON t.id = p.tenant_id
    WHERE p.id = p_patient AND p.tenant_id = v_tenant AND p.status = 'bloqueado' AND p.anonimizado_em IS NULL
      AND p.anonimizar_apos IS NOT NULL AND p.anonimizar_apos < (now() AT TIME ZONE t.fuso)::date
    FOR UPDATE OF p;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'app_anonimizar_avaliacoes(): paciente não bloqueado com o prazo vencido neste tenant' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('app.avaliacao_anonimizando', '1', true);
  UPDATE public.anthropometry_versoes v
     SET justificativa = v_marcador, dados = v.dados - 'observacao'
   WHERE v.tenant_id = v_tenant AND v.patient_id = p_patient
     AND (v.justificativa IS DISTINCT FROM v_marcador OR v.dados ? 'observacao');
  UPDATE public.anthropometry a
     SET observacao = NULL
   WHERE a.tenant_id = v_tenant AND a.patient_id = p_patient AND a.observacao IS NOT NULL;
  PERFORM set_config('app.avaliacao_anonimizando', '', true);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_anonimizar_avaliacoes(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_anonimizar_avaliacoes(uuid) TO nutri_app_role;
