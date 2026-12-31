import type { PgBoss, Queue } from 'pg-boss';

type QueueConfig = Omit<Queue, 'name' | 'partition' | 'policy' | 'deadLetter' | 'retryDelayMax' | 'heartbeatSeconds'>;

/**
 * Todas as filas do sistema e as opções delas. O código é a fonte da verdade: ensureQueues
 * cria o que falta e atualiza o que mudou (createQueue sozinho não altera fila existente).
 */
export const QUEUES = {
  heartbeat: { retryLimit: 0, expireInSeconds: 60 },
  // INT-02: 3 novas tentativas (1, 2, 4 min + jitter); concluídos somem em 1 dia (payload já é cifrado)
  email: { retryLimit: 3, retryDelay: 60, retryBackoff: true, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  // Tarefa 13: o worker confere o backup do host (07h) e o disco da VPS (de hora em hora)
  'monitor-backup': { retryLimit: 2, retryDelay: 300, expireInSeconds: 120 },
  'monitor-disco': { retryLimit: 0, expireInSeconds: 60 },
  // US-018: anonimização no fim do prazo de guarda (04h, depois do backup das 03h)
  'retencao-lgpd': { retryLimit: 2, retryDelay: 600, expireInSeconds: 900 },
  // US-018 / F-13: depois do atendimento da exclusão, apaga as fotos do diário e só então avisa o paciente por e-mail.
  // Payload { tenantId, patientId }. 5 novas tentativas (1, 2, 4, 8, 16 min + sorteio); na última, o aviso sai assim mesmo
  'exclusao-atendida': { retryLimit: 5, retryDelay: 60, retryBackoff: true, expireInSeconds: 300, deleteAfterSeconds: 86_400 },
  // US-018: ZIP da exportação (PDF no worker) e remoção do arquivo 24 h depois
  'exportacao-paciente': { retryLimit: 2, retryDelay: 60, retryBackoff: true, expireInSeconds: 300, deleteAfterSeconds: 86_400 },
  'expirar-exportacao': { retryLimit: 3, retryDelay: 300, expireInSeconds: 120 },
  /** US-026: PDF do plano gerado pelo worker na publicação (≤ 30 s). Payload { tenantId, planId }. */
  'plano-pdf': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  /**
   * Plano 19 (R-244): a mesma geração, numa fila que só o worker novo registra. O worker antigo, de pé até o novo subir
   * (e na volta atrás), geraria para um plano publicado no app novo um PDF sem dias nem texto livre, marcado `pronto`
   * até a próxima publicação. O app novo enfileira só aqui; o worker novo consome as duas (`FILAS_DO_PDF_DO_PLANO`).
   */
  'plano-pdf-2': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // US-042 / RN-07: foto do diário convertida (JPEG ≤ 1600 px, sem EXIF/GPS) e original apagado. Payload { tenantId, entryId }.
  'diario-foto': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // US-042: foto parada há mais de 30 min sem job vivo (worker caiu na última tentativa, banco fora) → "falhou" e o original
  // (EXIF/GPS) sai do disco e da cota; "pronta" que ainda aponta para o original → só o apaga. De 15 em 15 min.
  'expirar-diario-foto': { retryLimit: 1, retryDelay: 60, expireInSeconds: 300 },
  // US-026: pendente esquecido (worker caiu na última tentativa, job expirado) vira "falhou" para o painel oferecer nova tentativa
  'expirar-plano-pdf': { retryLimit: 1, retryDelay: 60, expireInSeconds: 120 },
  // BB-17: refaz os PDFs de plano gerados sem o selo de IA, até 20 por rodada, a cada 5 min. O estado fica no banco
  // (meal_plans.pdf_refazer), então não há retry do job.
  'refazer-plano-pdf': { retryLimit: 0, expireInSeconds: 600, deleteAfterSeconds: 3_600 },
  // Plano 03 (c): .tmp órfãos de salvarArquivo (queda no meio da gravação), todo dia às 04h
  'limpar-tmp': { retryLimit: 1, retryDelay: 600, expireInSeconds: 300 },
  // RN-05 / D6: varredura das notificações a cada minuto, e `{ tenantId }` para envio imediato. O estado fica no
  // banco (notifications), então não há retry do job: o que falhou volta como "pendente" com a próxima tentativa.
  notificacoes: { retryLimit: 0, expireInSeconds: 300, deleteAfterSeconds: 3_600 },
  // Plano 17 (§5.5): lembretes de rotina por push, a cada minuto. O estado fica no banco (lembretes_rotina_envios), então
  // não há retry: o slot que não saiu é pulado depois de 10 min. O pg-boss 12 relança o job expirado com o antigo ainda
  // rodando; o upsert condicional da marca garante que cada slot sai no máximo uma vez mesmo assim.
  'lembretes-rotina': { retryLimit: 0, expireInSeconds: 120, deleteAfterSeconds: 3_600 },
  // US-004: lembretes do tenant suspenso viram "ignorada"; na reativação, os das consultas futuras voltam
  'agenda-tenant': { retryLimit: 3, retryDelay: 60, retryBackoff: true, expireInSeconds: 300, deleteAfterSeconds: 86_400 },
  // RN-16 / LGPD: pedidos da página pública com mais de 24 h e contadores velhos (todo dia às 04:30)
  'agenda-limpeza': { retryLimit: 2, retryDelay: 600, expireInSeconds: 300 },
  // INT-01/D5: eventos do webhook do WhatsApp (cifrados), processados em ordem de chegada; idempotentes (repetir não duplica).
  // As novas tentativas (backoff do pg-boss 12 com sorteio: 30–60 s, 60–120 s, 120–240 s; de 3,5 a 7 min ao todo) também
  // cobrem o ERROR que chega antes de o envio gravar o id da mensagem
  'whatsapp-evento': { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  // Plano 10A (US-143): PDF preparado da receita, com o código e o QR (≤ 30 s, RNF-140). Payload { tenantId, documentoId }
  'documento-pdf': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // Plano 10A (RN-157, D4): PDF montado com as fotos da digitalizada. Payload { tenantId, documentoId, userId }
  'documento-digitalizado': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 180, deleteAfterSeconds: 86_400 },
  /**
   * Plano 22 (EP-D34, R-375): as mesmas gerações, em filas que só o worker novo registra. O worker antigo, de pé até o
   * novo subir (e na volta atrás), desenharia uma solicitação de exames como receita (e o título da digitalizada sairia
   * `undefined`). O app novo enfileira só aqui; o worker novo consome as quatro (`FILAS_DO_PDF_DO_DOCUMENTO`,
   * `FILAS_DA_DIGITALIZADA`).
   */
  'documento-pdf-2': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  'documento-digitalizado-2': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 180, deleteAfterSeconds: 86_400 },
  // Plano 10A: PDF pendente há mais de 1 h → falhou; digitalização "recebendo"/"pendente" há mais de 1 h → falhou; PDF base e
  // fotos da digitalizada sem referência → apagados (de 15 em 15 min)
  'expirar-documento-pdf': { retryLimit: 1, retryDelay: 60, expireInSeconds: 300 },
  // Plano 11 (spec v0.3 §5.6, RN-105): leitura de laudo pela IA. Payload { tenantId, tarefaId } (nada de dado de saúde).
  // O handler decide: relança só o que pode repetir (antes do envio, 429/500/529) — backoff do pg-boss ≈ 30–60 s e 60–120 s.
  // expireInSeconds 300: acima do pior caso do handler (preparo de um PDF de 20 MB + uma chamada de 120 s). O pg-boss 12
  // relança o job expirado com o handler antigo ainda rodando; o portão do envio (T11) garante que o laudo sai uma vez só.
  ia: { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 300, deleteAfterSeconds: 86_400 },
  // Plano 11: processando há mais de 15 min / na fila há mais de 30 min → falhou (interrompida); pronta vencida → expirada (15 em 15 min)
  'expirar-ia': { retryLimit: 1, retryDelay: 60, expireInSeconds: 300 },
  // Plano 14A (RN-108, D14): a retirada da autorização pelo paciente (app ou link) — cancela a fila e esvazia as sugestões no
  // contexto worker (a sessão de paciente não alcança ia_tarefas). Payload { tenantId, patientId, retiradaId } (só ids).
  'ia-retirada': { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // Plano 15 (RN-182, D30): a revogação da IA Nutri pelo paciente (ou pela nutricionista a pedido dele, DP-17) — o estorno das
  // reservas no contexto worker (a sessão de paciente não alcança ia_uso). Payload { tenantId, patientId, revogacaoId } (só ids).
  'ia-nutri-revogacao': { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // Plano 15 (§4.2, RN-180, DP-9): a pergunta do paciente à IA Nutri. Payload { tenantId, mensagemId } (só ids). Uma nova
  // tentativa em 5 s só antes do envio; 120 s acima do pior caso (reserva + contexto + chamada de 45 s + gravação). O
  // handler é o processarPerguntaIaNutri (job.ts), duas por vez no worker (localConcurrency: 2).
  'ia-paciente': { retryLimit: 1, retryDelay: 5, retryBackoff: false, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // Plano 15 (RN-180, DP-10): de minuto em minuto — a expirar-ia de 15 min não serve para quem espera na tela. Pergunta
  // presa há mais de 3 min → falhou (interrompida) e a conciliação das reservas de ia_uso
  'expirar-ia-paciente': { retryLimit: 0, expireInSeconds: 50 },
  // D10 / DP-6: o e-mail de sinal de risco às nutricionistas (no máximo 1 a cada 15 min por tenant; dentro da janela, um job
  // adiado por tenant, com singletonKey = tenant e a consulta de pendentes, R7). Payload { tenantId }.
  'ia-nutri-risco': { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 60, deleteAfterSeconds: 86_400 },
  // Plano 15 (RN-181, D22): retenção das conversas da IA Nutri, todo dia às 04:15 (180 dias; o aviso mínimo da D22; o e-mail
  // aos admins do risco não aberto há mais de 72 h, uma vez por dia)
  'ia-nutri-retencao': { retryLimit: 2, retryDelay: 600, expireInSeconds: 600 },
  // Plano 14B (D3): resumo do histórico, rascunho de plano e pacote de modelos sugeridos. Payload { tenantId, tarefaId } ou
  // { tenantId, geracaoId } (só ids). O laço de ferramentas tem prazo de 12 min (PRAZO_LACO_MS); 900 s fica acima dele e
  // abaixo dos 15 min da varredura. Só a 1ª volta repete (D4); as seguintes terminam sem repetir.
  'ia-assistente': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 900, deleteAfterSeconds: 86_400 },
  // Plano 12 (RN-163, D23 = a): o envio de exame do paciente — fotos convertidas e PDF rasterizado num processo filho, PDF
  // limpo, páginas e aviso. Payload { tenantId, envioId } (nada de dado de saúde). Um por vez (padrão do boss.work, RNF-162);
  // 300 s acima do pior caso (rasterização de até 120 s + gravações); na última tentativa, "falhou" (o handler decide).
  'exame-envio': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 300, deleteAfterSeconds: 86_400 },
  // RN-166: o paciente cancelou; o worker apaga o PDF limpo e as páginas (a sessão de paciente não apaga stored_files)
  'exame-envio-limpar': { retryLimit: 3, retryDelay: 60, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // RN-163/RN-167: processando parado > 30 min sem job vivo → falhou; recebido há 90 dias → expirado; sobras de arquivo (15 em 15 min)
  'expirar-exame-envio': { retryLimit: 1, retryDelay: 60, expireInSeconds: 300 },
  // Plano 25 (RN-454, RNF-446): a imagem anexada à conversa vira JPEG sem metadados (lado maior 1.600 px, 40 MP no máximo) e
  // o original sai. Payload { tenantId, mensagemId } (só ids). Um por vez (padrão do boss.work); molde `diario-foto`
  'chat-anexo': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // Plano 25 (RN-474): anexo em processamento há mais de 1 h → falhou; original que sobrou → apagado; arquivo chat_* sem
  // mensagem há mais de 1 h → apagado (de 15 em 15 min)
  'expirar-chat-anexo': { retryLimit: 1, retryDelay: 60, expireInSeconds: 300 },
  // Plano 27 (RN-533 a RN-535, QP-D52): de 30 em 30 min, cria os envios automáticos do questionário pré-consulta e expira,
  // cancela, remarca e realinha os abertos. Uma nova tentativa só; a rodada seguinte retoma o que faltou
  'questionarios-automaticos': { retryLimit: 1, retryDelay: 60, expireInSeconds: 300 },
  // PD-135 (RN-NPS-02 a RN-NPS-04): de hora em hora, cria as pesquisas de satisfação (das 9h às 20h no fuso de cada
  // consultório) e expira as abertas vencidas. Uma nova tentativa só; a rodada seguinte retoma o que faltou
  'nps-pesquisas': { retryLimit: 1, retryDelay: 60, expireInSeconds: 300 },
  // Entrega 2 do relatório de composição corporal (14/12/2026): PDF só da nutricionista, gerado no worker. Payload
  // { tenantId, patientId, avaliacaoId, incluirGordura, orientacao }. O estado da tela é o do job (sem tabela, sem migration): os
  // concluídos ficam 3 dias (o `output` leva o id do arquivo; a rede `apagarLaudosSemDono` apaga o PDF com mais de 7 dias)
  'relatorio-composicao-pdf': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 259_200 },
  // Lâminas com a marca (PD-136, fase 1): a folha A4 em PDF, gerada no worker e anexada à orientação em rascunho. Payload
  // { tenantId, contentId, lamina } (o texto digitado da lâmina: material genérico, sem dado de paciente; nunca vai a log). O
  // estado da tela é o do job (sem tabela, sem migration): os concluídos ficam 1 dia
  'lamina-pdf': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // Plano 29 (RN-623, TN-D40): PDF do formulário em branco (anamnese, avaliação física). Payload { tenantId, formularioId }
  'formulario-pdf': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // RN-623/RN-627: pendente há mais de 30 min → falhou; linha de modelo arquivado há 30 dias e PDF sem linha há 1 h → apagados (15 em 15 min)
  'expirar-formulario-pdf': { retryLimit: 0, expireInSeconds: 300 },
  // Plano 29 (RN-616, TN-D79): a cada 2 min, enfileira `google-agenda` por consultório com a conexão `ativa` (sem credenciais do
  // Google o worker tira o agendamento). Sem nova tentativa: a próxima rodada retoma
  'google-agenda-varredura': { retryLimit: 0, expireInSeconds: 120 },
  // Plano 29 (RN-616): a varredura de um consultório (payload { tenantId }, singletonKey = tenantId; o retorno do OAuth, o
  // "Enviar agora" e a varredura enfileiram). Prazo de 120 s por rodada dentro dos 300 s
  'google-agenda': { retryLimit: 0, expireInSeconds: 300, deleteAfterSeconds: 3_600 },
  // Plano 29 (RN-620, TN-D44): apaga a agenda no Google, revoga o token e apaga a conexão (payload { tenantId }); 3 tentativas
  'google-agenda-desconectar': { retryLimit: 2, retryDelay: 60 },
  // Planos e Cobrança, Entrega 2 (E2-02, spec §12.4): o motor da assinatura, todo dia às 08:00 de Brasília. Idempotente (avisos
  // com chave única, uma transição por dia): a nova tentativa depois de uma queda no meio da varredura não repete nada
  'assinaturas-motor': { retryLimit: 2, retryDelay: 600, expireInSeconds: 1800 },
  // E2-04: o resumo diário aos admins, às 08:30, num job próprio (uma falha do resumo nunca faz o motor rodar de novo); o
  // resumo sai do que o motor gravou (`assinatura_historico`) e uma vez por dia (`assinatura_resumos`)
  'assinaturas-resumo': { retryLimit: 3, retryDelay: 600, expireInSeconds: 900 },
  // E2-06: a exportação completa do consultório (todos os pacientes, a agenda e o financeiro), pedida pela nutricionista.
  // Payload só com ids; o handler vem na Task 7
  'exportacao-consultorio': { retryLimit: 2, retryDelay: 300, expireInSeconds: 3600, deleteAfterSeconds: 86_400 },
  // Planos e Cobrança, Entrega 3 (E3-02, Decisão 8): o evento do webhook do Asaas. Payload só `{ eventoId }`; o job relê a
  // cobrança no Asaas (a verdade) e aplica. Idempotente (`asaas_eventos.processado_em` e a transição condicional da
  // cobrança): 5 novas tentativas (1, 2, 4, 8, 16 min + sorteio) cobrem o Asaas fora do ar
  'asaas-evento': { retryLimit: 5, retryDelay: 60, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // E3: a nota fiscal da cobrança paga (`{ tenantId, cobrancaId }`; o handler vem na Task 9), o valor novo da assinatura do
  // cartão depois da diferença (`{ tenantId }`) e o cancelamento de uma assinatura do Asaas (`{ tenantId, assinaturaId }`)
  'asaas-nota': { retryLimit: 3, retryDelay: 300, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  'asaas-assinatura-valor': { retryLimit: 3, retryDelay: 300, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  'asaas-assinatura-cancelar': { retryLimit: 3, retryDelay: 300, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 },
  // E3: a renovação (gera a cobrança 10 dias antes do fim) e a conciliação diária com o Asaas; os agendamentos e os handlers
  // vêm nas Tasks 6 e 10 (sem o Asaas configurado, o worker os desagenda)
  'cobranca-renovacao': { retryLimit: 2, retryDelay: 600, expireInSeconds: 1800 },
  'cobranca-conciliacao': { retryLimit: 1, retryDelay: 300, expireInSeconds: 1500 },
} satisfies Record<string, QueueConfig>;

export type QueueName = keyof typeof QUEUES;

/** Plano 22 (EP-D34): onde o preparo e "Gerar o PDF de novo" enfileiram o PDF preparado do documento. */
export const FILA_DO_PDF_DO_DOCUMENTO = 'documento-pdf-2' satisfies QueueName;
/** EP-D34: o worker novo consome as duas com o mesmo handler (`documento-pdf`: jobs do app antigo na janela do deploy). */
export const FILAS_DO_PDF_DO_DOCUMENTO = ['documento-pdf', FILA_DO_PDF_DO_DOCUMENTO] as const satisfies readonly QueueName[];
/** EP-D34: onde o envio das fotos da digitalizada enfileira a montagem do PDF assinado. */
export const FILA_DA_DIGITALIZADA = 'documento-digitalizado-2' satisfies QueueName;
/** EP-D34: o worker novo consome as duas com o mesmo handler (`documento-digitalizado`: jobs do app antigo). */
export const FILAS_DA_DIGITALIZADA = ['documento-digitalizado', FILA_DA_DIGITALIZADA] as const satisfies readonly QueueName[];
/** R-244: onde a publicação e "Gerar o PDF de novo" enfileiram o PDF do plano. */
export const FILA_DO_PDF_DO_PLANO = 'plano-pdf-2' satisfies QueueName;
/** R-244: o worker novo consome as duas com o mesmo handler (`plano-pdf`: jobs do app antigo na janela do deploy). */
export const FILAS_DO_PDF_DO_PLANO = ['plano-pdf', FILA_DO_PDF_DO_PLANO] as const satisfies readonly QueueName[];

export async function ensureQueues(boss: PgBoss): Promise<void> {
  for (const [name, options] of Object.entries(QUEUES)) {
    await boss.createQueue(name, options);
    await boss.updateQueue(name, options);
  }
}

/** Entrega 2 do relatório de composição: onde "Gerar relatório em PDF" enfileira. */
export const FILA_DO_RELATORIO_DE_COMPOSICAO = 'relatorio-composicao-pdf' satisfies QueueName;

/** Lâminas com a marca (PD-136): onde "Gerar lâmina em PDF" enfileira. */
export const FILA_DA_LAMINA = 'lamina-pdf' satisfies QueueName;
