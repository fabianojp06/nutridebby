-- Plano 25, spec v0.5 (CH-D85, RN-453, R-444): a leitura da foto no balão da conversa é auditada UMA vez por pessoa, por
-- foto e por janela (JANELA_AUDITORIA_FOTO_S, 30 min), para a conversa não inundar o audit_log (o 303 da rota /foto é
-- no-store e a URL assinada muda a cada segundo: sem a janela, cada abertura gravaria uma linha por foto visível).
-- Deduplicar pede LER o audit_log, e a sessão de paciente não lê (paciente_sem_leitura, 0085): por isso esta função
-- SECURITY DEFINER, no molde da 0083 — a leitura roda com o papel `worker` do MESMO tenant (set_config local à transação)
-- e o contexto do chamador volta ANTES de gravar (também no erro, como app_chat_aviso_nutri_devido da 0133). A linha nova é
-- gravada com o papel de quem chamou (as políticas de audit_log valem para ele, inclusive patient_isolation no paciente),
-- com app_current_tenant(), app_current_user(), app_current_ip() e clock_timestamp(), como recordAudit.
-- Só a entidade `chat`; só a sessão `nutri` ou a de paciente COM CONTA, do próprio paciente (p_patient_id =
-- app_current_patient()); a `recepcao`, o `worker`, o `publico`, o `conta`, o paciente sem conta e o contexto vazio → 42501.
-- Janela de 1 s a 24 h. A trava (pg_advisory_xact_lock por tenant, ator e mensagem) faz duas buscas ao mesmo tempo gravarem
-- uma linha só. A busca usa o audit_log_busca_idx (tenant_id, entidade, entidade_id, criado_em). Devolve nada: nenhuma linha
-- do audit_log sai daqui. Expand-only: nenhuma tabela, coluna, índice nem gatilho. search_path fixo e nomes qualificados.
CREATE OR REPLACE FUNCTION app_audit_ler_na_janela(p_entidade text, p_entidade_id text, p_patient_id uuid, p_janela_s int) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := current_setting('app.role', true);
  v_patient_txt text := current_setting('app.patient_id', true);
  v_tenant uuid := public.app_current_tenant();
  v_user uuid := public.app_current_user();
  v_existe boolean;
BEGIN
  IF v_tenant IS NULL OR v_user IS NULL
     OR NOT (v_role = 'nutri'
             OR (v_role = 'paciente' AND nullif(v_patient_txt, '') IS NOT NULL AND p_patient_id = public.app_current_patient())) THEN
    RAISE EXCEPTION 'app_audit_ler_na_janela() só roda na sessão nutri ou na de paciente com conta, do próprio paciente' USING ERRCODE = '42501';
  END IF;
  IF p_entidade IS DISTINCT FROM 'chat' THEN
    RAISE EXCEPTION 'app_audit_ler_na_janela() só audita a entidade chat' USING ERRCODE = '42501';
  END IF;
  IF p_entidade_id IS NULL OR p_patient_id IS NULL OR p_janela_s IS NULL OR p_janela_s < 1 OR p_janela_s > 86400 THEN
    RAISE EXCEPTION 'app_audit_ler_na_janela(): mensagem, paciente e janela (1 a 86400 s) obrigatórios' USING ERRCODE = '22023';
  END IF;
  -- fora do bloco com EXCEPTION: a trava fica até o fim da transação de quem chamou (o INSERT abaixo só fica visível no commit)
  PERFORM pg_advisory_xact_lock(hashtext('audit-ler-na-janela'), hashtext(v_tenant::text || ':' || v_user::text || ':' || p_entidade_id));
  BEGIN
    PERFORM set_config('app.role', 'worker', true);
    PERFORM set_config('app.patient_id', '', true);
    v_existe := EXISTS (
      SELECT 1 FROM public.audit_log a
       WHERE a.tenant_id = v_tenant AND a.entidade = p_entidade AND a.entidade_id = p_entidade_id
         AND a.criado_em > clock_timestamp() - make_interval(secs => p_janela_s)
         AND a.acao = 'ler' AND a.actor_user_id = v_user AND a.patient_id = p_patient_id);
    PERFORM set_config('app.role', v_role, true);
    PERFORM set_config('app.patient_id', v_patient_txt, true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.role', v_role, true);
    PERFORM set_config('app.patient_id', v_patient_txt, true);
    RAISE;
  END;
  IF NOT v_existe THEN
    INSERT INTO public.audit_log (tenant_id, actor_user_id, acao, entidade, entidade_id, patient_id, ip, criado_em)
    VALUES (public.app_current_tenant(), public.app_current_user(), 'ler', p_entidade, p_entidade_id, p_patient_id,
            public.app_current_ip(), clock_timestamp());
  END IF;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_audit_ler_na_janela(text, text, uuid, int) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_audit_ler_na_janela(text, text, uuid, int) TO nutri_app_role;
