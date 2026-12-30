import { sql } from 'drizzle-orm';
import { bigint, boolean, check, date, index, integer, numeric, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { jsonbSeguro } from '../jsonb-seguro';

export const tenants = pgTable(
  'tenants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    nomeExibicao: text('nome_exibicao').notNull(),
    status: text('status').notNull().default('ativa'),
    fuso: text('fuso').notNull().default('America/Sao_Paulo'),
    crn: text('crn'),
    logoPath: text('logo_path'),
    corPrimaria: text('cor_primaria'),
    waCotaMensal: integer('wa_cota_mensal').notNull().default(500),
    antecedenciaMinH: integer('antecedencia_min_h').notNull().default(12),
    cancelamentoMinH: integer('cancelamento_min_h').notNull().default(24),
    enderecoConsultorio: text('endereco_consultorio'),
    linkOnlinePadrao: text('link_online_padrao'),
    // migration 0067 (decisão do dono, fechamento do Plano 05): a página pública nasce desligada; a nutricionista liga em Configurações
    agendamentoPublicoAtivo: boolean('agendamento_publico_ativo').notNull().default(false),
    mostrarPercGorduraPaciente: boolean('mostrar_perc_gordura_paciente').notNull().default(false),
    armazenamentoBytes: bigint('armazenamento_bytes', { mode: 'number' }).notNull().default(0),
    dpaAceitoEm: timestamp('dpa_aceito_em', { withTimezone: true }),
    dpaVersao: text('dpa_versao'),
    /** CS-03 / P-15 (D15): taxa de faltas (%) do mês anterior ao sistema, informada pelo admin (E-08). */
    taxaFaltasBase: numeric('taxa_faltas_base', { precision: 5, scale: 2, mode: 'number' }),
    /** CS-01 (D15): dia em que a nutricionista passou a atender pelo sistema. */
    goLiveEm: date('go_live_em', { mode: 'string' }),
    /** US-140 (Plano 10A): dados do carimbo dos documentos. */
    nomeProfissional: text('nome_profissional'),
    contatoEmail: text('contato_email'),
    contatoTelefoneE164: text('contato_telefone_e164'),
    /** D6 da spec: autodeclaração da habilitação em Fitoterapia (registro, data e versão do termo juntos ou nulos). */
    fitoterapiaRegistro: text('fitoterapia_registro'),
    fitoterapiaDeclaradaEm: timestamp('fitoterapia_declarada_em', { withTimezone: true }),
    fitoterapiaTermoVersao: text('fitoterapia_termo_versao'),
    /** D20 do Plano 10A: documentos só depois da liberação para uso real (CRN-3, termo, backup); o admin liga. */
    documentosLiberados: boolean('documentos_liberados').notNull().default(false),
    /** Plano 11 (A-06): liberação da IA para uso real — a admin liga só com ZDR, advogado, avaliação e textos finais. */
    iaLiberada: boolean('ia_liberada').notNull().default(false),
    /** US-101: a nutricionista ativou (aceite do aditivo, A-D20). Nulo = desativada. */
    iaAtivadaEm: timestamp('ia_ativada_em', { withTimezone: true }),
    iaAditivoVersao: text('ia_aditivo_versao'),
    /** A-D10 = (a): US$ por mês, padrão 15,00; ajustada pela admin (0–1000). */
    iaCotaMensalUsd: numeric('ia_cota_mensal_usd', { precision: 7, scale: 2, mode: 'number' }).notNull().default(15),
    /** US-102: AAAA-MM do último e-mail de 80% (um por mês). */
    iaAvisoMes: text('ia_aviso_mes'),
    /** Plano 12 (D18 = a): a nutricionista ligou o recebimento de exames pelo app. Nulo = desligado (nasce nulo para todos). */
    examesPacienteAtivadoEm: timestamp('exames_paciente_ativado_em', { withTimezone: true }),
    /** RN-168: último e-mail "exames novos" à nutricionista (no máximo 1 a cada 6 h). */
    examesAvisoEm: timestamp('exames_aviso_em', { withTimezone: true }),
    /** Plano 15 (US-170): a nutricionista ativou a IA Nutri para pacientes. Nulo = desligada. Paciente, público e conta não mudam (gatilho, 0116). */
    iaNutriAtivadaEm: timestamp('ia_nutri_ativada_em', { withTimezone: true }),
    /** D3 (dono, 10/10/2026): cota da IA Nutri em US$ por mês, escopo `paciente` (RN-179); só a admin muda (tenants_interruptores_da_admin, 0116). */
    iaNutriCotaMensalUsd: numeric('ia_nutri_cota_mensal_usd', { precision: 7, scale: 2, mode: 'number' }).notNull().default(7),
    /** US-176: AAAA-MM do último e-mail de 80% da cota da IA Nutri (um por mês). */
    iaNutriAvisoMes: text('ia_nutri_aviso_mes'),
    /** D10 = (a): último e-mail de sinal de risco à nutricionista (no máximo 1 a cada 15 min). */
    iaNutriRiscoAvisoEm: timestamp('ia_nutri_risco_aviso_em', { withTimezone: true }),
    /** Plano 23 (RN-420): pedidos do paciente e da página pública nascem `solicitada`. Só a sessão `nutri` muda (tenants_agenda_da_equipe). */
    agendaConfirmarPedidos: boolean('agenda_confirmar_pedidos').notNull().default(false),
    /**
     * PD-135 (NPS, RN-NPS-01): a nutricionista ligou "Enviar pesquisa de satisfação (NPS)". Nulo = desligado (nasce nulo para
     * todos: recurso opt-in). Ligar grava o relógio do banco; desligar volta a nulo e um novo ligar grava a data nova — só as
     * consultas encerradas depois dela recebem a pesquisa. A recepção não muda (tenants_so_nutri); paciente, público e conta
     * também não (tenants_por_sessao).
     */
    npsAtivadoEm: timestamp('nps_ativado_em', { withTimezone: true }),
    /** Planos e Cobrança (E1-01): plano contratado; nulo em `isenta`, `teste` e `pausada` sem plano. Só a admin e o worker mudam (gatilho `tenants_assinatura_da_admin`). */
    plano: text('plano'),
    /** Estado da assinatura; as contas atuais nascem `isenta` (nada muda para elas). O plano efetivo sai de `app_plano_efetivo`/`planoEfetivo`. */
    assinaturaEstado: text('assinatura_estado').notNull().default('isenta'),
    assinaturaEstadoEm: timestamp('assinatura_estado_em', { withTimezone: true }).notNull().defaultNow(),
    /**
     * Planos e Cobrança, Entrega 2 (E2-01): as colunas do ciclo. Todas só mudam pela admin (contexto vazio) e pelo worker com o
     * marcador local `app.assinatura_motor` (gatilho `tenants_assinatura_da_admin`, refeito na 0172).
     * Vencimento do período pago (gravado pela Entrega 3); o atraso conta a partir dele.
     */
    assinaturaPeriodoFim: date('assinatura_periodo_fim', { mode: 'string' }),
    /** Na pausa: o estado de onde a conta veio (volta para ele na retomada) e os dias que faltavam do prazo. Nulos fora de `pausada`. */
    assinaturaPausaDe: text('assinatura_pausa_de'),
    assinaturaPausaDias: integer('assinatura_pausa_dias'),
    /** A isenção escolhida pela admin (Decisão 3 do plano da Entrega 2); a isenção padrão da Entrega 1 fica falsa. */
    assinaturaIsentaPelaAdmin: boolean('assinatura_isenta_pela_admin').notNull().default(false),
    /**
     * Referência dos avisos do ciclo atual (dia no fuso de Brasília): gravada na entrada de cada estado do ciclo (motor, ligação,
     * aceite do convite, reativação) e mantida na pausa e na retomada; no atraso, o vencimento.
     */
    assinaturaCicloRef: date('assinatura_ciclo_ref', { mode: 'string' }),
    /** Conta encerrada: quando os admins receberam o inventário e o próprio inventário (só contagens, nenhum dado de paciente). */
    eliminacaoAvisadaEm: timestamp('eliminacao_avisada_em', { withTimezone: true }),
    eliminacaoInventario: jsonbSeguro('eliminacao_inventario').$type<Record<string, number>>(),
    /** Quando os dados do consultório foram eliminados (entrega própria da eliminação; nulo nesta). */
    dadosEliminadosEm: timestamp('dados_eliminados_em', { withTimezone: true }),
    /**
     * Planos e Cobrança, Entrega 3 (E3-01a): o ciclo e a forma contratados e os agendados para a renovação (Decisão 13), a
     * renovação cancelada pela nutricionista, o primeiro pagamento (prazo do reembolso, §8), o início do período pago (o
     * denominador do proporcional) e o cliente e a assinatura no Asaas, por ambiente (Decisões 6 e 19). Todas nulas; só a
     * admin (contexto vazio) e o worker com o marcador `app.assinatura_motor` mudam (tenants_assinatura_da_admin, refeita na 0174).
     */
    assinaturaCiclo: text('assinatura_ciclo'),
    assinaturaForma: text('assinatura_forma'),
    assinaturaPlanoProximo: text('assinatura_plano_proximo'),
    assinaturaCicloProximo: text('assinatura_ciclo_proximo'),
    assinaturaFormaProxima: text('assinatura_forma_proxima'),
    assinaturaRenovacaoCanceladaEm: timestamp('assinatura_renovacao_cancelada_em', { withTimezone: true }),
    assinaturaPrimeiroPagamentoEm: timestamp('assinatura_primeiro_pagamento_em', { withTimezone: true }),
    assinaturaPeriodoInicio: date('assinatura_periodo_inicio', { mode: 'string' }),
    asaasAmbiente: text('asaas_ambiente'),
    asaasClienteId: text('asaas_cliente_id'),
    asaasAssinaturaId: text('asaas_assinatura_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('tenants_plano_valido', sql`${t.plano} is null or ${t.plano} in ('essencial', 'consultorio', 'completo')`),
    check('tenants_assinatura_estado_valido', sql`${t.assinaturaEstado} in ('teste', 'ativa', 'em_atraso', 'so_exportar', 'encerrada', 'isenta', 'pausada')`),
    check('tenants_assinatura_plano_coerente', sql`${t.assinaturaEstado} not in ('ativa', 'em_atraso') or ${t.plano} is not null`),
    check('tenants_pausa_coerente', sql`${t.assinaturaEstado} = 'pausada' or (${t.assinaturaPausaDe} is null and ${t.assinaturaPausaDias} is null)`),
    check('tenants_pausa_de_valida', sql`${t.assinaturaPausaDe} is null or ${t.assinaturaPausaDe} in ('teste', 'ativa', 'em_atraso', 'so_exportar')`),
    check('tenants_assinatura_ciclo_valido', sql`${t.assinaturaCiclo} is null or ${t.assinaturaCiclo} in ('mensal', 'anual')`),
    check('tenants_assinatura_forma_valida', sql`${t.assinaturaForma} is null or ${t.assinaturaForma} in ('cartao', 'pix', 'boleto')`),
    check('tenants_assinatura_plano_proximo_valido', sql`${t.assinaturaPlanoProximo} is null or ${t.assinaturaPlanoProximo} in ('essencial', 'consultorio', 'completo')`),
    check('tenants_assinatura_ciclo_proximo_valido', sql`${t.assinaturaCicloProximo} is null or ${t.assinaturaCicloProximo} in ('mensal', 'anual')`),
    check('tenants_assinatura_forma_proxima_valida', sql`${t.assinaturaFormaProxima} is null or ${t.assinaturaFormaProxima} in ('cartao', 'pix', 'boleto')`),
    check('tenants_asaas_ambiente_valido', sql`${t.asaasAmbiente} is null or ${t.asaasAmbiente} in ('sandbox', 'producao')`),
    check('tenants_asaas_coerente', sql`(${t.asaasAmbiente} is null) = (${t.asaasClienteId} is null)`),
    unique('tenants_asaas_cliente_unico').on(t.asaasAmbiente, t.asaasClienteId),
    check('tenants_slug_formato', sql`${t.slug} ~ '^[a-z0-9-]{3,40}$'`),
    check('tenants_status_valido', sql`${t.status} in ('ativa', 'suspensa')`),
    check('tenants_cor_formato', sql`${t.corPrimaria} is null or ${t.corPrimaria} ~ '^#[0-9a-fA-F]{6}$'`),
    check('tenants_antecedencia_faixa', sql`${t.antecedenciaMinH} between 0 and 72`),
    check('tenants_cancelamento_faixa', sql`${t.cancelamentoMinH} between 0 and 72`),
    check('tenants_wa_cota_valida', sql`${t.waCotaMensal} >= 0`),
    check('tenants_armazenamento_valido', sql`${t.armazenamentoBytes} >= 0`),
    check('tenants_taxa_faltas_base_valida', sql`${t.taxaFaltasBase} is null or ${t.taxaFaltasBase} between 0 and 100`),
    check('tenants_nome_profissional_tamanho', sql`${t.nomeProfissional} is null or char_length(${t.nomeProfissional}) between 5 and 120`),
    check('tenants_fitoterapia_junta', sql`(${t.fitoterapiaRegistro} is null) = (${t.fitoterapiaDeclaradaEm} is null) and (${t.fitoterapiaRegistro} is null) = (${t.fitoterapiaTermoVersao} is null)`),
    check('tenants_fitoterapia_tamanho', sql`${t.fitoterapiaRegistro} is null or char_length(${t.fitoterapiaRegistro}) between 1 and 60`),
    check('tenants_ia_cota_valida', sql`${t.iaCotaMensalUsd} between 0 and 1000`),
    check('tenants_ia_nutri_cota_valida', sql`${t.iaNutriCotaMensalUsd} between 0 and 1000`),
  ],
);

export type TenantRow = typeof tenants.$inferSelect;

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    actorUserId: uuid('actor_user_id'),
    acao: text('acao').notNull(),
    entidade: text('entidade').notNull(),
    entidadeId: text('entidade_id'),
    /** Titular do dado (histórico por paciente, US-007). Nulo em ações que não são de um paciente. */
    patientId: uuid('patient_id'),
    ip: text('ip'),
    criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'audit_log_acao_valida',
      sql`${t.acao} in ('ler','criar','alterar','excluir','exportar','bloquear','anonimizar')`,
    ),
    index('audit_log_busca_idx').on(t.tenantId, t.entidade, t.entidadeId, t.criadoEm),
    index('audit_log_paciente_idx').on(t.tenantId, t.patientId, t.criadoEm),
  ],
);

export const systemHeartbeat = pgTable('system_heartbeat', {
  name: text('name').primaryKey(),
  beatAt: timestamp('beat_at', { withTimezone: true }).notNull(),
});

/** Arquivos em DATA_DIR (logo, capas, PDFs, exames, fotos) — base da cota de 5 GB (RN-18). */
export const storedFiles = pgTable(
  'stored_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    tipo: text('tipo').notNull(),
    caminho: text('caminho').notNull().unique(),
    bytes: bigint('bytes', { mode: 'number' }).notNull(),
    mime: text('mime').notNull(),
    criadoPor: uuid('criado_por'),
    /** P-16 (d) / D4: dono do arquivo (laudo, PDF do plano, foto do diário, exportação); nulo = arquivo do consultório (logo, capa). */
    patientId: uuid('patient_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'stored_files_tipo_valido',
      sql`${t.tipo} in ('logo','capa','exame','plano_pdf','diario_foto','diario_foto_original','orientacao_pdf','exportacao','documento_base','documento_assinado','documento_digitalizado','exame_original','exame_pagina','ia_autorizacao_termo','chat_anexo','chat_anexo_original','formulario_pdf','site_foto','avaliacao_foto','avaliacao_anexo','avaliacao_laudo')`,
    ),
    check('stored_files_bytes_positivo', sql`${t.bytes} > 0`),
    // logo/capa nunca têm dono; o resto sempre (orientacao_pdf é do Plano 07: do consultório; formulario_pdf, do Plano 29).
    // A FK composta (tenant_id, patient_id) → patients fica na migration 0072 (este arquivo não importa patients: ciclo)
    check(
      'stored_files_dono',
      sql`(${t.tipo} in ('logo','capa','orientacao_pdf','formulario_pdf','site_foto')) = (${t.patientId} is null)`,
    ),
    index('stored_files_tenant_idx').on(t.tenantId, t.tipo),
    index('stored_files_paciente_idx').on(t.tenantId, t.patientId),
  ],
);

/** Execuções do backup do host (RNF-05). Escrita só pelo script (superusuário local); o app só lê. */
export const backupRuns = pgTable(
  'backup_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tipo: text('tipo').notNull(),
    ok: boolean('ok').notNull(),
    bytes: bigint('bytes', { mode: 'number' }),
    detalhe: text('detalhe'),
    iniciadoEm: timestamp('iniciado_em', { withTimezone: true }).notNull(),
    concluidoEm: timestamp('concluido_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('backup_runs_tipo_valido', sql`${t.tipo} in ('banco', 'arquivos')`),
    index('backup_runs_tipo_idx').on(t.tipo, t.concluidoEm),
  ],
);

/**
 * P09-02 (b): ações sensíveis do admin sobre contas — hoje só o reinício do 2FA e, pelo painel, o código do 2FA da
 * própria admin recusado ao pedir esse reinício (code review do PR #22, item 1: a recusa fica registrada como a da
 * assinatura do Plano 10A; sem conta-alvo, porque o código é conferido antes de procurar o e-mail), e as ações de IA do
 * Plano 11 (liberar, bloquear e ajustar a cota de um consultório: `alvo_tenant_id`, sem conta-alvo) e as da IA Nutri do
 * Plano 15 (ajustar a cota do consultório; pausar e retomar em todos, sem alvo — DO-5: a trilha é só esta). Sem tenant_id (fora
 * da RLS; o admin não toca tabela 🔒). Para a aplicação, só INSERT e SELECT (0096). Sem e-mail: a conta é o id e o papel.
 */
export const adminActions = pgTable(
  'admin_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Nulo quando veio do comando no servidor (`admin:reiniciar-2fa`, sem sessão). */
    adminUserId: uuid('admin_user_id'),
    acao: text('acao').notNull(),
    /** Nulos só em `codigo_2fa_recusado` (admin_actions_alvo_coerente). */
    alvoUserId: uuid('alvo_user_id'),
    alvoPapel: text('alvo_papel'),
    /** Plano 11 (D6): consultório-alvo das ações de IA (liberar, bloquear, ajustar a cota). */
    alvoTenantId: uuid('alvo_tenant_id').references(() => tenants.id),
    origem: text('origem').notNull(),
    criadoEm: timestamp('criado_em', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('admin_actions_acao_valida', sql`${t.acao} in ('reiniciar_2fa', 'codigo_2fa_recusado', 'liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'pausar_ia_nutri', 'retomar_ia_nutri', 'definir_assinatura', 'ligar_cobranca', 'ligar_bloqueio', 'desligar_bloqueio', 'configurar_nota_fiscal', 'definir_consultorios_teste')`),
    check(
      'admin_actions_alvo_coerente',
      sql`((${t.acao} = 'reiniciar_2fa') = (${t.alvoUserId} is not null and ${t.alvoPapel} is not null))
          and ((${t.acao} in ('liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'definir_assinatura')) = (${t.alvoTenantId} is not null))
          and ((${t.acao} in ('liberar_ia', 'bloquear_ia', 'ajustar_cota_ia', 'ajustar_cota_ia_nutri', 'pausar_ia_nutri', 'retomar_ia_nutri', 'definir_assinatura', 'ligar_cobranca', 'ligar_bloqueio', 'desligar_bloqueio', 'configurar_nota_fiscal', 'definir_consultorios_teste')) <= (${t.alvoUserId} is null and ${t.alvoPapel} is null))`,
    ),
    check('admin_actions_origem_valida', sql`${t.origem} in ('admin', 'cli')`),
    check('admin_actions_autor_coerente', sql`(${t.origem} = 'cli') = (${t.adminUserId} is null)`),
  ],
);
