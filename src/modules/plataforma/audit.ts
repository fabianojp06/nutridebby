import { count, desc, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Db, type Tx } from '@/db/client';
import { paraJsonbSeguro } from '@/db/jsonb-seguro';
import { auditLog, iaTarefas, user } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';

export type AuditAction = 'ler' | 'criar' | 'alterar' | 'excluir' | 'exportar' | 'bloquear' | 'anonimizar';
export type AuditEntry = { acao: AuditAction; entidade: string; entidadeId: string | null; patientId: string | null };

/**
 * Grava no audit_log usando o tenant, o ator e o IP que o withTenant aplicou (app.*).
 * Fora de withTenant falha (tenant_id nulo) — de propósito.
 */
export async function recordAudit(tx: Tx, entries: AuditEntry | AuditEntry[]): Promise<void> {
  const lista = Array.isArray(entries) ? entries : [entries];
  if (!lista.length) return;
  const linhas = lista.map((e) => ({ acao: e.acao, entidade: e.entidade, entidade_id: e.entidadeId, patient_id: e.patientId }));
  await tx.execute(sql`
    insert into public.audit_log (tenant_id, actor_user_id, acao, entidade, entidade_id, patient_id, ip, criado_em)
    select app_current_tenant(), app_current_user(), x.acao, x.entidade, x.entidade_id, x.patient_id,
           app_current_ip(), clock_timestamp()
      from jsonb_to_recordset(${paraJsonbSeguro(linhas)}::jsonb) as x(acao text, entidade text, entidade_id text, patient_id uuid)`);
}

/** Leitura de dado de saúde (US-007 "Leitura auditada"): chamar na transação que leu. */
export async function auditRead(
  tx: Tx,
  e: Omit<AuditEntry, 'acao'> | Omit<AuditEntry, 'acao'>[],
): Promise<void> {
  const lista = Array.isArray(e) ? e : [e];
  await recordAudit(tx, lista.map((x) => ({ ...x, acao: 'ler' as const })));
}

/**
 * Plano 25, spec v0.5 (CH-D85, RN-453): leitura auditada UMA vez por pessoa, por registro e por janela de `janelaS` segundos —
 * só para a foto no balão da conversa (entidade `chat`, `entidadeId` = id da mensagem). Chama `app_audit_ler_na_janela`
 * (migration 0165, SECURITY DEFINER: a sessão de paciente não lê audit_log, então só a função deduplica), que trava por
 * tenant, ator e mensagem, procura uma linha `ler` do mesmo ator dentro da janela e, se não houver, grava como recordAudit.
 * Só a sessão `nutri` e a de paciente com conta (do próprio paciente); as outras recebem 42501. Chamar na transação que leu.
 */
export async function auditReadNaJanela(tx: Tx, e: Omit<AuditEntry, 'acao'>, janelaS: number): Promise<void> {
  if (e.entidadeId === null || e.patientId === null) throw new Error('auditReadNaJanela: entidadeId e patientId obrigatórios');
  if (!Number.isInteger(janelaS) || janelaS < 1 || janelaS > 86_400) throw new Error('auditReadNaJanela: janela de 1 a 86400 s');
  await tx.execute(sql`select app_audit_ler_na_janela(${e.entidade}, ${e.entidadeId}, ${e.patientId}::uuid, ${janelaS}::int)`);
}

export const HISTORICO_POR_PAGINA = 50;

export const ACAO_ROTULO: Record<AuditAction, string> = {
  ler: 'Visualizou',
  criar: 'Criou',
  alterar: 'Alterou',
  excluir: 'Excluiu',
  exportar: 'Exportou',
  bloquear: 'Bloqueou',
  anonimizar: 'Anonimizou',
};

/** Nome amigável de cada entidade auditada. Cada plano acrescenta as suas tabelas. */
export const ENTIDADE_ROTULO: Record<string, string> = {
  patients: 'Cadastro do paciente',
  etiquetas: 'Etiquetas',
  antropometria: 'Antropometria',
  gasto_energetico: 'Gasto energético',
  anamnese: 'Anamnese',
  atendimentos: 'Atendimento',
  notas_privadas: 'Notas privadas',
  exames: 'Exames',
  pedidos_titular: 'Pedido do titular (LGPD)',
  exportacoes: 'Exportação de dados',
  plano_alimentar: 'Plano alimentar',
  agenda: 'Agenda',
  diario: 'Diário alimentar',
  conteudos: 'Público de conteúdo',
  documentos: 'Documentos assinados',
  perfil_profissional: 'Perfil profissional',
  tentativa_assinatura: 'Tentativa de assinatura com código recusado',
  ia: 'Inteligência artificial',
  exames_enviados: 'Exames enviados pelo paciente',
  peso_no_app: 'Peso oculto no app',
  ia_autorizacao: 'Autorização de IA',
  // Plano 15 (RN-183, desvio 6): o nome de trabalho — o histórico é da equipe e não muda com o nome escolhido (D28)
  ia_nutri: 'IA Nutri (conversa com o paciente)',
  ia_nutri_liberacao: 'IA Nutri — liberação',
  ia_nutri_pergunta: 'IA Nutri (conversa com o paciente)',
  ia_nutri_duvida: 'IA Nutri (conversa com o paciente)',
  ia_nutri_revogacao: 'IA Nutri (conversa com o paciente)',
  // Plano 17 (§5.5): a configuração dos lembretes de rotina (gatilho de lembretes_rotina, 0119)
  lembretes: 'Lembretes no app',
  // Plano 20 (RN-319): escritas de fin_lancamentos (gatilho), leituras de um paciente (RN-318) e o CSV (RN-321). A entidade
  // `financeiro_configuracoes` (RN-320) não tem paciente e fica fora do Histórico do paciente: sem rótulo
  financeiro: 'Financeiro',
  // Plano 27 (QP-D36): o envio (gatilho de questionario_envios) e a resposta (recordAudit do módulo, nos dois canais) com o
  // mesmo rótulo; o recordatório (a mãe; os itens, `recordatorio_item`, ficam sem rótulo e fora do Histórico); as metas
  // (metas_paciente e as leituras) e o registro diário do paciente (metas_registros)
  questionario: 'Questionário pré-consulta',
  questionario_resposta: 'Questionário pré-consulta',
  recordatorio: 'Recordatório alimentar',
  metas: 'Metas',
  metas_registro: 'Metas',
  // Plano 22 (RN-378, RN-383, EP-D61): versões anteriores do exame e nota de interpretação (gatilhos das duas tabelas
  // filhas do exame, migration rls_exames_catalogo); a nota tem entidade própria para não se confundir com o exame no
  // Histórico. Sem o nome das tabelas aqui: este arquivo é alcançável pela IA (guarda da RN-399, exames/guardas.test.ts)
  exames_versoes: 'Versões do exame',
  exames_nota: 'Nota de interpretação do exame',
  // Plano 29 (RN-604, RN-612): escritas em tarefas com paciente (gatilho), a abertura da tarefa e o "alterar" no titular antigo
  tarefas: 'Tarefas',
  // Plano 26 (RN-493): o CSV e a impressão dos Relatórios (`exportar`; no Ranking, um por paciente da lista)
  relatorios: 'Relatórios',
  // Plano 22 (T6, RN-385, EP-D45): "Mostrar no app" (recordAudit do módulo); a ação sai na coluna Ação (rotuloDaAcao)
  exame_no_app_liberado: 'Exames',
  exame_no_app_retirado: 'Exames',
  // Plano 26 (RN-499, RN-502, RN-503, RN-516): as ações da Equipe (convidar, reenviar, permissão, desativar, reativar), sem
  // paciente — fora do Histórico do paciente (registro das operações, DPA cl. 12)
  equipe: 'Equipe',
  // Plano 25 (RN-453, CH-D39): `chat` = escritas de chat_mensagens (gatilho) e leituras da conversa; `chat_conversa` = gatilho
  // da linha da conversa (fora da tela, visivelNoHistorico); os atos de liberar, pausar e retomar vêm do recordAudit do módulo
  chat: 'Mensagens (conversa com o paciente)',
  chat_conversa: 'Mensagens — conversa',
  chat_liberacao: 'Mensagens (conversa com o paciente)',
  chat_pausa: 'Mensagens (conversa com o paciente)',
  chat_retomada: 'Mensagens (conversa com o paciente)',
  // Plano 28 (RN-598, SP-D63): as escritas da opinião (gatilho de auditoria) e os quatro eventos do gatilho opinioes_eventos
  // (autorização e moderação, `criar` com o titular): a ação diz o que houve (rotuloDaAcao), molde ia_nutri_revogacao
  opinioes: 'Opiniões sobre o atendimento',
  // PD-135 (RN-NPS-12): a pesquisa de satisfação (gatilho de nps_envios: o envio, a resposta, a dispensa, o vencimento e a
  // anonimização do motivo; só ids) e a leitura da lista em Relatórios › Satisfação (NPS)
  nps: 'Pesquisa de satisfação (NPS)',
  opiniao_autorizou: 'Opiniões sobre o atendimento',
  opiniao_retirou: 'Opiniões sobre o atendimento',
  opiniao_publicou: 'Opiniões sobre o atendimento',
  opiniao_nao_publicou: 'Opiniões sobre o atendimento',
  // D1 (decisão do dono de 24/11/2026): o pedido do titular sem acesso ao portal, gravado por app_opiniao_apagar_a_pedido
  opiniao_apagada_a_pedido: 'Opiniões sobre o atendimento',
  // Plano 21 (§9.8): escritas pelos gatilhos de anthropometry_files e anthropometry_versoes; leituras de foto, comparação,
  // anexo e "Versões anteriores"
  antropometria_arquivos: 'Fotos e anexos da avaliação',
  antropometria_versoes: 'Versões da avaliação física',
  // Plano 29 (T8b, §6.2): o nome no evento (alterar) e, na T9, o horário enviado com o primeiro nome (exportar)
  google_agenda: 'Google Agenda',
  // PD-134 (15/12/2026): "Avisar por WhatsApp" do plano publicado (recordAudit do módulo; entidade_id = o plano)
  plano_aviso_whatsapp: 'Plano alimentar',
  // E2-06: o download de cada arquivo da exportação completa (entidade_id = o pedido; o ZIP com o paciente)
  exportacao_consultorio: 'Exportação completa do consultório',
};

export type AccessHistoryItem = {
  id: string;
  criadoEm: Date;
  acao: AuditAction;
  entidade: string;
  entidadeId: string | null;
  ip: string | null;
  /** null = ação do sistema (job do worker) */
  ator: { nome: string; papel: string } | null;
  /**
   * Plano 14B (D22, RN-101): só nos itens da entidade `ia` — o tipo da tarefa (`leitura_exame`, `resumo_historico`,
   * `rascunho_plano`), ou null se a tarefa já não existe (apagada na anonimização). Ausente = item de outra entidade.
   */
  tipoIa?: string | null;
  /**
   * Plano 18 (Tarefa 5): o titular do Histórico (o `patientId` de listAccessHistory). A linha de `patient_cadastro` grava
   * entidade `patients` com `entidade_id` = id do cadastro (≠ titular): o `criar` dela aparece como "Alterou".
   */
  patientId?: string;
};
/**
 * RN-101: o PEDIDO é o `criar` do gatilho de ia_tarefas (com o ator da sessão); a SAÍDA ao provedor é o `exportar` que o
 * worker grava no portão do envio (ator nulo = "Sistema"). Tarefa que termina antes de enviar (laudo longo, PDF com senha,
 * exame excluído, recusa do paciente) não tem a linha de saída. Sem ação nova no audit_log. Plano 14B (D22): o rótulo
 * depende do tipo da tarefa (`tipoIa`, lido por listAccessHistory) — o laudo na leitura, os dados no resumo e no rascunho;
 * `null` (tarefa apagada na anonimização) = "Pediu uso da IA"/"Dados enviados à IA"; sem o campo = os rótulos da leitura.
 */
/** Plano 28 (RN-576, §6.2): a ação de cada evento da opinião no Histórico (nunca "Criou"). */
const EVENTO_DA_OPINIAO: Record<string, string> = {
  opiniao_autorizou: 'Autorizou publicar',
  opiniao_retirou: 'Retirou a autorização',
  opiniao_publicou: 'Publicou no site',
  opiniao_nao_publicou: 'Não publicou',
};
/** D1 (24/11/2026): o canal do pedido (lista fechada de app_opiniao_apagar_a_pedido), por extenso no Histórico. */
const CANAL_DO_PEDIDO: Record<string, string> = {
  whatsapp: 'WhatsApp',
  email: 'e-mail',
  telefone: 'telefone',
  presencial: 'presencialmente',
  outro: 'outro canal',
};
function apagouAPedido(entidadeId: string | null | undefined): string {
  const canal = entidadeId?.split('|')[1] ?? '';
  return Object.hasOwn(CANAL_DO_PEDIDO, canal) ? `Apagou a opinião a pedido do paciente (${CANAL_DO_PEDIDO[canal]})` : 'Apagou a opinião a pedido do paciente';
}
const PEDIU_IA: Record<string, string> = { leitura_exame: 'Pediu leitura à IA', resumo_historico: 'Pediu resumo à IA', rascunho_plano: 'Pediu rascunho à IA', leitura_bioimpedancia: 'Pediu leitura do relatório da balança à IA' };
export function rotuloDaAcao(i: Pick<AccessHistoryItem, 'acao' | 'entidade' | 'tipoIa'> & Partial<Pick<AccessHistoryItem, 'entidadeId' | 'patientId'>>): string {
  if (i.entidade === 'ia' && i.acao === 'criar') return i.tipoIa === undefined ? PEDIU_IA.leitura_exame : (PEDIU_IA[i.tipoIa ?? ''] ?? 'Pediu uso da IA');
  // Plano 21B (LB-D18, RN-659): o relatório da balança tem o rótulo próprio; sem ele o Histórico diria "Dados enviados à IA"
  if (i.entidade === 'ia' && i.acao === 'exportar') return i.tipoIa === undefined || i.tipoIa === 'leitura_exame' ? 'Laudo enviado à IA' : i.tipoIa === 'leitura_bioimpedancia' ? 'Relatório da balança enviado à IA' : 'Dados enviados à IA';
  // Plano 16 (Desvio 5): a decisão "Não mostrar peso no app" (`criar` = ligou, `excluir` = desligou, peso-oculto.ts)
  if (i.entidade === 'peso_no_app' && i.acao === 'criar') return 'Ligou';
  if (i.entidade === 'peso_no_app' && i.acao === 'excluir') return 'Desligou';
  // Plano 15 (RN-183): a pergunta (recordAudit do módulo), o envio direto à nutricionista (DP-16) e a saída ao provedor
  // (recordAudit do worker no portão, ator nulo)
  if (i.entidade === 'ia_nutri_pergunta' && i.acao === 'criar') return 'Perguntou à IA';
  if (i.entidade === 'ia_nutri_duvida' && i.acao === 'criar') return 'Enviou dúvida à nutricionista';
  if (i.entidade === 'ia_nutri' && i.acao === 'exportar') return 'Pergunta enviada à IA';
  // P15-02a: a desativação (recordAudit do módulo, na transação de app_ia_nutri_revogar) — não "apagou as conversas": a
  // pergunta com risco não aberta fica guardada até 30 dias (D22/D32)
  if (i.entidade === 'ia_nutri_revogacao' && i.acao === 'criar') return 'Desativou a IA Nutri';
  // Plano 28 (RN-576, SP-D63): os eventos do gatilho opinioes_eventos (o `alterar` de `opinioes` do mesmo UPDATE fica ao lado)
  if (i.acao === 'criar' && Object.hasOwn(EVENTO_DA_OPINIAO, i.entidade)) return EVENTO_DA_OPINIAO[i.entidade];
  if (i.entidade === 'opiniao_apagada_a_pedido' && i.acao === 'criar') return apagouAPedido(i.entidadeId);
  // Plano 18 (Tarefa 5): o `criar` do cadastro complementar (patient_cadastro, entidade_id ≠ titular) é, para quem lê,
  // alterar o cadastro — evita dois "Criou" ao criar o paciente e o "Criou" no primeiro preenchimento de um paciente antigo.
  // O `excluir` da anonimização continua "Excluiu".
  if (i.entidade === 'patients' && i.acao === 'criar' && i.patientId !== undefined && i.entidadeId !== i.patientId) return ACAO_ROTULO.alterar;
  // Plano 27 (QP-D36): o `criar` do gatilho de questionario_envios é o envio (ator nulo = automático); a resposta é o `criar`
  // de questionario_resposta, gravado pelo módulo; o registro diário da meta, criado ou trocado, é sempre "Registrou meta"
  if (i.entidade === 'questionario' && i.acao === 'criar') return 'Enviou questionário';
  // PD-135 (RN-NPS-12): o `criar` do gatilho de nps_envios é o envio automático (ator nulo = Sistema)
  if (i.entidade === 'nps' && i.acao === 'criar') return 'Enviou pesquisa de satisfação';
  if (i.entidade === 'questionario_resposta' && i.acao === 'criar') return 'Respondeu questionário';
  if (i.entidade === 'metas_registro' && (i.acao === 'criar' || i.acao === 'alterar')) return 'Registrou meta';
  // Plano 22 (T6, RN-385, EP-D45): liberar e retirar o exame do app (recordAudit do módulo, ao lado do "Alterou" do gatilho)
  if (i.entidade === 'exame_no_app_liberado' && i.acao === 'alterar') return 'Liberou exame no app';
  if (i.entidade === 'exame_no_app_retirado' && i.acao === 'alterar') return 'Retirou exame do app';
  // Plano 29 (RN-632, T9): o horário enviado ao Google com o primeiro nome (o `exportar` do worker, ator nulo = Sistema)
  // PD-134: quem avisou o paciente do plano por WhatsApp, e quando (recordAudit de src/modules/plano-alimentar/aviso-whatsapp.ts)
  if (i.entidade === 'plano_aviso_whatsapp' && i.acao === 'criar') return 'Avisou o plano por WhatsApp';
  if (i.entidade === 'google_agenda' && i.acao === 'exportar') return 'Horário enviado ao Google Agenda (com o primeiro nome)';
  // Plano 25 (RN-441, RN-442, CH-D39): os atos sobre a conversa (recordAudit de src/modules/mensagens/conversa.ts)
  if (i.entidade === 'chat_liberacao' && i.acao === 'criar') return 'Liberou a conversa por mensagens';
  if (i.entidade === 'chat_pausa' && i.acao === 'criar') return 'Pausou a conversa por mensagens';
  if (i.entidade === 'chat_retomada' && i.acao === 'criar') return 'Retomou a conversa por mensagens';
  return ACAO_ROTULO[i.acao];
}

/**
 * RN-101 e RN-183 (Plano 15): ficam no audit_log, mas fora da tela (e da contagem) — os `alterar` do worker (ator nulo) em
 * `ia` e `ia_nutri`, e o `criar` do gatilho em `ia_nutri` (nasce da pergunta, da resposta do worker e da mensagem do filtro
 * de risco; o "Perguntou à IA" é o `criar` de `ia_nutri_pergunta`, gravado pelo módulo). P15-02a: também os `alterar` de
 * `ia_nutri` que app_ia_nutri_revogar deixa (um por mensagem, com o ator = quem revogou: app.user_id não muda) — a tela
 * mostra só o "Desativou a IA Nutri" (`criar` de `ia_nutri_revogacao`, entidade_id = a revogação). Critério da mesma
 * transação, sem coluna nova: mesmo ator e paciente, entre o registrado_em da revogação (clock_timestamp do gatilho, depois
 * da trava do paciente) e a linha rotulada (logo depois da função). Quem mais grava `alterar` com ator em ia_nutri_mensagens
 * trava o paciente antes (FOR SHARE/UPDATE) e fica inteiro antes ou depois dessa janela; o `alterar` de outra ação continua
 * visível. A exportação do titular (dados.json) não lê o audit_log.
 * Revisão (security-review do P15-02a): o audit_log aceita INSERT da sessão da aplicação sem gatilho que fixe criado_em ou
 * o ator, então a linha rotulada não basta para abrir a janela — ela só vale se apontar para uma revogação de verdade
 * (`evento = 'revogacao'`) registrada pelo mesmo ator (registrado_por nulo só depois da anonimização, 0117) e fecha, no
 * máximo, 1 minuto depois do registrado_em (que vem do gatilho, clock_timestamp). Com SQL arbitrário, uma linha forjada
 * esconde no máximo os `alterar` do próprio ator nesse minuto; se uma revogação de verdade passar disso, sobram "Alterou"
 * na tela (falha para o lado de mostrar).
 * Plano 27 (QP-D36, spec §9.2 e §9.3): também ficam no audit_log e fora da tela os itens do recordatório
 * (`recordatorio_item`: o Histórico mostra um "Criou"/"Alterou" da mãe por salvamento, nunca um "Excluiu" por item removido),
 * o `alterar` de `questionario` com ator nulo (worker e resposta pelo link) e o `alterar` de `questionario` com o mesmo ator
 * e o mesmo `entidade_id` de um `criar` de `questionario_resposta` (a resposta pelo app, que o gatilho também grava). Há uma
 * resposta por envio (só enviado → respondido, uma vez), então o critério é exato, sem janela de tempo; o `alterar` da
 * nutricionista (cancelar, copiar para a anamnese) continua visível.
 * Plano 25 (RN-453, CH-D39): o gatilho de chat_conversas grava a entidade neutra `chat_conversa` (o recado cria conversas
 * sem liberação, e a pausa é um UPDATE como a liberação de uma conversa nascida de recado: o gatilho não distingue os
 * atos); fica toda fora da tela, e o ato aparece pelo recordAudit do módulo (`chat_liberacao`, `chat_pausa`, `chat_retomada`).
 */
const visivelNoHistorico = (patientId: string) =>
  sql`${auditLog.patientId} = ${patientId}
      and not (${auditLog.entidade} in ('ia', 'ia_nutri') and ${auditLog.acao} = 'alterar' and ${auditLog.actorUserId} is null)
      and not (${auditLog.entidade} = 'ia_nutri' and ${auditLog.acao} = 'criar')
      and not (${auditLog.entidade} = 'ia_nutri' and ${auditLog.acao} = 'alterar' and exists (
        select 1 from audit_log r
          join ia_nutri_consentimentos c on c.patient_id = r.patient_id and c.id::text = r.entidade_id
         where r.patient_id = ${auditLog.patientId} and r.entidade = 'ia_nutri_revogacao' and r.acao = 'criar'
           and r.actor_user_id = ${auditLog.actorUserId}
           and c.evento = 'revogacao' and (c.registrado_por = r.actor_user_id or c.registrado_por is null)
           and ${auditLog.criadoEm} between c.registrado_em and least(r.criado_em, c.registrado_em + interval '1 minute')))
      and not (${auditLog.entidade} = 'recordatorio_item')
      and not (${auditLog.entidade} = 'questionario' and ${auditLog.acao} = 'alterar' and ${auditLog.actorUserId} is null)
      and not (${auditLog.entidade} = 'questionario' and ${auditLog.acao} = 'alterar' and exists (
        select 1 from audit_log r
         where r.patient_id = ${auditLog.patientId} and r.entidade = 'questionario_resposta' and r.acao = 'criar'
           and r.entidade_id = ${auditLog.entidadeId} and r.actor_user_id is not distinct from ${auditLog.actorUserId}))
      and not (${auditLog.entidade} = 'chat_conversa')`;

export type AccessHistoryPage = { itens: AccessHistoryItem[]; pagina: number; totalPaginas: number; total: number };

export async function listAccessHistory(
  ctx: TenantContext,
  patientId: string,
  pagina: number,
  db: Db = getDb(),
): Promise<AccessHistoryPage> {
  // M6: o id costuma vir da URL; sem isto o cast para uuid no Postgres vira erro 500.
  // G5: z.guid() aceita o mesmo formato 8-4-4-4-12 do tipo uuid do Postgres; z.uuid() exige
  // versão/variante RFC 9562 e recusaria ids válidos no banco (histórico vazio sem aviso).
  if (!z.guid().safeParse(patientId).success) return { itens: [], pagina: 1, totalPaginas: 1, total: 0 };
  const r = await withTenant(ctx, async (tx) => {
    const [{ n }] = await tx.select({ n: count() }).from(auditLog).where(visivelNoHistorico(patientId));
    const totalPaginas = Math.max(1, Math.ceil(n / HISTORICO_POR_PAGINA));
    const atual = Math.min(Math.max(1, Math.trunc(pagina) || 1), totalPaginas);
    const linhas = await tx
      .select()
      .from(auditLog)
      .where(visivelNoHistorico(patientId))
      .orderBy(desc(auditLog.criadoEm), desc(auditLog.id))
      .limit(HISTORICO_POR_PAGINA)
      .offset((atual - 1) * HISTORICO_POR_PAGINA);
    // RN-101 (Plano 14B, D22): o rótulo da IA depende do tipo da tarefa — lido em ia_tarefas pelos entidade_id desta página
    // (a equipe lê a tabela, dentro do withTenant: regra 1); id que não é uuid não vai à consulta (o cast falharia)
    const idsIa = [...new Set(linhas.filter((l) => l.entidade === 'ia' && l.entidadeId && z.guid().safeParse(l.entidadeId).success).map((l) => l.entidadeId!))];
    const tipos = new Map(idsIa.length ? (await tx.select({ id: iaTarefas.id, tipo: iaTarefas.tipo }).from(iaTarefas).where(inArray(iaTarefas.id, idsIa))).map((x) => [x.id, x.tipo]) : []);
    return { linhas, total: n, atual, totalPaginas, tipos };
  }, db);

  // Nomes dos atores: tabela `user` (identidade global, exceção de RLS acessada só pelo M1)
  const ids = [...new Set(r.linhas.map((l) => l.actorUserId).filter((x): x is string => !!x))];
  const atores = ids.length
    ? await db.select({ id: user.id, nome: user.name, papel: user.appRole }).from(user).where(inArray(user.id, ids))
    : [];
  const porId = new Map(atores.map((a) => [a.id, { nome: a.nome, papel: a.papel }]));

  return {
    pagina: r.atual,
    totalPaginas: r.totalPaginas,
    total: r.total,
    itens: r.linhas.map((l) => ({
      id: l.id,
      criadoEm: l.criadoEm,
      acao: l.acao as AuditAction,
      entidade: l.entidade,
      entidadeId: l.entidadeId,
      ip: l.ip,
      ator: l.actorUserId ? (porId.get(l.actorUserId) ?? { nome: 'Usuário removido', papel: '' }) : null,
      ...(l.entidade === 'ia' ? { tipoIa: (l.entidadeId && r.tipos.get(l.entidadeId)) || null } : {}),
      patientId,
    })),
  };
}

/**
 * Plano 22 (T4, EP-D53) e Plano 21 (AF-D63): o nome e o papel de quem gravou ("Versões anteriores" do exame e da nota),
 * pelo mesmo `select` de `listAccessHistory` (que não é tocada; unificar fica para o backlog). Chamada FORA de
 * `withTenant`, como o Histórico de acessos (a tabela `user` é exceção de RLS, regra 1). Id que não é uuid é ignorado; id
 * sem conta fica fora do mapa (quem chama mostra "Usuário removido").
 */
export async function nomesDosAtores(db: Db, ids: string[]): Promise<Map<string, { nome: string; papel: string }>> {
  const unicos = [...new Set(ids)].filter((id) => z.guid().safeParse(id).success);
  if (!unicos.length) return new Map();
  const atores = await db.select({ id: user.id, nome: user.name, papel: user.appRole }).from(user).where(inArray(user.id, unicos));
  return new Map(atores.map((a) => [a.id, { nome: a.nome, papel: a.papel }]));
}
