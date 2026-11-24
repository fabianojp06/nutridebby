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
