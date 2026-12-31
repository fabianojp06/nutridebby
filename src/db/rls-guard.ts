import type { Pool, PoolClient } from 'pg';

export type RlsViolation = { table: string; problem: string };

/**
 * Tabelas com tenant_id que seguem outra regra, com a justificativa.
 * foods não é exceção: tem tenant_isolation e, além dela, a política taco_leitura (só SELECT) para as linhas da TACO (Plano 04, D1).
 */
export const RLS_EXCEPTIONS: Record<string, string> = {
  user: 'identidade global do Better Auth: login ocorre antes do contexto de tenant; acesso só via services do M1 (spec §4.1)',
  consents:
    'prova de aceite (termo do paciente, DPA) gravada fora do contexto de tenant, append-only; tenant_id só identifica o vínculo aceito; acesso só por src/modules/plataforma/dpa.ts, src/modules/pacientes/convite-paciente.ts, src/modules/agenda/agendamento-publico.ts (aceite da página pública, D13), src/modules/pacientes/exportacao-job.ts (leitura dos aceites do titular no dados.json), src/modules/portal/termo.ts (novo aceite do termo no portal, US-011), test/portal.ts (helper de testes que grava o aceite do termo do paciente), scripts/e2e-seed.ts (aceites da conta de paciente de vários consultórios do E2E) e test/carga/seed.ts (aceites dos pacientes sintéticos da pilha de carga, P08-03); a anonimização (src/modules/pacientes/lgpd.ts) só pela função app_anonimizar_aceites (0065); aditivo de IA (Plano 11, A-D20): tenant_id do consultório e user_id da nutricionista, termo ia-aditivo-<versão> — linha com tenant_id não é, por si, aceite de paciente; o termo diz qual é',
  invites:
    'lido pelo token antes de existir sessão (o paciente ainda nem tem conta); acesso só por src/modules/plataforma/convites.ts, src/modules/pacientes/convite-paciente.ts e src/modules/plataforma/contas.ts (validade do convite da nutricionista na lista do admin)',
  document_verifications:
    'RN-156: lida pelo código antes de existir contexto de tenant (verificação pública); sem dado de saúde nem do paciente; acesso só por src/modules/documentos/verificacao.ts (guarda em verificacao.test.ts); DELETE e UPDATE revogados, menos situacao/situacao_em (0090)',
};

/** Tabelas com patient_id que não precisam da política de paciente, com a justificativa. */
export const PATIENT_POLICY_EXCEPTIONS: Record<string, string> = {
  stored_files:
    'D4: política própria paciente_arquivos — o paciente vê os próprios arquivos e os do consultório (logo; capa só de conteúdo visível a ele, N38/0085)',
};

interface TenantTableRow {
  table: string;
  rls: boolean;
  forced: boolean;
  has_tenant_policy: boolean;
  has_patient_col: boolean;
  has_patient_policy: boolean;
}

/**
 * Shared table selection for all tenant_id queries.
 * Selects regular and partitioned tables in public schema with a tenant_id column.
 */
const TENANT_TABLES_SELECTION = `
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
 where c.relkind in ('r', 'p')
   and exists (select 1 from information_schema.columns k where k.table_schema = 'public'
               and k.table_name = c.relname and k.column_name = 'tenant_id')
`;

/**
 * Retorna a lista de tabelas (regulares e particionadas) com coluna tenant_id.
 */
export async function listTenantTables(db: Pool | PoolClient): Promise<string[]> {
  const { rows } = await db.query<{ table: string }>(`
    select c.relname as table
    ${TENANT_TABLES_SELECTION}
     order by 1`);
  return rows.map(r => r.table);
}

export async function findRlsViolations(db: Pool | PoolClient): Promise<RlsViolation[]> {
  const { rows } = await db.query<TenantTableRow>(`
    select c.relname as table,
           c.relrowsecurity as rls,
           c.relforcerowsecurity as forced,
           exists (select 1 from pg_policies p where p.schemaname = 'public'
                   and p.tablename = c.relname and p.policyname = 'tenant_isolation') as has_tenant_policy,
           (c.relname = 'patients' or exists (select 1 from information_schema.columns k where k.table_schema = 'public'
                   and k.table_name = c.relname and k.column_name = 'patient_id')) as has_patient_col,
           exists (select 1 from pg_policies p where p.schemaname = 'public'
                   and p.tablename = c.relname and p.policyname = 'patient_isolation') as has_patient_policy
    ${TENANT_TABLES_SELECTION}
     order by 1`);

  const out: RlsViolation[] = [];
  for (const r of rows) {
    if (RLS_EXCEPTIONS[r.table]) continue;
    if (!r.rls) out.push({ table: r.table, problem: 'RLS não habilitada' });
    else if (!r.forced) out.push({ table: r.table, problem: 'RLS não forçada' });
    else if (!r.has_tenant_policy) out.push({ table: r.table, problem: 'sem política tenant_isolation' });
    if (r.has_patient_col && !r.has_patient_policy && !PATIENT_POLICY_EXCEPTIONS[r.table]) {
      out.push({ table: r.table, problem: 'sem política patient_isolation' });
    }
  }
  return out;
}

/** Nomes citados nas listas de exceção que não existem no banco (lista esquecida após renomear/remover). */
export async function findStaleExceptions(
  db: Pool | PoolClient,
  maps: Record<string, Record<string, unknown>>,
): Promise<string[]> {
  const nomes = [...new Set(Object.values(maps).flatMap((m) => Object.keys(m)))];
  if (!nomes.length) return [];
  const { rows } = await db.query<{ t: string }>(
    `select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      where c.relname = any($1)`,
    [nomes],
  );
  const existentes = new Set(rows.map((r) => r.t));
  return Object.entries(maps).flatMap(([mapa, m]) =>
    Object.keys(m)
      .filter((t) => !existentes.has(t))
      .map((t) => `${mapa}: ${t}`),
  );
}

/** Tabelas que a sessão de paciente nunca vê (política RESTRICTIVE staff_only), com o motivo. */
export const STAFF_ONLY: Record<string, string> = {
  patient_tags: 'US-019: o paciente não vê etiquetas, nem no JSON da API',
  patient_tag_links: 'US-019: o paciente não vê etiquetas, nem no JSON da API',
  consultation_notes: 'US-016: o paciente nunca vê as notas privadas, nem no JSON da API',
  availability_rules: 'US-030 / D11: o paciente só recebe horários livres já calculados, nunca as regras',
  availability_blocks: 'US-030 / D11: o motivo do bloqueio pode ser pessoal ("Médico")',
  public_booking_requests: 'RN-16: pedido da página pública (código, contato) — só o contexto publico e a equipe',
  whatsapp_conexoes: 'D2: número e estado do WhatsApp do consultório — só a equipe',
  signed_document_notes: 'Res. CFN 656, art. 3º, XII / D15 da spec de documentos: justificativa de uso e motivo de cancelamento — só a equipe (a exportação do titular lê pelo worker)',
  ia_tarefas: 'Plano 11 (spec da IA §3): pedidos e sugestões da IA — só a equipe; o paciente nunca vê, nem os próprios',
  ia_uso: 'Plano 11 (D3): registro técnico de custo da IA — só a equipe (o admin lê pela função admin_metricas_ia)',
  ia_geracoes_modelos: 'Plano 14B (US-123 (d)): pedidos de modelos sugeridos pela IA — registro técnico da equipe; não tem paciente',
  lembretes_rotina_envios: 'Plano 17 (§5.5): marca técnica do último horário enviado de cada lembrete — escrita só pelo worker (gatilho lembretes_rotina_envios_do_worker, 0119) e apagada só por ele ou pela cascata do lembrete (lembretes_rotina_envios_sem_apagar, 0129); o paciente vê os lembretes, não a marca',
  fin_configuracoes: 'Plano 20 (F-D1): financeiro do consultório — só a nutricionista; o titular recebe o que é dele pela exportação (inclusão explícita)',
  fin_categorias: 'Plano 20 (F-D1): financeiro do consultório — só a nutricionista; o titular recebe o que é dele pela exportação (inclusão explícita)',
  fin_lancamentos: 'Plano 20 (F-D1): financeiro do consultório — só a nutricionista; o titular recebe o que é dele pela exportação (inclusão explícita)',
  anamnesis_templates: 'Plano 27 (QP-D25): modelos de anamnese e de questionário e a configuração do envio automático — o paciente recebe as perguntas pela cópia no envio',
  metas_modelos: 'Plano 27: biblioteca de metas — o paciente recebe a cópia em metas_paciente',
  exames_catalogo: 'Plano 22 (EP-D8, EP-D29, EP-D30): bibliotecas do consultório — só a equipe; sem paciente',
  exames_modelos_solicitacao: 'Plano 22 (EP-D8, EP-D29, EP-D30): bibliotecas do consultório — só a equipe; sem paciente',
  exam_interpretacoes: 'Plano 22 (EP-D18, EP-D19): nota de interpretação — fora do app; o titular recebe pela exportação (inclusão explícita)',
  exam_versoes: 'Plano 22 (EP-D41): versões anteriores do exame — só a equipe; o titular recebe pela exportação, sem a justificativa',
  locais_atendimento: 'link da sala: fora do paciente e do público; projeções `app_locais_para_agendamento`/`app_local_da_consulta` (Plano 23, AG-D4)',
  tarefas: 'Plano 29 (TN-D18): tarefas da equipe — o paciente nunca vê, nem as próprias; recebe as dele pela exportação',
  notas: 'Plano 29 (TN-D20): notas gerais do consultório — só a equipe',
  formularios_impressao: 'Plano 29: pedidos de PDF de formulários em branco — só a equipe',
  google_agenda_conexoes: 'Plano 29 (TN-D11): conexão do Google Agenda, com o token selado — só a equipe e o worker',
  google_agenda_eventos: 'Plano 29: registro técnico do que foi enviado ao Google — escrito só pelo worker',
  recados: 'Plano 25 (RN-462): o recado do consultório e o filtro (etiquetas) — só a equipe; o paciente lê a cópia na própria conversa',
  chat_avisos_nutri: 'Plano 25 (CH-D70, RN-458): preferência e marca do último aviso por e-mail à nutricionista — pela data da marca, o paciente saberia que outro paciente escreveu nas últimas 2 h; a sessão de paciente só passa pela função app_chat_aviso_nutri_devido',
  equipe_membros: 'Plano 26 (RN-502, RN-503): a equipe do consultório (contas da recepção, permissão do Financeiro, desativação) — só a equipe; a recepção lê só a própria linha',
  prescricao_itens_salvos: 'Plano 22 (EP-D8, EP-D29, EP-D30): bibliotecas do consultório — só a equipe; sem paciente',
  prescricao_modelos: 'Plano 22 (EP-D8, EP-D29, EP-D30): bibliotecas do consultório — só a equipe; sem paciente',
  site_profissional: 'Plano 28 (SP-D3): rascunho do site do consultório — o paciente não vê; o público lê só a linha publicada',
  anthropometry_files: 'Plano 21 (AF-D14): fotos e anexos da avaliação física — só a equipe; o titular recebe pela exportação',
  anthropometry_versoes: 'Plano 21 (AF-D31): versões anteriores da avaliação, com a justificativa da equipe; o titular recebe os valores pela exportação',
  referencias_nutrientes: 'Plano 19: biblioteca do consultório; o paciente nunca vê o perfil de referência',
  refeicoes_modelo: 'Plano 19: biblioteca do consultório; o paciente nunca vê',
  refeicoes_modelo_itens: 'Plano 19: biblioteca do consultório; o paciente nunca vê',
  listas_substituicao: 'Plano 19: biblioteca do consultório; o paciente nunca vê',
  listas_substituicao_grupos: 'Plano 19: biblioteca do consultório; o paciente nunca vê',
  listas_substituicao_itens: 'Plano 19: biblioteca do consultório; o paciente nunca vê',
  assinatura_avisos: 'Planos e Cobrança E2-01: avisos do ciclo da assinatura do consultório — escritos só pelo motor (worker, gatilho assinatura_avisos_do_worker, 0172); o paciente nunca vê',
  assinatura_historico: 'Planos e Cobrança E2-01: o que o motor fez em cada consultório (fonte do resumo aos admins) — escrito só pelo worker (assinatura_historico_do_worker, 0172); o paciente nunca vê',
  exportacoes_consultorio: 'Planos e Cobrança E2-01: pedidos da exportação completa do consultório — só a nutricionista pede e o worker gera (exportacoes_consultorio_regras, 0172); o paciente nunca vê',
  cobrancas: 'Planos e Cobrança E3-01: as cobranças do consultório no Asaas — a nutricionista só cria e liga a própria e o worker aplica o pagamento (cobrancas_regras, 0174); o paciente nunca vê',
};

export async function findStaffOnlyViolations(db: Pool | PoolClient): Promise<RlsViolation[]> {
  const { rows } = await db.query<{ t: string }>(
    `select tablename as t from pg_policies
      where schemaname = 'public' and policyname = 'staff_only' and permissive = 'RESTRICTIVE'`,
  );
  const com = new Set(rows.map((r) => r.t));
  return Object.keys(STAFF_ONLY)
    .filter((t) => !com.has(t))
    .map((table) => ({ table, problem: 'sem política staff_only (app_enable_staff_only)' }));
}

export type ComandoPublico = 'select' | 'insert' | 'update' | 'delete';
const COMANDOS: readonly ComandoPublico[] = ['select', 'insert', 'update', 'delete'];

/**
 * D11: tabelas que o contexto `publico` (páginas sem login) pode tocar, só com estes comandos. Toda outra tabela
 * com tenant_id tem `publico_negado` (app_enable_tenant_rls). Liberar = `SELECT app_allow_publico(...)` + entrada aqui.
 */
export const PUBLICO_LIBERADO: Record<string, { comandos: readonly ComandoPublico[]; motivo: string }> = {
  availability_rules: { comandos: ['select'], motivo: 'horários livres (horariosLivres)' },
  availability_blocks: { comandos: ['select'], motivo: 'horários livres (horariosLivres)' },
  appointments: { comandos: ['select', 'insert'], motivo: 'início/fim nos horários livres, dono do link da consulta e a consulta marcada pela página pública' },
  patients: { comandos: ['select', 'insert'], motivo: 'situação do dono do link; paciente da página pública (procura pelo e-mail e cria)' },
  audit_log: { comandos: ['insert'], motivo: 'o gatilho de auditoria roda com o papel de quem grava (patients, appointments da página pública)' },
  notifications: { comandos: ['select', 'insert'], motivo: 'lembretes da consulta marcada pela página pública (INSERT … ON CONFLICT lê a linha nova)' },
  public_booking_requests: { comandos: ['select', 'insert', 'update'], motivo: 'pedido da página pública: cria, confere o código (FOR UPDATE) e conclui' },
  site_profissional: { comandos: ['select'], motivo: 'Plano 28: o site publicado (RESTRICTIVE site_so_publicado_ao_publico — nome fora do prefixo publico%, molde AG-D64)' },
};

/** Toda tabela com tenant_id (fora de RLS_EXCEPTIONS) nega o `publico`, ou bate exatamente com PUBLICO_LIBERADO. */
export async function findPublicoViolations(db: Pool | PoolClient): Promise<RlsViolation[]> {
  const { rows } = await db.query<{ t: string; pol: string; cmd: string; permissive: string }>(
    `select tablename as t, policyname as pol, cmd, permissive from pg_policies
      where schemaname = 'public' and policyname like 'publico%'`,
  );
  const out: RlsViolation[] = [];
  for (const table of await listTenantTables(db)) {
    if (RLS_EXCEPTIONS[table]) continue;
    const pols = rows.filter((r) => r.t === table);
    const liberado = PUBLICO_LIBERADO[table];
    if (!liberado) {
      if (pols.length !== 1 || pols[0].pol !== 'publico_negado' || pols[0].cmd !== 'ALL' || pols[0].permissive !== 'RESTRICTIVE') {
        out.push({ table, problem: pols.some((p) => p.pol !== 'publico_negado') ? 'liberada ao publico sem entrada em PUBLICO_LIBERADO' : 'sem política publico_negado (app_enable_tenant_rls/app_deny_publico)' });
      }
      continue;
    }
    const negados = COMANDOS.filter((c) => !liberado.comandos.includes(c));
    const esperadas = negados.map((c) => `publico_sem_${c}`).sort();
    // nome, comando e RESTRICTIVE: um `publico_sem_update` criado FOR SELECT (ou PERMISSIVE) não nega o UPDATE
    const certas = pols.filter((p) => p.permissive === 'RESTRICTIVE' && negados.some((c) => p.pol === `publico_sem_${c}` && p.cmd === c.toUpperCase()));
    const atuais = certas.map((p) => p.pol).sort();
    if (pols.length !== certas.length || JSON.stringify(atuais) !== JSON.stringify(esperadas)) {
      out.push({ table, problem: `políticas do publico diferentes de PUBLICO_LIBERADO (esperado ${esperadas.join(', ') || 'nenhuma'})` });
    }
  }
  return out;
}

export type ComandoEscrita = 'insert' | 'update' | 'delete';
const ESCRITAS: readonly ComandoEscrita[] = ['insert', 'update', 'delete'];

/**
 * D1 (Plano 06, P-16 a): o que a sessão de paciente pode gravar, só com estes comandos. Toda outra tabela com tenant_id
 * tem `paciente_sem_insert/update/delete` (app_enable_tenant_rls). Liberar = `SELECT app_allow_paciente_escrita(...)` +
 * entrada aqui. Sem `update`, SELECT … FOR UPDATE/SHARE de paciente não enxerga a linha.
 */
export const PACIENTE_ESCREVE: Record<string, { comandos: readonly ComandoEscrita[]; motivo: string }> = {
  patients: { comandos: ['update'], motivo: 'aceite do convite (US-011), opt-in/opt-out do WhatsApp, a pausa dos lembretes de rotina (Plano 17, gatilho patients_lembretes_do_paciente, 0119) e a trava FOR UPDATE das ações do paciente — colunas conferidas pelo gatilho paciente_colunas (0085, B-4; lembretes_pausados_em desde a 0119)' },
  appointments: { comandos: ['insert', 'update'], motivo: 'agendar, confirmar, cancelar e remarcar pelo link, pelo WhatsApp e pelo portal (US-032, US-033, US-035)' },
  notifications: { comandos: ['insert', 'update'], motivo: 'lembretes da consulta marcada pelo paciente, respostas "1"/"2" e lembretes cancelados' },
  audit_log: { comandos: ['insert'], motivo: 'o gatilho de auditoria e o auditRead rodam com o papel de quem age' },
  stored_files: { comandos: ['insert'], motivo: 'foto do diário (US-042), original do exame enviado (US-160, Plano 12) e foto do paciente na conversa (US-443, Plano 25): salvarArquivo/salvarArquivos com a sessão do paciente — só os tipos diario_foto_original, exame_original e chat_anexo_original (0080, 0102, 0133)' },
  access_events: { comandos: ['insert'], motivo: 'CS-02: o paciente registra o acesso do dia (D9)' },
  push_subscriptions: { comandos: ['insert', 'delete'], motivo: 'INT-03 / P06-02: ativar e cancelar notificações no aparelho' },
  diary_entries: { comandos: ['insert'], motivo: 'US-042: o paciente registra a refeição (não edita nem apaga, D11); sem foto convertida, comentário nem "visto" (0080)' },
  privacy_requests: { comandos: ['insert'], motivo: 'US-046: o titular pede a exclusão' },
  data_exports: { comandos: ['insert', 'update'], motivo: 'US-046: o titular pede os próprios dados (solicitarExportacao marca o pendente esquecido como falhou); só escopo titular (0080); UPDATE só pendente → falhou (gatilho paciente_colunas, 0085)' },
  content_views: { comandos: ['insert'], motivo: 'US-055 (D18): o paciente registra que abriu o conteúdo, uma vez; só de conteúdo que ele vê (0083)' },
  content_favorites: { comandos: ['insert', 'delete'], motivo: 'US-055: favoritar e desfavoritar; só conteúdo que ele vê (0083)' },
  signed_document_receipts: { comandos: ['insert'], motivo: 'D4 da spec de documentos: o paciente registra que abriu e confirma o recebimento do próprio documento emitido, uma vez por evento (paciente_recibo_proprio, 0090)' },
  document_access_codes: { comandos: ['insert', 'update'], motivo: 'RN-158 / D3 b: o paciente sem login pede e confere o código do próprio documento (src/modules/documentos/link-documento.ts, contexto de paciente sem conta, N7)' },
  exam_submissions: { comandos: ['insert', 'update'], motivo: 'US-160/US-161 (Plano 12): o paciente cria o envio "processando" e cancela o próprio "recebido" — políticas paciente_envio_insert/paciente_envio_update e o gatilho exam_submissions_regras (0102)' },
  exam_submission_files: { comandos: ['insert'], motivo: 'US-160 (Plano 12): o paciente registra os originais do próprio envio "processando" (paciente_envio_arquivo, 0102); não lê as páginas' },
  ia_autorizacoes: { comandos: ['insert'], motivo: 'Plano 14A (RN-107, US-106, US-107, US-109): o paciente autoriza ou retira a própria autorização de IA no app (canal app, com a própria conta) ou pelo link do e-mail (canal link, sem conta) — política paciente_autorizacao_propria (0108); UPDATE, DELETE e TRUNCATE revogados' },
  ia_nutri_mensagens: { comandos: ['update'], motivo: 'Plano 15 (US-172, US-174): o paciente avalia a resposta e encaminha a própria pergunta — só essas colunas, de nulo para valor (gatilho ia_nutri_mensagens_regras, 0116); INSERT só por app_ia_nutri_perguntar (0117)' },
  ia_nutri_consentimentos: { comandos: ['insert'], motivo: 'Plano 15 (RN-171, US-171): o paciente dá o próprio consentimento da IA Nutri no app (paciente_consentimento_proprio, 0116); a revogação só por app_ia_nutri_revogar; UPDATE, DELETE e TRUNCATE revogados' },
  lembretes_rotina: { comandos: ['update'], motivo: 'Plano 17 (§5.3): o paciente desliga e religa o próprio lembrete — só desligado_pelo_paciente_em, com o relógio do banco (gatilho lembretes_rotina_regras, 0119); não cria, não edita a configuração nem apaga' },
  questionario_envios: { comandos: ['update'], motivo: 'Plano 27 (RN-529): o paciente responde o próprio questionário uma vez, no app ou pelo link do e-mail (paciente sem login) — só enviado → respondido, antes de expira_em (gatilho questionario_envios_regras)' },
  metas_registros: { comandos: ['insert', 'update'], motivo: 'Plano 27 (RN-547): o paciente com login registra a própria meta de hoje ou de ontem — só cumprida muda; sem DELETE (gatilho metas_registros_regras)' },
  aniversario_autorizacoes: { comandos: ['insert'], motivo: 'Plano 23 (RN-433, US-414): o paciente autoriza ou retira a própria autorização de mensagens de aniversário no app (origem app, com a própria conta) ou só retira pelo link do e-mail (origem link, sem conta) — política paciente_aniversario_proprio; UPDATE, DELETE e TRUNCATE revogados' },
  chat_mensagens: { comandos: ['insert'], motivo: 'Plano 25 (US-443, RN-443): o paciente envia na própria conversa liberada e não pausada — política paciente_chat_envio e gatilho chat_mensagens_regras; UPDATE, DELETE e TRUNCATE revogados' },
  chat_leituras: { comandos: ['insert', 'update'], motivo: 'Plano 25 (RN-448): o paciente avança o próprio marcador de leitura — políticas paciente_leitura_propria_insert/_update' },
  opinioes: { comandos: ['insert', 'update', 'delete'], motivo: 'Plano 28 (RN-574, RN-580): o paciente cria, altera e apaga a própria opinião (gatilho opinioes_regras)' },
  nps_envios: { comandos: ['update'], motivo: 'PD-135 (RN-NPS-05): o paciente com conta responde ou dispensa a própria pesquisa de satisfação aberta, antes de expira_em — só enviada → respondida/dispensada, nota e motivo conferidos (gatilho nps_envios_regras, política paciente_nps_com_conta); INSERT só pelo worker; DELETE e TRUNCATE revogados' },
};

/** B-5 (P06-12): o texto que o Postgres guarda da negação de app_deny_paciente_escrita, sem espaços e parênteses. */
const normalizarExpressao = (e: string | null) => (e ?? '').replace(/[\s()]/g, '').toLowerCase();
const NEGA_PACIENTE = normalizarExpressao("app_current_role() IS DISTINCT FROM 'paciente'::text");

/** Toda tabela com tenant_id (fora de RLS_EXCEPTIONS) nega a escrita do paciente, ou bate exatamente com PACIENTE_ESCREVE. */
export async function findPacienteEscritaViolations(db: Pool | PoolClient): Promise<RlsViolation[]> {
  const { rows } = await db.query<{ t: string; pol: string; cmd: string; permissive: string; qual: string | null; with_check: string | null }>(
    `select tablename as t, policyname as pol, cmd, permissive, qual, with_check from pg_policies
      where schemaname = 'public' and policyname like 'paciente\\_sem\\_%'`,
  );
  const out: RlsViolation[] = [];
  for (const table of await listTenantTables(db)) {
    if (RLS_EXCEPTIONS[table]) continue;
    const pode = PACIENTE_ESCREVE[table]?.comandos ?? [];
    for (const c of ESCRITAS) {
      // nome, comando, RESTRICTIVE e a expressão (B-5): um `paciente_sem_delete USING (true)` não nega o DELETE
      const negada = rows.some(
        (r) =>
          r.t === table && r.pol === `paciente_sem_${c}` && r.cmd === c.toUpperCase() && r.permissive === 'RESTRICTIVE' &&
          normalizarExpressao(c === 'insert' ? r.with_check : r.qual) === NEGA_PACIENTE,
      );
      if (!pode.includes(c) && !negada) out.push({ table, problem: `a sessão de paciente pode ${c} sem entrada em PACIENTE_ESCREVE` });
      if (pode.includes(c) && rows.some((r) => r.t === table && r.pol === `paciente_sem_${c}`)) {
        out.push({ table, problem: `PACIENTE_ESCREVE libera ${c}, mas o banco nega (paciente_sem_${c})` });
      }
    }
  }
  return out;
}

/**
 * RN-12 / D2 (Plano 07): tabelas sem patient_id que a sessão de paciente lê pela audiência do conteúdo — política
 * RESTRICTIVE `paciente_conteudo_visivel` (FOR SELECT, migration 0083). Tabela nova de conteúdo entra aqui.
 */
export const CONTEUDO_POR_AUDIENCIA: Record<string, string> = {
  contents: 'publicado e da audiência do paciente (todos, etiqueta via app_conteudo_por_etiqueta, pacientes) ou, só com liberarReceitasDoPlano, receita do plano ou conteúdo ligado ao plano publicado dele',
  recipes: 'herda de contents',
  recipe_ingredients: 'herda de contents',
};

/**
 * R11 (como a B-5): nome, comando e RESTRICTIVE não bastam — uma `paciente_conteudo_visivel USING (true)` mostraria ao
 * paciente todo conteúdo do tenant. Trechos (normalizados) que a expressão precisa ter: `contents` decide a audiência;
 * as outras herdam de `contents` por EXISTS.
 */
const AUDIENCIA_EXIGE: Record<string, string[]> = {
  contents: [NEGA_PACIENTE, "status='publicado'::text", 'app_current_patient', 'app_conteudo_por_etiqueta', 'app.receitas_do_plano', 'fromplano_conteudos', "pl.status='publicado'::text"],
};
/** As filhas herdam de `contents` ligando a linha: sem `c.id = <tabela>.content_id`, o EXISTS vê qualquer conteúdo visível. */
const ligaAoConteudo = (t: string) => [`c.id=${t}.content_id`, `c.tenant_id=${t}.tenant_id`];
const HERDA_DE_CONTENTS = (t: string) => [NEGA_PACIENTE, 'exists', 'fromcontents', ...ligaAoConteudo(t)];

/**
 * US-055 / D14 (0083): a escrita do paciente nestas tabelas (PACIENTE_ESCREVE) só vale para conteúdo que ele vê PELA
 * AUDIÊNCIA — política RESTRICTIVE de INSERT, nunca com a liberação das receitas do plano ligada. Tabela → política.
 */
export const ESCRITA_POR_AUDIENCIA: Record<string, string> = {
  content_views: 'paciente_conteudo_visto',
  content_favorites: 'paciente_conteudo_favorito',
};
const ESCRITA_EXIGE = (t: string) => [NEGA_PACIENTE, 'app.receitas_do_plano', "isdistinctfrom'on'", 'exists', 'fromcontents', ...ligaAoConteudo(t)];

export async function findConteudoAudienciaViolations(db: Pool | PoolClient): Promise<RlsViolation[]> {
  const { rows } = await db.query<{ t: string; pol: string; cmd: string; permissive: string; qual: string | null; with_check: string | null }>(
    `select tablename as t, policyname as pol, cmd, permissive, qual, with_check from pg_policies
      where schemaname = 'public' and policyname in ('paciente_conteudo_visivel', 'paciente_conteudo_visto', 'paciente_conteudo_favorito')`,
  );
  const leitura = Object.keys(CONTEUDO_POR_AUDIENCIA).flatMap((table): RlsViolation[] => {
    const r = rows.find((x) => x.t === table && x.pol === 'paciente_conteudo_visivel' && x.permissive === 'RESTRICTIVE' && x.cmd === 'SELECT');
    if (!r) return [{ table, problem: 'sem política paciente_conteudo_visivel (RN-12)' }];
    const e = normalizarExpressao(r.qual);
    if (!(AUDIENCIA_EXIGE[table] ?? HERDA_DE_CONTENTS(table)).every((trecho) => e.includes(trecho))) {
      return [{ table, problem: 'paciente_conteudo_visivel sem a audiência (RN-12)' }];
    }
    return [];
  });
  const escrita = Object.entries(ESCRITA_POR_AUDIENCIA).flatMap(([table, pol]): RlsViolation[] => {
    const r = rows.find((x) => x.t === table && x.pol === pol && x.permissive === 'RESTRICTIVE' && x.cmd === 'INSERT');
    if (!r) return [{ table, problem: `sem política ${pol} (US-055, D14)` }];
    const e = normalizarExpressao(r.with_check);
    if (!ESCRITA_EXIGE(table).every((trecho) => e.includes(trecho))) return [{ table, problem: `${pol} sem a audiência (US-055, D14)` }];
    return [];
  });
  return [...leitura, ...escrita];
}

/**
 * Plano 26 (RN-505, RE-D15): o que a sessão `recepcao` pode tocar, só com estes comandos (matriz da spec §4.3). Toda outra
 * tabela com tenant_id tem `recepcao_negada` (app_enable_tenant_rls e o laço da rls_recepcao). Liberar =
 * `SELECT app_allow_recepcao(...)` + entrada aqui; a condição extra (paciente visível, financeiro, notificação da agenda,
 * própria linha) é uma política `recepcao_cond_<assunto>` em RECEPCAO_CONDICOES.
 */
export const RECEPCAO_LIBERADO: Record<string, { comandos: readonly ComandoPublico[]; motivo: string }> = {
  equipe_membros: { comandos: ['select'], motivo: 'RN-502, RN-503: a própria linha (permissão do Financeiro e situação da conta), pela condição recepcao_cond_propria_linha' },
  // T5a (bloco 3 da rls_recepcao; spec §4.3). A do Plano 23 (locais_atendimento) entrou na T5b.
  // public_booking_requests fica de fora: pedido de pessoa nova é da nutricionista (RE-D59)
  patients: { comandos: ['select', 'insert', 'update'], motivo: 'RE-D25, RN-508: cadastro; só paciente visível (recepcao_cond_paciente_visivel); colunas pelo gatilho patients_da_recepcao (T5b)' },
  patient_cadastro: { comandos: ['select', 'insert', 'update'], motivo: 'RN-508, RE-D38: cadastro complementar sem observação nem identidade de gênero (gatilho, T5b); só de paciente visível' },
  appointments: { comandos: ['select', 'insert', 'update'], motivo: 'RN-509: agenda; só de paciente visível; colunas e transições pelo gatilho appointments_da_recepcao (T5b)' },
  notifications: { comandos: ['select', 'insert', 'update'], motivo: 'RN-507: lembretes e avisos da consulta — só TIPOS_DA_AGENDA, só de paciente visível' },
  availability_rules: { comandos: ['select'], motivo: 'RN-509: horários livres e grade da agenda' },
  availability_blocks: { comandos: ['select'], motivo: 'RN-509: grade da agenda; o motivo do bloqueio não sai do módulo' },
  audit_log: { comandos: ['insert'], motivo: 'RN-516: o gatilho de auditoria e o auditRead gravam com o papel de quem age; a recepção não lê a trilha' },
  fin_configuracoes: { comandos: ['select'], motivo: 'RN-506: valor da consulta nos formulários, com a permissão do Financeiro (recepcao_cond_financeiro)' },
  fin_categorias: { comandos: ['select'], motivo: 'RN-506: categorias nos formulários, com a permissão do Financeiro (recepcao_cond_financeiro)' },
  fin_lancamentos: { comandos: ['select', 'insert', 'update'], motivo: 'RN-506: Financeiro com a permissão; paciente visível ou sem paciente; fin_lancamentos_regras "como nutri, com falha fechada"' },
  // T5b (Plano 23, spec §4.3)
  locais_atendimento: { comandos: ['select'], motivo: 'filtro e seletor de local da agenda; a sala (link_sala) não sai do módulo' },
};

/** O texto que o Postgres guarda da negação de app_deny_recepcao/app_allow_recepcao, normalizado como o NEGA_PACIENTE. */
const NEGA_RECEPCAO = normalizarExpressao("app_current_role() IS DISTINCT FROM 'recepcao'::text");

/**
 * Plano 26 (RN-505): as condições extras da recepção — política RESTRICTIVE `recepcao_cond_<assunto>`, com o comando declarado
 * e a expressão INTEIRA esperada no USING e no WITH CHECK (`null` = sem a cláusula), escrita como o Postgres a guarda
 * (`pg_policies.qual`/`with_check`, com os `::text`) e comparada por igualdade depois de normalizar (sem espaços nem
 * parênteses), como a `recepcao_negada`: conferir por trecho deixaria passar `… OR NOT (…)` ou `… OR true` (revisão da T4).
 * Toda expressão declarada começa pela negação `NEGA_RECEPCAO` seguida de OR (a condição só restringe a recepção).
 * Tabela → política → regra.
 */
export type CondicaoDaRecepcao = {
  comando: 'ALL' | 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
  using: string | null;
  withCheck: string | null;
  motivo: string;
};
/**
 * RN-508 / RE-D40 (T5a): a condição do paciente visível numa tabela filha — EXISTS no paciente do mesmo consultório, nem
 * bloqueado nem anonimizado, com os filtros escritos (não só a RLS de `patients` dentro da subconsulta). `semPaciente`: a linha
 * sem paciente também passa (lançamento do Financeiro sem paciente).
 */
const pacienteVisivelPor = (t: string, semPaciente = false): CondicaoDaRecepcao => {
  const e =
    `app_current_role() IS DISTINCT FROM 'recepcao'::text OR ${semPaciente ? 'patient_id IS NULL OR ' : ''}EXISTS (SELECT 1 FROM patients p ` +
    `WHERE p.tenant_id = ${t}.tenant_id AND p.id = ${t}.patient_id AND p.status <> 'bloqueado'::text AND p.anonimizado_em IS NULL)`;
  return { comando: 'ALL', using: e, withCheck: e, motivo: 'RN-508, RE-D40: só linha de paciente visível (nem bloqueado nem anonimizado); escondido = falha fechada' };
};
/** RN-506 (T5a): a permissão do Financeiro, dentro de `(SELECT …)` — um InitPlan por consulta, não uma chamada por linha. */
const FINANCEIRO: CondicaoDaRecepcao = {
  comando: 'ALL',
  using: "app_current_role() IS DISTINCT FROM 'recepcao'::text OR (SELECT app_recepcao_tem_financeiro() AS app_recepcao_tem_financeiro)",
  withCheck: "app_current_role() IS DISTINCT FROM 'recepcao'::text OR (SELECT app_recepcao_tem_financeiro() AS app_recepcao_tem_financeiro)",
  motivo: 'RN-502, RN-506: só a recepção ativa com a permissão do Financeiro (app_recepcao_tem_financeiro)',
};
/** RN-507 (T5a): a lista é TIPOS_DA_AGENDA (src/modules/notificacoes/tipos.ts; tipos.test.ts compara as três). */
const TIPOS_DA_AGENDA_NA_POLITICA =
  "app_current_role() IS DISTINCT FROM 'recepcao'::text OR tipo = ANY (ARRAY['lembrete_24h'::text, 'lembrete_2h'::text, " +
  "'consulta_marcada'::text, 'consulta_cancelada'::text, 'resposta_confirmacao'::text, 'resposta_remarcar'::text, " +
  "'pedido_nao_confirmado'::text])";

export const RECEPCAO_CONDICOES: Record<string, Record<string, CondicaoDaRecepcao>> = {
  equipe_membros: {
    recepcao_cond_propria_linha: {
      comando: 'SELECT',
      using: "app_current_role() IS DISTINCT FROM 'recepcao'::text OR user_id = app_current_user()",
      withCheck: null,
      motivo: 'RN-503: a recepção lê só a própria linha',
    },
  },
  // T5a (bloco 3)
  patients: {
    recepcao_cond_paciente_visivel: {
      comando: 'ALL',
      using: "app_current_role() IS DISTINCT FROM 'recepcao'::text OR (status <> 'bloqueado'::text AND anonimizado_em IS NULL)",
      withCheck: "app_current_role() IS DISTINCT FROM 'recepcao'::text OR (status <> 'bloqueado'::text AND anonimizado_em IS NULL)",
      motivo: 'RN-508, RE-D35: a recepção não vê nem leva a bloqueado o paciente bloqueado ou anonimizado',
    },
  },
  patient_cadastro: { recepcao_cond_paciente_visivel: pacienteVisivelPor('patient_cadastro') },
  appointments: { recepcao_cond_paciente_visivel: pacienteVisivelPor('appointments') },
  notifications: {
    recepcao_cond_paciente_visivel: pacienteVisivelPor('notifications'),
    recepcao_cond_notificacoes_da_agenda: {
      comando: 'ALL',
      using: TIPOS_DA_AGENDA_NA_POLITICA,
      withCheck: TIPOS_DA_AGENDA_NA_POLITICA,
      motivo: 'RN-507: só os tipos da agenda (sem convite_paciente, RE-D37; nada clínico)',
    },
  },
  fin_configuracoes: { recepcao_cond_financeiro: FINANCEIRO },
  fin_categorias: { recepcao_cond_financeiro: FINANCEIRO },
  fin_lancamentos: { recepcao_cond_financeiro: FINANCEIRO, recepcao_cond_paciente_visivel: pacienteVisivelPor('fin_lancamentos', true) },
};

const NOME_DA_RECEPCAO = /^recepcao_(negada|sem_(select|insert|update|delete)|cond_[a-z0-9_]+)$/;

/**
 * Toda tabela com tenant_id (fora de RLS_EXCEPTIONS) nega a recepção (`recepcao_negada`), ou tem exatamente as `recepcao_sem_*`
 * dos comandos que RECEPCAO_LIBERADO não libera — nome, comando, RESTRICTIVE e a expressão (como a B-5). Toda política
 * `recepcao_*` do schema public segue um dos três padrões; toda `recepcao_cond_*` é RESTRICTIVE e bate com RECEPCAO_CONDICOES.
 */
export async function findRecepcaoViolations(db: Pool | PoolClient): Promise<RlsViolation[]> {
  const { rows } = await db.query<{ t: string; pol: string; cmd: string; permissive: string; qual: string | null; with_check: string | null }>(
    `select tablename as t, policyname as pol, cmd, permissive, qual, with_check from pg_policies
      where schemaname = 'public' and policyname like 'recepcao%'`,
  );
  const out: RlsViolation[] = [];
  const nega = (r: { qual: string | null; with_check: string | null }, comExpressao: 'qual' | 'with_check' | 'ambas') =>
    comExpressao === 'ambas'
      ? normalizarExpressao(r.qual) === NEGA_RECEPCAO && normalizarExpressao(r.with_check) === NEGA_RECEPCAO
      : normalizarExpressao(r[comExpressao]) === NEGA_RECEPCAO;

  for (const r of rows) {
    if (!NOME_DA_RECEPCAO.test(r.pol)) {
      out.push({ table: r.t, problem: `política ${r.pol} fora dos padrões (recepcao_negada, recepcao_sem_<cmd>, recepcao_cond_<assunto>)` });
    }
  }

  const condicoes = rows.filter((r) => r.pol.startsWith('recepcao_cond_'));
  for (const r of condicoes) {
    if (r.permissive !== 'RESTRICTIVE') out.push({ table: r.t, problem: `condição ${r.pol} PERMISSIVE (toda condição da recepção é RESTRICTIVE)` });
    const regra = RECEPCAO_CONDICOES[r.t]?.[r.pol];
    if (!regra) {
      out.push({ table: r.t, problem: `condição ${r.pol} sem entrada em RECEPCAO_CONDICOES` });
      continue;
    }
    const declaradas = [regra.using, regra.withCheck].filter((e): e is string => e !== null);
    if (declaradas.length === 0 || !declaradas.every((e) => normalizarExpressao(e).startsWith(`${NEGA_RECEPCAO}or`))) {
      out.push({ table: r.t, problem: `condição ${r.pol} declarada em RECEPCAO_CONDICOES sem começar pela negação da recepção` });
      continue;
    }
    const certa =
      r.cmd === regra.comando &&
      normalizarExpressao(r.qual) === normalizarExpressao(regra.using) &&
      normalizarExpressao(r.with_check) === normalizarExpressao(regra.withCheck);
    if (r.permissive === 'RESTRICTIVE' && !certa) out.push({ table: r.t, problem: `condição ${r.pol} sem o comando ou a expressão de RECEPCAO_CONDICOES` });
  }
  for (const [table, pols] of Object.entries(RECEPCAO_CONDICOES)) {
    for (const pol of Object.keys(pols)) {
      if (!condicoes.some((r) => r.t === table && r.pol === pol)) out.push({ table, problem: `sem a condição ${pol} (RECEPCAO_CONDICOES)` });
    }
  }

  for (const table of await listTenantTables(db)) {
    if (RLS_EXCEPTIONS[table]) continue;
    const pols = rows.filter((r) => r.t === table && !r.pol.startsWith('recepcao_cond_'));
    const liberado = RECEPCAO_LIBERADO[table];
    if (!liberado) {
      const negada = pols.length === 1 && pols[0].pol === 'recepcao_negada' && pols[0].cmd === 'ALL' && pols[0].permissive === 'RESTRICTIVE' && nega(pols[0], 'ambas');
      if (!negada) {
        out.push({
          table,
          problem: pols.some((p) => p.pol !== 'recepcao_negada')
            ? 'liberada à recepção sem entrada em RECEPCAO_LIBERADO'
            : 'sem política recepcao_negada (app_enable_tenant_rls/app_deny_recepcao)',
        });
      }
      continue;
    }
    const negados = COMANDOS.filter((c) => !liberado.comandos.includes(c));
    const esperadas = negados.map((c) => `recepcao_sem_${c}`).sort();
    const certas = pols.filter(
      (p) =>
        p.permissive === 'RESTRICTIVE' &&
        negados.some((c) => p.pol === `recepcao_sem_${c}` && p.cmd === c.toUpperCase() && nega(p, c === 'insert' ? 'with_check' : 'qual')),
    );
    if (pols.length !== certas.length || JSON.stringify(certas.map((p) => p.pol).sort()) !== JSON.stringify(esperadas)) {
      out.push({ table, problem: `políticas da recepção diferentes de RECEPCAO_LIBERADO (esperado ${esperadas.join(', ') || 'nenhuma'})` });
    }
  }
  return out;
}

/**
 * Plano 26 (RN-511, spec §4.4): a decisão para a sessão `recepcao` de cada função do schema public que olha o papel — `prosrc`
 * cita `'nutri'`, `app_current_role` ou `current_setting('app.role'` — e de cada gatilho de tabela de RECEPCAO_LIBERADO que lê
 * `patients` (pela RLS de quem age, o paciente escondido da recepção volta vazio, e uma guarda `IF v_status = …`/`EXISTS`
 * passaria calada, RE-D40). Decisões: **recusa** (o ramo dela cai no erro, no vazio ou na RLS), **como nutri** (o ramo da
 * nutricionista vale para ela), **não se aplica** (tabela negada à recepção, ou helper de DDL), **sem mudança** (vale igual
 * para todo papel) e **só recepcao** (peça nova deste plano, que só age na sessão dela). Função nova sem decisão quebra o CI
 * (findPapelEmFuncoesViolations); nome que não existe mais também.
 */
export type DecisaoDaRecepcao = 'recusa' | 'como nutri' | 'não se aplica' | 'sem mudança' | 'só recepcao';
const DDL = 'helper de DDL (cria ou troca políticas na migration); não decide nada em tempo de execução';
const SO_WORKER = 'só o contexto `worker` (anonimização); a recepção recebe a exceção';
export const FUNCOES_COM_PAPEL: Record<string, { decisao: DecisaoDaRecepcao; motivo: string }> = {
  // helpers de DDL e de contexto
  app_allow_publico: { decisao: 'não se aplica', motivo: DDL },
  app_allow_recepcao: { decisao: 'não se aplica', motivo: DDL },
  app_deny_publico: { decisao: 'não se aplica', motivo: DDL },
  app_deny_paciente_escrita: { decisao: 'não se aplica', motivo: DDL },
  app_deny_recepcao: { decisao: 'não se aplica', motivo: DDL },
  app_enable_patient_rls: { decisao: 'não se aplica', motivo: DDL },
  app_enable_staff_only: { decisao: 'não se aplica', motivo: DDL },
  app_current_role: { decisao: 'não se aplica', motivo: 'lê o contexto da sessão; quem decide é quem a chama' },
  // auditoria (spec §4.4)
  app_audit_row_change: { decisao: 'sem mudança', motivo: 'grava o ator de app.user_id para qualquer papel (RN-516)' },
  // anonimização e funções do worker
  app_anonimizar_aceites: { decisao: 'recusa', motivo: SO_WORKER },
  app_anonimizar_avaliacoes: { decisao: 'recusa', motivo: SO_WORKER },
  app_anonimizar_autorizacoes_aniversario: { decisao: 'recusa', motivo: SO_WORKER },
  app_anonimizar_autorizacoes_ia: { decisao: 'recusa', motivo: SO_WORKER },
  app_anonimizar_consentimentos_ia_nutri: { decisao: 'recusa', motivo: SO_WORKER },
  app_anonimizar_documentos: { decisao: 'recusa', motivo: SO_WORKER },
  app_anonimizar_exames_textos: { decisao: 'recusa', motivo: SO_WORKER },
  app_anonimizar_financeiro: { decisao: 'recusa', motivo: SO_WORKER },
  app_ia_autorizacao_soltar_termo: { decisao: 'recusa', motivo: SO_WORKER },
  app_conta_sem_outro_vinculo: { decisao: 'recusa', motivo: SO_WORKER },
  // portal, página pública e conta
  app_conteudo_por_etiqueta: { decisao: 'recusa', motivo: 'só a sessão de paciente (false para a recepção); contents é negada a ela' },
  app_soltar_endpoint_push: { decisao: 'recusa', motivo: 'só a sessão de paciente' },
  app_ia_nutri_perguntar: { decisao: 'recusa', motivo: 'só a sessão de paciente' },
  app_ia_nutri_enviar_a_nutri: { decisao: 'recusa', motivo: 'só a sessão de paciente' },
  app_ia_nutri_revogar: { decisao: 'recusa', motivo: 'só o paciente ou a nutricionista (DP-17); outro papel recebe a exceção' },
  app_ia_nutri_pausa_da_admin: { decisao: 'recusa', motivo: 'ia_nutri_pausa só muda fora de contexto (admin)' },
  app_locais_para_agendamento: { decisao: 'recusa', motivo: 'Plano 23: só publico e paciente (vazio para a recepção, que lê locais_atendimento pela liberação)' },
  app_local_da_consulta: { decisao: 'recusa', motivo: 'Plano 23: só a sessão de paciente (vazio para a recepção)' },
  app_pedidos_aguardando: { decisao: 'não se aplica', motivo: 'Plano 23: public_booking_requests é negada à recepção (RE-D59)' },
  app_pedido_aguardar: { decisao: 'não se aplica', motivo: 'Plano 23: public_booking_requests é negada à recepção (RE-D59)' },
  app_pedido_publico_desistir: { decisao: 'não se aplica', motivo: 'Plano 23: public_booking_requests é negada à recepção (RE-D59)' },
  // gatilhos de tabelas negadas à recepção (recepcao_negada recusa antes de importar o ramo dela)
  app_aniversario_autorizacoes_regras: { decisao: 'não se aplica', motivo: 'Plano 23: aniversario_autorizacoes negada' },
  app_documento_imutavel: { decisao: 'não se aplica', motivo: 'documentos assinados negados' },
  app_exam_interpretacoes_regras: { decisao: 'não se aplica', motivo: 'Plano 22: exam_interpretacoes negada (`IF r <> nutri THEN RETURN NEW` cai na RLS)' },
  app_exam_versoes_regras: { decisao: 'não se aplica', motivo: 'Plano 22: exam_versoes negada (`IF r <> nutri THEN RETURN NEW` cai na RLS)' },
  app_exam_submissions_nasce: { decisao: 'não se aplica', motivo: 'Plano 12: exam_submissions negada' },
  app_exam_submissions_regras: { decisao: 'não se aplica', motivo: 'Plano 12: exam_submissions negada' },
  app_exam_submissions_sem_apagar: { decisao: 'não se aplica', motivo: 'Plano 12: exam_submissions negada' },
  app_ia_autorizacoes_regras: { decisao: 'não se aplica', motivo: 'Plano 14A: ia_autorizacoes negada' },
  app_ia_nutri_consentimentos_regras: { decisao: 'não se aplica', motivo: 'Plano 15: ia_nutri_consentimentos negada' },
  app_ia_nutri_mensagens_regras: { decisao: 'não se aplica', motivo: 'Plano 15: ia_nutri_mensagens negada' },
  app_ia_nutri_mensagens_sem_apagar: { decisao: 'não se aplica', motivo: 'Plano 15: ia_nutri_mensagens negada' },
  app_ia_tarefas_imutavel: { decisao: 'não se aplica', motivo: 'Plano 11: ia_tarefas negada' },
  app_ia_tarefas_sem_apagar: { decisao: 'não se aplica', motivo: 'Plano 11: ia_tarefas negada' },
  app_lembretes_rotina_regras: { decisao: 'não se aplica', motivo: 'Plano 17: lembretes_rotina negada' },
  app_lembretes_rotina_sem_apagar: { decisao: 'não se aplica', motivo: 'Plano 17: lembretes_rotina negada' },
  app_lembretes_rotina_envios_do_worker: { decisao: 'não se aplica', motivo: 'Plano 17: lembretes_rotina_envios negada' },
  app_lembretes_rotina_envios_sem_apagar: { decisao: 'não se aplica', motivo: 'Plano 17: lembretes_rotina_envios negada' },
  app_modelo_ia_origem: { decisao: 'não se aplica', motivo: 'Plano 14B: meal_plans e anamnesis_templates negadas' },
  app_paciente_colunas_exports: { decisao: 'não se aplica', motivo: 'data_exports negada; só a sessão de paciente' },
  // Plano 25 (chat e recados; spec do 25: C-442, CH-D33, CH-D71 e §13; spec do 26: §2 e RN-505): as sete tabelas do 25 são
  // negadas à recepção (conversa é prontuário; recado e configuração por simplicidade no v1). Os quatro gatilhos devolvem NEW
  // para a `recepcao` (lista iii, refeitos no bloco 6 da rls_recepcao) e a recusa vem da recepcao_negada
  app_chat_conversas_regras: { decisao: 'não se aplica', motivo: 'Plano 25: chat_conversas negada (a recepcao devolve NEW e a recepcao_negada recusa; CH-D71)' },
  app_chat_mensagens_regras: { decisao: 'não se aplica', motivo: 'Plano 25: chat_mensagens negada (a recepcao devolve NEW e a recepcao_negada recusa; CH-D71)' },
  app_chat_leituras_regras: { decisao: 'não se aplica', motivo: 'Plano 25: chat_leituras negada (a recepcao devolve NEW e a recepcao_negada recusa; CH-D71)' },
  app_tarefas_regras: { decisao: 'não se aplica', motivo: 'Plano 29: tarefas negada à recepção (staff_only; a recepcao devolve NEW e a recepcao_negada recusa)' },
  app_notas_regras: { decisao: 'não se aplica', motivo: 'Plano 29: notas negada à recepção (staff_only; a recepcao devolve NEW e a recepcao_negada recusa)' },
  app_formularios_impressao_regras: { decisao: 'não se aplica', motivo: 'Plano 29: formularios_impressao negada à recepção (staff_only; a recepcao devolve NEW e a recepcao_negada recusa)' },
  app_google_agenda_conexoes_regras: { decisao: 'não se aplica', motivo: 'Plano 29: google_agenda_conexoes negada à recepção (staff_only; a recepcao devolve NEW e a recepcao_negada recusa)' },
  app_google_agenda_eventos_do_worker: { decisao: 'não se aplica', motivo: 'Plano 29: google_agenda_eventos negada à recepção (staff_only; a recepcao devolve NEW e a recepcao_negada recusa)' },
  app_questionario_envios_regras: { decisao: 'não se aplica', motivo: 'Plano 27: questionario_envios negada (a recepcao devolve NEW e a recepcao_negada recusa; QP-D35)' },
  app_recordatorios_regras: { decisao: 'não se aplica', motivo: 'Plano 27: recordatorios negada (a recepcao devolve NEW e a recepcao_negada recusa; QP-D35)' },
  app_recordatorio_itens_colunas_fixas: { decisao: 'não se aplica', motivo: 'Plano 27: recordatorio_itens negada (a recepcao devolve NEW e a recepcao_negada recusa; QP-D35)' },
  app_recordatorio_itens_sem_worker: { decisao: 'não se aplica', motivo: 'Plano 27: recordatorio_itens negada (a recepcao devolve NEW e a recepcao_negada recusa; QP-D35)' },
  app_recordatorio_itens_titular_ativo: { decisao: 'não se aplica', motivo: 'Plano 27: recordatorio_itens negada (a recepcao devolve NEW e a recepcao_negada recusa; QP-D35)' },
  app_metas_paciente_regras: { decisao: 'não se aplica', motivo: 'Plano 27: metas_paciente negada (a recepcao devolve NEW e a recepcao_negada recusa; QP-D35)' },
  app_metas_registros_regras: { decisao: 'não se aplica', motivo: 'Plano 27: metas_registros negada (a recepcao devolve NEW e a recepcao_negada recusa; QP-D35)' },
  // Plano 21 (avaliação física): anthropometry, anthropometry_files e anthropometry_versoes são negadas à recepção (prontuário;
  // a sessão `recepcao` cai na recepcao_negada, e os gatilhos devolvem a linha sem ler nada para papel que não é a nutricionista)
  app_anthropometry_colunas_fixas: { decisao: 'não se aplica', motivo: 'Plano 21: anthropometry negada à recepção (o ramo da nutricionista não se estende; a recepcao_negada recusa)' },
  app_anthropometry_files_regras: { decisao: 'não se aplica', motivo: 'Plano 21: anthropometry_files negada à recepção (a recepcao_negada recusa)' },
  app_anthropometry_origem_ia: { decisao: 'não se aplica', motivo: 'Plano 21B: anthropometry negada à recepção; a origem de IA só nasce na sessão nutri (outro papel cai no 42501 ou na recepcao_negada)' },
  app_ia_tarefas_laudo: { decisao: 'não se aplica', motivo: 'Plano 21B: ia_tarefas negada à recepção (a recepcao_negada recusa antes do ramo da nutri)' },
  app_anthropometry_files_sem_apagar: { decisao: 'não se aplica', motivo: 'Plano 21: anthropometry_files negada à recepção (a recepcao_negada recusa)' },
  app_anthropometry_versoes_regras: { decisao: 'não se aplica', motivo: 'Plano 21: anthropometry_versoes negada à recepção (a recepcao_negada recusa)' },
  app_recados_regras: { decisao: 'não se aplica', motivo: 'Plano 25: recados negada (a recepcao devolve NEW e a recepcao_negada recusa; CH-D71)' },
  app_chat_soltar_anexo: { decisao: 'recusa', motivo: 'Plano 25 (§13 da spec do 25): só o contexto `worker` (guarda própria, 42501)' },
  app_chat_apagar_do_titular: { decisao: 'recusa', motivo: 'Plano 25 (§13 da spec do 25): só o contexto `worker` (guarda própria, 42501)' },
  app_chat_aviso_nutri_devido: { decisao: 'recusa', motivo: 'Plano 25 (§13 da spec do 25, CH-D70): só a sessão de paciente com conta (guarda própria, 42501)' },
  // tabelas liberadas à recepção
  app_paciente_colunas_patients: { decisao: 'não se aplica', motivo: 'só a sessão de paciente; a recepção tem gatilho próprio (patients_da_recepcao, RN-508)' },
  app_patients_ia_quem: { decisao: 'recusa', motivo: 'qualquer sessão com papel é recusada ao mudar a ciência/recusa de IA (RN-128)' },
  app_patients_lembretes_do_paciente: { decisao: 'recusa', motivo: 'Plano 17: a pausa dos lembretes só pelo paciente (a recepção cai no RAISE; patients_da_recepcao já a fixa)' },
  app_patient_cadastro_titular_ativo: { decisao: 'sem mudança', motivo: 'o EXISTS dá falso para o titular escondido e o gatilho deixa passar; quem recusa é a política recepcao_cond_paciente_visivel de patient_cadastro, depois, no WITH CHECK (spec §4.4)' },
  app_patient_cadastro_sem_apagar: { decisao: 'recusa', motivo: 'DELETE só do worker com o titular anonimizado; a recepção nem tem DELETE (recepcao_sem_delete)' },
  app_fin_lancamentos_regras: { decisao: 'como nutri', motivo: 'RN-506: as regras da nutricionista, com falha fechada (paciente não achado → 42501)' },
  app_appointments_regras_pedido: { decisao: 'como nutri', motivo: 'RE-D59: refeita na rls_recepcao com a recepção no aceite e na recusa do pedido' },
  app_appointments_link_da_sala: { decisao: 'sem mudança', motivo: 'Plano 23 (AG-D47): a cópia da sala vale para qualquer papel; recusa de local só para paciente e publico' },
  app_recepcao_tem_financeiro: { decisao: 'só recepcao', motivo: 'RN-506: a permissão do Financeiro da própria conta' },
  app_equipe_membros_regras: { decisao: 'recusa', motivo: 'RN-503: a recepção só lê a própria linha; qualquer escrita dela → 42501' },
  // tenants (sem RLS; RN-512): tenants_so_nutri recusa todo UPDATE da recepção — os gatilhos abaixo deixariam passar o papel novo
  app_tenants_agenda_da_equipe: { decisao: 'recusa', motivo: 'Plano 23 (RN-420): só nutri muda a chave dos pedidos; e tenants_so_nutri' },
  app_tenants_ia_nutri_da_equipe: { decisao: 'recusa', motivo: 'o ramo da equipe deixa a recepção passar; tenants_so_nutri, que dispara depois (ordem alfabética), recusa o UPDATE' },
  app_tenants_interruptores_da_admin: { decisao: 'recusa', motivo: 'só fora de contexto (admin)' },
  app_tenants_assinatura_da_admin: { decisao: 'recusa', motivo: 'Planos e Cobrança E1-01/E2-01/E3-01: plano e assinatura (as colunas do ciclo e as do Asaas, 0174) só pela admin (contexto vazio); worker só com o marcador do motor (app.assinatura_motor); inclui as colunas do Asaas; a recepção recebe 42501' },
  app_patients_limite_do_plano: { decisao: 'sem mudança', motivo: 'Planos e Cobrança E1-01/E2-01: o limite do Essencial vale igual para a recepção; ela vê todo paciente ativo, então a contagem é a mesma da nutricionista; a trava por consultório é tomada sempre que o paciente fica ativo, antes de ler o plano (0172)' },
  // Planos e Cobrança E2-01 (0172): as tabelas do motor e a contagem para a admin
  app_assinatura_avisos_do_worker: { decisao: 'recusa', motivo: 'Planos e Cobrança E2-01: assinatura_avisos negada à recepção (recepcao_negada); o gatilho devolve NEW para ela e só o worker insere' },
  app_assinatura_historico_do_worker: { decisao: 'recusa', motivo: 'Planos e Cobrança E2-01: assinatura_historico negada à recepção (recepcao_negada); o gatilho devolve NEW para ela e só o worker insere' },
  app_assinatura_resumos_do_worker: { decisao: 'recusa', motivo: 'Planos e Cobrança E2-01: assinatura_resumos (sem tenant_id) só pelo worker; toda outra sessão, inclusive a recepção, 42501' },
  app_exportacoes_consultorio_regras: { decisao: 'recusa', motivo: 'Planos e Cobrança E2-01: exportacoes_consultorio negada à recepção (recepcao_negada); o gatilho devolve NEW para ela e só a nutri pede e o worker gera' },
  app_cobranca_config_da_admin: { decisao: 'recusa', motivo: 'Planos e Cobrança E2-01: cobranca_config só muda fora de contexto (admin); toda sessão com papel, 42501' },
  app_cobrancas_regras: { decisao: 'recusa', motivo: 'Planos e Cobrança E3-01: nutri só cria e liga a própria cobrança; o worker aplica o pagamento; cobrancas negada à recepção (recepcao_negada), o gatilho devolve NEW para ela e a RLS recusa' },
  app_asaas_eventos_sem_papel: { decisao: 'recusa', motivo: 'Planos e Cobrança E3-01: asaas_eventos (sem tenant_id) só pelo contexto vazio; toda sessão com papel, inclusive a recepção, 42501' },
  app_biblioteca_usos_da_nutri: { decisao: 'recusa', motivo: 'Biblioteca NutriDeby (BB-06): biblioteca_usos (sem tenant_id) só conta na sessão nutri; toda outra, inclusive a recepção, 42501' },
  app_pacientes_ativos_do_tenant: { decisao: 'recusa', motivo: 'Planos e Cobrança E2-01: SECURITY DEFINER (molde 0083), só o contexto vazio e o worker; a recepção recebe 42501' },
  app_tenants_por_sessao: { decisao: 'recusa', motivo: 'INSERT/DELETE recusados a toda sessão; o UPDATE da recepção, por tenants_so_nutri' },
  // T5b (bloco 4 e 5 da rls_recepcao)
  app_patients_da_recepcao: { decisao: 'só recepcao', motivo: 'RN-508, RE-D41: lista branca das colunas de patients' },
  app_patient_cadastro_da_recepcao: { decisao: 'só recepcao', motivo: 'RN-508, RE-D38, RE-D41: lista branca das colunas do cadastro (sem observação nem identidade de gênero)' },
  app_appointments_da_recepcao: { decisao: 'só recepcao', motivo: 'RN-509, RE-D41, RE-D59, RE-D62: lista branca de colunas e de passagens de situação' },
  app_appointments_marcador_criador: { decisao: 'só recepcao', motivo: 'RE-D37, R-500: grava o marcador criado_por_recepcao só na sessão recepcao (INSERT); a recepção não o muda e nenhum papel o liga depois' },
  app_tenants_so_nutri: { decisao: 'só recepcao', motivo: 'RN-512: a recepção não muda o consultório' },
  app_retorno_das_consultas: { decisao: 'como nutri', motivo: 'RN-510: SECURITY DEFINER (molde 0083), nutri e recepcao; só o selo de retorno de consulta visível' },
  app_previsoes_de_retorno: { decisao: 'como nutri', motivo: 'RN-510: SECURITY DEFINER (molde 0083), nutri e recepcao; só a previsão de paciente visível' },
  app_consulta_tem_atendimento: { decisao: 'como nutri', motivo: 'RE-D62: SECURITY DEFINER (molde 0083), nutri e recepcao; só o booleano' },
  app_cpf_em_uso: { decisao: 'como nutri', motivo: 'RE-D71: SECURITY DEFINER (molde 0083), nutri e recepcao; só sim/não (o CPF do bloqueado sem 23505)' },
  // Plano 28 (site e opiniões, spec §9.6): `app_opinioes_eventos` e `app_site_profissional_sem_apagar_com_foto` não olham o papel
  app_opinioes_regras: { decisao: 'recusa', motivo: 'Plano 28 (spec §9.6): `opinioes` é negada à recepção (`recepcao_negada`); o gatilho e a função a recusam com 42501' },
  app_opinioes_sem_apagar: { decisao: 'recusa', motivo: 'Plano 28 (spec §9.6): `opinioes` é negada à recepção (`recepcao_negada`); o gatilho e a função a recusam com 42501' },
  app_opiniao_apagar_a_pedido: { decisao: 'recusa', motivo: 'Plano 28 (spec §9.6): `opinioes` é negada à recepção (`recepcao_negada`); o gatilho e a função a recusam com 42501' },
  app_opinioes_config: { decisao: 'recusa', motivo: 'Plano 28 (spec §9.6): devolve vazio ou falso fora de `paciente`/`publico`' },
  app_opinioes_publicadas: { decisao: 'recusa', motivo: 'Plano 28 (spec §9.6): devolve vazio ou falso fora de `paciente`/`publico`' },
  app_opinioes_resumo: { decisao: 'recusa', motivo: 'Plano 28 (spec §9.6): devolve vazio ou falso fora de `paciente`/`publico`' },
  // Spec 25 v0.5 (CH-D85, 0165): a auditoria da foto no balão por janela; a conversa é negada à recepção (CH-D71)
  app_audit_ler_na_janela: { decisao: 'recusa', motivo: 'Plano 25 v0.5 (CH-D85): só a sessão nutri e a de paciente com conta, do próprio paciente; a recepção recebe 42501' },
  // PD-135 (NPS, RN-NPS-11): nps_envios é negada à recepção; o gatilho devolve NEW para ela e a recepcao_negada recusa
  app_nps_envios_regras: { decisao: 'não se aplica', motivo: 'PD-135 (RN-NPS-11): nps_envios negada à recepção (o gatilho devolve NEW e a recepcao_negada recusa)' },
};

/** Regex do Postgres (ARE) do que conta como "olhar o papel" (RN-511). */
const CITA_PAPEL = String.raw`'nutri'|app_current_role|current_setting\('app\.role'`;

/**
 * RN-511: função do schema public que olha o papel, ou gatilho de tabela de RECEPCAO_LIBERADO que lê `patients` ou uma tabela
 * negada à recepção (com tenant_id, fora de RECEPCAO_LIBERADO e de RLS_EXCEPTIONS — a classe da RE-D62, como `consultations`:
 * pela RLS dela a leitura volta vazia e a guarda passaria calada), sem decisão em `lista` → violação; nome em `lista` que não
 * existe em pg_proc → violação. O corpo é `prosrc` e, nas funções `BEGIN ATOMIC`, o `prosqlbody` (pg_get_function_sqlbody).
 * `table` traz o nome da função.
 */
export async function findPapelEmFuncoesViolations(
  db: Pool | PoolClient,
  lista: Record<string, { decisao: DecisaoDaRecepcao; motivo: string }> = FUNCOES_COM_PAPEL,
): Promise<RlsViolation[]> {
  const negadas = (await listTenantTables(db)).filter((t) => !RECEPCAO_LIBERADO[t] && !RLS_EXCEPTIONS[t]);
  const leTabela = String.raw`\m(${['patients', ...negadas].join('|')})\M`;
  const { rows } = await db.query<{ f: string; cita: boolean; gatilho: boolean }>(
    `with fn as (
       select p.oid, p.proname, p.prosrc || ' ' || coalesce(pg_get_function_sqlbody(p.oid), '') as corpo
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public')
     select fn.proname as f, bool_or(fn.corpo ~ $1) as cita,
            bool_or(fn.corpo ~ $3 and exists (
              select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                join pg_namespace cn on cn.oid = c.relnamespace and cn.nspname = 'public'
               where t.tgfoid = fn.oid and not t.tgisinternal and c.relname = any($2))) as gatilho
       from fn
      group by fn.proname`,
    [CITA_PAPEL, Object.keys(RECEPCAO_LIBERADO), leTabela],
  );
  const out: RlsViolation[] = [];
  for (const r of rows) {
    if (lista[r.f]) continue;
    if (r.cita) out.push({ table: r.f, problem: 'função que olha o papel sem decisão em FUNCOES_COM_PAPEL' });
    else if (r.gatilho) out.push({ table: r.f, problem: 'gatilho de tabela liberada à recepção que lê patients ou tabela negada a ela sem decisão em FUNCOES_COM_PAPEL' });
  }
  const existentes = new Set(rows.map((r) => r.f));
  for (const f of Object.keys(lista)) if (!existentes.has(f)) out.push({ table: f, problem: 'FUNCOES_COM_PAPEL cita função inexistente' });
  return out;
}
