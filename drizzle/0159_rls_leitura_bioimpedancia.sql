-- Plano 21B (spec §9.4, PD-44): a leitura do relatório da balança pela IA. NENHUMA tabela nova (LB-D1): `ia_tarefas`,
-- `anthropometry`, `anthropometry_files` e `stored_files` já têm RLS, staff_only (onde vale) e auditoria; por isso não há
-- app_enable_* aqui. Tudo *expand* (CS-645): colunas nulas, CHECKs que aceitam as linhas de hoje, nenhum UPDATE de dados.
-- Todas as funções novas e refeitas: SET search_path = public, pg_temp e nomes com public. (molde da 0146). As refeitas
-- são cópia linha a linha da versão em vigor na main (0114, 0099, 0146) e só acrescentam o que está marcado "21B".

-- 1. ia_tarefas: o ponteiro do relatório só aponta para um `avaliacao_laudo` do mesmo tenant e paciente e nunca para um
--    caminho que já é de anthropometry_files (RN-644, "um dono só" no banco, LB-D27). Ordem do molde da 0146: o BEFORE roda
--    antes do WITH CHECK da RLS. Ir a nulo e o UPDATE sem efeito (isolamento) passam.
CREATE OR REPLACE FUNCTION app_ia_tarefas_laudo() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  r text := coalesce(app_current_role(), '');
BEGIN
  IF NEW.laudo_path IS NULL OR (TG_OP = 'UPDATE' AND NEW.laudo_path IS NOT DISTINCT FROM OLD.laudo_path) THEN
    RETURN NEW;
  END IF;
  IF r = '' OR r = 'worker' THEN
    RAISE EXCEPTION 'relatório de tarefa de IA só pela sessão da nutricionista' USING ERRCODE = '42501';
  END IF;
  IF r <> 'nutri' OR NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stored_files s
                  WHERE s.caminho = NEW.laudo_path AND s.tenant_id = NEW.tenant_id
                    AND s.patient_id = NEW.patient_id AND s.tipo = 'avaliacao_laudo') THEN
    RAISE EXCEPTION 'o relatório da tarefa de IA tem de ser um avaliacao_laudo do mesmo paciente' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anthropometry_files f WHERE f.arquivo_path = NEW.laudo_path) THEN
    RAISE EXCEPTION 'o relatório já é laudo de uma avaliação' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER ia_tarefas_laudo BEFORE INSERT OR UPDATE OF laudo_path ON ia_tarefas
  FOR EACH ROW EXECUTE FUNCTION app_ia_tarefas_laudo();
--> statement-breakpoint

-- 2. app_ia_tarefas_imutavel (cópia da 0114) + 21B: a tarefa não troca de relatório (os estados finais seguem livres
--    para anular laudo_path: nenhum bloco da 0114 os congela).
CREATE OR REPLACE FUNCTION app_ia_tarefas_imutavel() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.tenant_id, NEW.patient_id, NEW.tipo, NEW.pedido_por, NEW.modelo, NEW.prompt_versao, NEW.criado_em)
     IS DISTINCT FROM (OLD.id, OLD.tenant_id, OLD.patient_id, OLD.tipo, OLD.pedido_por, OLD.modelo, OLD.prompt_versao, OLD.criado_em) THEN
    RAISE EXCEPTION 'coluna fixa da tarefa de IA' USING ERRCODE = '42501';
  END IF;
  IF NEW.carimbo_dados IS DISTINCT FROM OLD.carimbo_dados
     AND NOT (app_current_role() IS NOT DISTINCT FROM 'worker' AND OLD.status = 'processando'
              AND OLD.enviado_em IS NULL AND NEW.enviado_em IS NOT NULL) THEN
    RAISE EXCEPTION 'coluna fixa da tarefa de IA' USING ERRCODE = '42501';
  END IF;
  IF NEW.exam_id IS NOT NULL AND NEW.exam_id IS DISTINCT FROM OLD.exam_id THEN
    RAISE EXCEPTION 'a tarefa de IA não muda de exame' USING ERRCODE = '42501';
  END IF;
  IF OLD.saiu_em IS NOT NULL AND NEW.saiu_em IS DISTINCT FROM OLD.saiu_em THEN
    RAISE EXCEPTION 'a saída do laudo ao provedor não é apagada nem reescrita' USING ERRCODE = '42501';
  END IF;
  IF OLD.destino IS NOT NULL AND NEW.destino IS DISTINCT FROM OLD.destino THEN
    RAISE EXCEPTION 'o destino da saída ao provedor não muda' USING ERRCODE = '42501';
  END IF;
  -- 21B (RN-644): o relatório da tarefa só é solto (nulo), nunca trocado por outro
  IF NEW.laudo_path IS NOT NULL AND NEW.laudo_path IS DISTINCT FROM OLD.laudo_path THEN
    RAISE EXCEPTION 'a tarefa de IA não muda de relatório' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint

-- 2b. app_ia_tarefas_sem_apagar (cópia da 0099) + 21B: DELETE de tarefa com relatório → 42501 para todo papel (RN-644,
--     RN-660). É a relatoriosPendentesRestantes no banco: a imagem anterior ao PR 2, que apaga as tarefas na anonimização
--     sem conhecer laudo_path, passa a desfazer a anonimização e tentar no dia seguinte, em vez de deixar o relatório sem dono.
CREATE OR REPLACE FUNCTION app_ia_tarefas_sem_apagar() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.laudo_path IS NOT NULL THEN
    RAISE EXCEPTION 'tarefa de IA com relatório pendente não é apagada; solte o relatório antes' USING ERRCODE = '42501';
  END IF;
  IF app_current_role() IS DISTINCT FROM 'worker'
     OR NOT EXISTS (SELECT 1 FROM patients p WHERE p.tenant_id = OLD.tenant_id AND p.id = OLD.patient_id AND p.anonimizado_em IS NOT NULL) THEN
    RAISE EXCEPTION 'tarefas de IA só são apagadas na anonimização do paciente' USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END $$;
--> statement-breakpoint

-- 3. anthropometry: origem por valor (RN-651). O valor de um id: peso_kg e perc_gordura são colunas; o resto, chaves de
--    `bioimpedancia`.
CREATE OR REPLACE FUNCTION app_bia_ia_valor(a public.anthropometry, campo text) RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp AS $$
  SELECT CASE campo WHEN 'peso_kg' THEN to_jsonb(a.peso_kg)
                    WHEN 'perc_gordura' THEN to_jsonb(a.perc_gordura)
                    ELSE a.bioimpedancia -> campo END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_anthropometry_origem_ia() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  v_restam text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.bia_ia_tarefa_id IS NULL THEN RETURN NEW; END IF;
    IF app_current_role() IS DISTINCT FROM 'nutri' OR NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN
      RAISE EXCEPTION 'origem de IA só pela nutricionista' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.ia_tarefas t
      WHERE t.id = NEW.bia_ia_tarefa_id AND t.tenant_id = NEW.tenant_id AND t.patient_id = NEW.patient_id
        AND t.tipo = 'leitura_bioimpedancia' AND t.status = 'pronta'
        AND (t.expira_em IS NULL OR t.expira_em > clock_timestamp())   -- sugestão vencida não dá origem (m3)
      FOR KEY SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'tarefa de IA inválida para a origem' USING ERRCODE = '42501'; END IF;
    -- cada id marcado tem de ter valor gravado nesta linha (I-4 da revisão rls)
    IF EXISTS (SELECT 1 FROM unnest(NEW.bia_ia_campos) c
                WHERE public.app_bia_ia_valor(NEW, c) IS NULL OR public.app_bia_ia_valor(NEW, c) = 'null'::jsonb) THEN
      RAISE EXCEPTION 'origem de IA num campo sem valor' USING ERRCODE = '42501';
    END IF;
    NEW.bia_ia_conferido_por := app_current_user();
    NEW.bia_ia_conferido_em := clock_timestamp();
    RETURN NEW;
  END IF;
  -- UPDATE
  IF OLD.bia_ia_tarefa_id IS NULL THEN
    IF NEW.bia_ia_tarefa_id IS NOT NULL THEN
      RAISE EXCEPTION 'a origem de IA não nasce na edição' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.bia_ia_tarefa_id IS NULL THEN RETURN NEW; END IF;  -- o CHECK anthropometry_bia_ia_junto exige as 4 nulas
  IF NEW.bia_ia_tarefa_id IS DISTINCT FROM OLD.bia_ia_tarefa_id
     OR NEW.bia_ia_conferido_por IS DISTINCT FROM OLD.bia_ia_conferido_por
     OR NEW.bia_ia_conferido_em IS DISTINCT FROM OLD.bia_ia_conferido_em
     OR NOT (NEW.bia_ia_campos <@ OLD.bia_ia_campos) THEN
    RAISE EXCEPTION 'a origem de IA só pode encolher' USING ERRCODE = '42501';
  END IF;
  -- trocar o método para fora de bioimpedancia tira toda a origem (peso_kg pode ficar igual; o CHECK
  -- anthropometry_bia_ia_metodo recusaria a linha com a origem de pé)
  IF NEW.metodo_composicao IS DISTINCT FROM 'bioimpedancia' THEN
    NEW.bia_ia_tarefa_id := NULL; NEW.bia_ia_campos := NULL;
    NEW.bia_ia_conferido_por := NULL; NEW.bia_ia_conferido_em := NULL;
    RETURN NEW;
  END IF;
  -- LB-D29: tira sozinho o id cujo valor mudou (também na edição da imagem anterior, que não conhece a origem)
  SELECT array_agg(c ORDER BY c) INTO v_restam
    FROM unnest(NEW.bia_ia_campos) c
   WHERE public.app_bia_ia_valor(NEW, c) IS NOT DISTINCT FROM public.app_bia_ia_valor(OLD, c);
  IF v_restam IS NULL THEN
    NEW.bia_ia_tarefa_id := NULL; NEW.bia_ia_campos := NULL;
    NEW.bia_ia_conferido_por := NULL; NEW.bia_ia_conferido_em := NULL;
  ELSE
    NEW.bia_ia_campos := v_restam;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- O nome roda DEPOIS de anthropometry_colunas_fixas (ordem alfabética dos gatilhos BEFORE): a mudança de valor já exigiu a
-- versão ali (AF-D57), e a versão guarda a origem de antes. O UPDATE sem efeito do isolamento passa.
CREATE TRIGGER anthropometry_origem_ia BEFORE INSERT OR UPDATE ON anthropometry
  FOR EACH ROW EXECUTE FUNCTION app_anthropometry_origem_ia();
--> statement-breakpoint

-- 4. app_anthropometry_files_regras (cópia da 0146) + 21B: (a) o laudo aceita o tipo novo (e o antigo `avaliacao_anexo`,
--    para a imagem anterior durante o deploy, CS-645); (b) "um dono só" (LB-D27): o caminho não pode ser de uma tarefa de IA.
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
       AND (CASE WHEN NEW.tipo = 'foto' THEN s.tipo = 'avaliacao_foto'
                 WHEN NEW.tipo = 'laudo_equipamento' THEN s.tipo IN ('avaliacao_laudo', 'avaliacao_anexo')
                 ELSE s.tipo = 'avaliacao_anexo' END)
  ) THEN
    RAISE EXCEPTION 'o arquivo apontado não é deste paciente ou não é do tipo da avaliação física' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ia_tarefas t WHERE t.laudo_path = NEW.arquivo_path) THEN
    RAISE EXCEPTION 'o relatório ainda é de uma tarefa de IA' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint

-- 5. stored_files: a sessão de paciente também não vê o relatório (recria a política da 0146 com `avaliacao_laudo`).
DROP POLICY paciente_arquivos ON stored_files;
--> statement-breakpoint
CREATE POLICY paciente_arquivos ON stored_files AS RESTRICTIVE FOR ALL
  USING (
    app_current_role() IS DISTINCT FROM 'paciente'
    OR (patient_id = app_current_patient() AND tipo NOT IN ('documento_base', 'documento_digitalizado', 'exame_pagina', 'avaliacao_foto', 'avaliacao_anexo', 'avaliacao_laudo'))
    OR tipo = 'logo'
    OR (tipo = 'capa' AND EXISTS (SELECT 1 FROM contents c WHERE c.tenant_id = stored_files.tenant_id AND c.capa_path = stored_files.caminho))
  )
  WITH CHECK (app_current_role() IS DISTINCT FROM 'paciente' OR patient_id = app_current_patient());
--> statement-breakpoint
-- paciente_arquivo_insert (0102) não muda: a sessão de paciente não grava `avaliacao_laudo`.
