-- Plano 21B, PR 2 (revisão do PR 1, item 3): a origem de IA de `anthropometry` passa a conferir que cada valor marcado é o
-- da SUGESTÃO da tarefa. Refeita por cópia da `app_anthropometry_origem_ia` da 0159, linha a linha, só acrescentando o que
-- está marcado "21B PR 2": no INSERT, o `resultado` da tarefa `pronta` (lida `FOR KEY SHARE`) tem de ter, para cada id da
-- lista, a linha `ok` com o MESMO valor gravado (ou o mesmo equipamento). Expand (CS-645): só endurece o INSERT com origem,
-- que o app só faz a partir do PR 2; nenhuma linha existente é tocada. O UPDATE não muda.
-- Ids fora da lista dos 14 ficam para o CHECK `anthropometry_bia_ia_campos` (23514), como antes.
CREATE OR REPLACE FUNCTION app_anthropometry_origem_ia() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  v_restam text[];
  v_res jsonb;   -- 21B PR 2: a sugestão da tarefa
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.bia_ia_tarefa_id IS NULL THEN RETURN NEW; END IF;
    IF app_current_role() IS DISTINCT FROM 'nutri' OR NEW.tenant_id IS DISTINCT FROM app_current_tenant() THEN
      RAISE EXCEPTION 'origem de IA só pela nutricionista' USING ERRCODE = '42501';
    END IF;
    SELECT t.resultado INTO v_res FROM public.ia_tarefas t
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
    -- 21B PR 2: e esse valor é o da sugestão (número da linha `ok`; equipamento igual), não um valor digitado com a marca
    IF EXISTS (SELECT 1 FROM unnest(NEW.bia_ia_campos) c
                WHERE c = ANY (ARRAY['perc_gordura', 'massa_gorda_kg', 'perc_massa_magra', 'massa_magra_kg', 'perc_agua', 'agua_kg', 'peso_osseo_kg',
                                     'peso_residual_kg', 'peso_muscular_kg', 'gordura_visceral_nivel', 'idade_metabolica', 'perc_musculo_esqueletico',
                                     'equipamento', 'peso_kg']::text[])
                  AND NOT coalesce(
                    CASE WHEN c = 'equipamento'
                      THEN v_res ->> 'equipamento' IS NOT NULL AND v_res ->> 'equipamento' = NEW.bioimpedancia ->> 'equipamento'
                      ELSE jsonb_typeof(v_res -> 'linhas') = 'array' AND EXISTS (
                             SELECT 1 FROM jsonb_array_elements(v_res -> 'linhas') l
                              WHERE l ->> 'id' = c AND l ->> 'situacao' = 'ok'
                                AND (l ->> 'valor')::numeric = (public.app_bia_ia_valor(NEW, c))::text::numeric)
                    END, false)) THEN
      RAISE EXCEPTION 'origem de IA em valor que não é o da sugestão' USING ERRCODE = '42501';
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
