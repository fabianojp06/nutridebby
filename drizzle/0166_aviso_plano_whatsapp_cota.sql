-- PD-134 (proposta 1, Opção A, decisão do dono de 15/12/2026): o aviso do plano alimentar por WhatsApp (`plano_novo` no canal
-- `whatsapp`) conta na cota do mês (CONTA_COTA, src/modules/notificacoes/whatsapp/cota.ts). A métrica do admin
-- `mensagens_whatsapp_mes` conta os mesmos tipos (src/modules/plataforma/metricas.test.ts). Corpo copiado da última definição
-- (0131_rls_agenda_2.sql); só a lista de `n.tipo` ganha 'plano_novo'. Sem tipo novo no CHECK (`plano_novo` já existe),
-- sem coluna nem tabela. CREATE OR REPLACE mantém dono e privilégios.
CREATE OR REPLACE FUNCTION admin_tenant_metrics()
RETURNS TABLE (
  tenant_id uuid,
  arquivos bigint,
  armazenamento_bytes bigint,
  pacientes_ativos bigint,
  consultas_mes bigint,
  mensagens_whatsapp_mes bigint
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  t record;
  v_inicio_mes timestamptz;
  v_fim_mes timestamptz;
BEGIN
  IF coalesce(current_setting('app.tenant_id', true), '') <> '' THEN
    RAISE EXCEPTION 'admin_tenant_metrics() não pode rodar dentro de withTenant (contexto app.* de um tenant ativo)'
      USING ERRCODE = '55000';
  END IF;
  FOR t IN SELECT tn.id, tn.armazenamento_bytes AS bytes, tn.fuso FROM public.tenants tn ORDER BY tn.created_at LOOP
    PERFORM set_config('app.tenant_id', t.id::text, true);
    PERFORM set_config('app.role', 'worker', true);
    PERFORM set_config('app.patient_id', '', true);
    v_inicio_mes := date_trunc('month', now() AT TIME ZONE t.fuso) AT TIME ZONE t.fuso;
    v_fim_mes := (date_trunc('month', now() AT TIME ZONE t.fuso) + interval '1 month') AT TIME ZONE t.fuso;
    tenant_id := t.id;
    armazenamento_bytes := t.bytes;
    SELECT count(*) INTO arquivos FROM public.stored_files sf WHERE sf.tenant_id = t.id;
    SELECT count(*) INTO pacientes_ativos FROM public.patients p WHERE p.tenant_id = t.id AND p.status = 'ativo';
    SELECT count(*) INTO consultas_mes FROM public.appointments a
      WHERE a.tenant_id = t.id AND a.status NOT IN ('cancelada', 'solicitada') AND a.inicio >= v_inicio_mes AND a.inicio < v_fim_mes;
    SELECT count(*) INTO mensagens_whatsapp_mes FROM public.notifications n
      WHERE n.tenant_id = t.id AND n.canal = 'whatsapp' AND n.tipo IN ('lembrete_24h', 'lembrete_2h', 'convite_paciente', 'plano_novo')
        AND n.enviada_em >= v_inicio_mes AND n.enviada_em < v_fim_mes;
    RETURN NEXT;
  END LOOP;
  PERFORM set_config('app.tenant_id', '', true);
  PERFORM set_config('app.role', '', true);
END $$;
