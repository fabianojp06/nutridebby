import { PgBoss, type JobWithMetadata } from 'pg-boss';
import { closeDb, getDb } from '@/db/client';
import { processEmailJob } from '@/email/job';
import { enqueueEmail } from '@/email/queue';
import { transportFromEnv } from '@/email/transport';
import type { EmailJobData } from '@/email/types';
import { getWorkerEnv, type WorkerEnv } from '@/env';
import { useBoss } from '@/jobs/boss';
import { ensureQueues, FILAS_DO_PDF_DO_PLANO } from '@/jobs/queues';
import { FILAS_DA_DIGITALIZADA, FILAS_DO_PDF_DO_DOCUMENTO } from '@/jobs/queues';
import { encryptionKey, openSecret } from '@/lib/crypto';
import { camposDoErro, logger } from '@/lib/logger';
import { encerrarSentry, iniciarSentry } from '@/lib/sentry';
import { limparPedidosPublicos } from '@/modules/agenda/agendamento-publico';
import { limparLimites } from '@/modules/agenda/limite-ip';
import { chaveDosLinks } from '@/modules/agenda/link-consulta';
import { montarPdfDigitalizado } from '@/modules/documentos/digitalizada-job';
import { expirarPdfsDeDocumentoPendentes, gerarPdfDoDocumento, limparArquivosOrfaosDeDocumentos } from '@/modules/documentos/documento-pdf-job';
import { limparCodigosDeDocumentoVencidos } from '@/modules/documentos/link-documento';
import { processarJobAssistente } from '@/modules/ia/assistente-job';
import { processarRetiradaIa, type DadosRetiradaIa } from '@/modules/ia/autorizacao-retirada-job';
import { expirarTarefasIA, processarTarefaIA, type DadosJobIA } from '@/modules/ia/leitura-job';
import { expirarGeracoesIA, type DadosJobAssistente } from '@/modules/ia/modelos-job';
import { configIA } from '@/modules/ia/modo';
import { processarPerguntaIaNutri, type DadosJobIaPaciente } from '@/modules/ia/nutri-paciente/job';
import { processarRevogacaoIaNutri, type DadosRevogacaoIaNutri } from '@/modules/ia/nutri-paciente/revogacao-job';
import { expurgarIaNutri } from '@/modules/ia/nutri-paciente/retencao';
import { avisarRiscoIaNutri } from '@/modules/ia/nutri-paciente/risco-job';
import { expirarPerguntasIaNutri } from '@/modules/ia/nutri-paciente/varredura';
import { provedorIADoAmbiente } from '@/modules/ia/provedor-do-ambiente';
import { processarLembretes, type DepsLembretes } from '@/modules/lembretes/envio';
import { ignorarPendentesDoTenant, reagendarTenantReativado } from '@/modules/notificacoes/agendar';
import { processarNotificacoes, type DepsEnvio } from '@/modules/notificacoes/enviar';
import { pushDoAmbiente } from '@/modules/notificacoes/push';
import { provedorDoAmbiente } from '@/modules/notificacoes/whatsapp/ambiente';
import { FINALIDADE_EVENTO, processarEventoWhatsapp, type EventoWhatsapp } from '@/modules/notificacoes/whatsapp/webhook';
import {
  expirarExportacao,
  expirarExportacoesVencidas,
  gerarExportacao,
} from '@/modules/pacientes/exportacao-job';
import { processarEnvio, type DadosEnvio } from '@/modules/pacientes/exames-enviados-job';
import { limparEnvio, varrerEnvios } from '@/modules/pacientes/exames-enviados-varredura';
import { anonimizarVencidos, concluirExclusaoAtendida, type DadosExclusaoAtendida } from '@/modules/pacientes/lgpd';
import { limparTmpOrfaos } from '@/modules/plataforma/armazenamento';
import {
  avisarAdmins,
  statfsDoDiretorio,
  verificarBackups,
  verificarDisco,
} from '@/modules/plataforma/monitoramento';
import { tenantEmUso, tenantIsActive } from '@/modules/plataforma/tenant-status';
import { expirarPdfsPendentes, gerarPdfDoPlano, refazerPdfsDePlano, type DadosJobPdf } from '@/modules/plano-alimentar/plano-pdf-job';
import { limparAcessosAntigos } from '@/modules/portal/acesso';
import { converterFotoDoDiario, expirarFotosPendentes, type DadosFotoDiario } from '@/modules/portal/diario-foto-job';
import { credenciaisDoGoogle } from '@/modules/google-agenda/ambiente';
import { enderecosGoogle } from '@/modules/google-agenda/constantes';
import { desconectarTenant } from '@/modules/google-agenda/desconectar-job';
import { sincronizarTenant, sincronizarTodos } from '@/modules/google-agenda/sincronizar';
import { processarQuestionariosAutomaticos } from '@/modules/questionarios/automatico-job';
import { processarPesquisasNps } from '@/modules/nps/envio-job';
import { expirarExportacoesCompletas } from '@/modules/assinatura/exportacao-completa-job';
import { registrarFilasDaAssinatura } from './assinatura';
import { registrarFilasDaCobranca } from './cobranca';
import { recordHeartbeat } from './heartbeat';
import { workSemDetalhe } from './sem-detalhe';
import { rodarComSinais } from './sinais';
import { esperarVersaoDoSchema, versaoAplicada, versaoEsperada } from './versao-schema';
import { urlDoApp } from '@/lib/url-do-app';
import { converterAnexo, type DadosChatAnexo } from '@/modules/mensagens/anexo-job';
import { varrerAnexosDoChat } from '@/modules/mensagens/varredura';
import { gerarRelatorioComposicao } from '@/modules/pacientes/relatorio-composicao-job';
import type { DadosDoJobRelatorio } from '@/modules/pacientes/relatorio-composicao-pedido';
import { gerarLamina } from '@/modules/conteudo/lamina-job';
import type { DadosDoJobLamina } from '@/modules/conteudo/lamina-pedido';
import { expirarFormulariosPendentes, gerarFormularioPdf, limparFormulariosOrfaos, type DadosJobFormulario } from '@/modules/formularios/formulario-pdf-job';

export async function startWorker(env: WorkerEnv, sinal?: AbortSignal): Promise<() => Promise<void>> {
  iniciarSentry({ dsn: env.SENTRY_DSN, ambiente: env.SENTRY_ENVIRONMENT ?? 'producao', papel: 'worker' });
  // P09-02 (a) / spec §9.7: o deploy sobe app e worker juntos e as migrations rodam no boot do app. Nenhum consumidor nem
  // agendamento antes de o banco ter a última migration deste código (espera até PRAZO_SCHEMA_MS; depois sai com erro).
  // O sinal de encerramento corta a espera (code review do PR #22, item 4: rodarComSinais).
  await esperarVersaoDoSchema({ esperada: versaoEsperada(), aplicada: () => versaoAplicada(getDb()), sinal });
  // createSchema: false — ver Plano 01, Tarefa 10 (o schema pgboss é do role da aplicação)
  const boss = new PgBoss({
    connectionString: env.DATABASE_URL,
    schema: 'pgboss',
    createSchema: false,
  });
  boss.on('error', (err) => logger.error(camposDoErro(err), 'pg-boss erro')); // regra 3: nunca o erro cru
  await boss.start();
  await ensureQueues(boss);
  // eslint-disable-next-line react-hooks/rules-of-hooks -- não é hook do React: registra a instância do pg-boss
  useBoss(boss); // envios feitos dentro do worker usam esta instância
  // RNF-11 / regra 3: todo job registra por aqui — o erro relançado ao pg-boss (output do job) leva só a fila e o código
  const work = workSemDetalhe(boss);

  await boss.schedule('heartbeat', '* * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('heartbeat', async () => {
    await recordHeartbeat(getDb());
  });

  const transport = transportFromEnv(env);
  await work('email', { includeMetadata: true }, async ([job]: JobWithMetadata<EmailJobData>[]) => {
    await processEmailJob(job.data, job.id, {
      transport,
      from: env.EMAIL_FROM,
      // Global Constraints (E2-05): o e-mail decide só pelo status — os avisos do ciclo e do DPA saem em só exportar e encerrada
      tenantAtivo: (tenantId) => tenantIsActive(getDb(), tenantId),
    });
  });

  // RN-05 / D6: motor de lembretes. Cron de 1 min para todos os tenants; `{ tenantId }` = envio imediato de um tenant
  const depsEnvio: DepsEnvio = {
    db: getDb(),
    agora: () => new Date(),
    appUrl: env.APP_URL,
    chaveLinks: chaveDosLinks(encryptionKey()),
    email: { transport, from: env.EMAIL_FROM },
    whatsapp: provedorDoAmbiente(env),
    push: pushDoAmbiente(env), // INT-03 / D19: web-push só aqui no worker (R1)
  };
  logger.info({ whatsapp: depsEnvio.whatsapp?.nome ?? 'desligado' }, 'canal de WhatsApp'); // só o modo: nunca URL nem chave
  logger.info({ push: depsEnvio.push ? 'ligado' : 'desligado' }, 'canal de push'); // nunca as chaves do VAPID
  // D16 (fila serial): um job de `notificacoes` por vez neste worker (padrão do boss.work: localConcurrency 1)
  await boss.schedule('notificacoes', '* * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work<{ tenantId?: string }>('notificacoes', async ([job]) => {
    await processarNotificacoes(depsEnvio, { tenantId: job.data?.tenantId });
  });
  // Plano 17 (§5.2, §5.5): lembretes de rotina por push (água, refeições, diário, suplemento, livre), um job por vez; sem
  // VAPID, nada sai. O mesmo provedor de push do motor de notificações
  const depsLembretes: DepsLembretes = { db: getDb(), agora: () => new Date(), appUrl: env.APP_URL, push: depsEnvio.push };
  await boss.schedule('lembretes-rotina', '* * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('lembretes-rotina', async () => {
    await processarLembretes(depsLembretes);
  });
  // US-004: o admin suspende/reativa e só enfileira; aqui o worker troca os lembretes dentro do withTenant
  await work<{ tenantId: string; evento: 'suspenso' | 'reativado' }>('agenda-tenant', async ([job]) => {
    if (job.data.evento === 'suspenso') await ignorarPendentesDoTenant(getDb(), job.data.tenantId, new Date());
    else await reagendarTenantReativado(getDb(), job.data.tenantId, new Date());
  });

  // INT-01/D5: eventos do webhook do WhatsApp (conexão, status de entrega, resposta "1"/"2"), já reduzidos e cifrados pela rota
  // (revisão 1 da T12: ERROR antes de o envio gravar o id volta para a fila; na última tentativa, desiste em silêncio)
  await work('whatsapp-evento', { includeMetadata: true }, async ([job]: JobWithMetadata<{ selado: string }>[]) => {
    const ev = JSON.parse(openSecret(job.data.selado, FINALIDADE_EVENTO)) as EventoWhatsapp;
    await processarEventoWhatsapp(ev, { db: getDb(), appUrl: env.APP_URL, ultimaTentativa: job.retryCount >= job.retryLimit });
  });

  // RN-16 / LGPD (minimização): pedidos da página pública (contato e código) somem em 24 h; contadores de limite, em 1 dia
  await boss.schedule('agenda-limpeza', '30 4 * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('agenda-limpeza', async () => {
    const pedidos = await limparPedidosPublicos(getDb(), new Date());
    const limites = await limparLimites(getDb(), new Date());
    const acessos = await limparAcessosAntigos(getDb(), new Date()); // D13: retenção dos acessos ao portal
    const codigos = await limparCodigosDeDocumentoVencidos(getDb(), new Date()); // RN-158 / §10: códigos do link do documento
    logger.info({ pedidos, limites, acessos, codigos }, 'limpeza da agenda pública');
  });

  const painelUrl = urlDoApp(env.APP_URL, '/admin');
  // F5: todos os e-mails de um alerta numa só transação (com a instância do worker)
  const paraAdmins = (
    montar: (para: string) => Parameters<typeof enqueueEmail>[0],
    aposEnfileirar?: Parameters<typeof avisarAdmins>[3],
  ) => avisarAdmins(getDb(), montar, (msg, tx) => enqueueEmail(msg, { tx, boss }), aposEnfileirar);
  // RNF-05: o backup roda no host às 03h; às 07h o worker confere se ele aconteceu
  await boss.schedule('monitor-backup', '0 7 * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('monitor-backup', async () => {
    await verificarBackups({
      db: getDb(),
      now: new Date(),
      avisar: (detalhe) =>
        paraAdmins((para) => ({ tipo: 'alerta_backup', para, detalhe, painelUrl })),
    });
  });
  // RNF-13: disco da VPS (o volume /data está no disco do host)
  await boss.schedule('monitor-disco', '0 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('monitor-disco', async () => {
    await verificarDisco({
      db: getDb(),
      now: new Date(),
      statfs: () => statfsDoDiretorio(env.DATA_DIR),
      avisar: (percentual, marcar) =>
        paraAdmins((para) => ({ tipo: 'alerta_disco', para, percentual, painelUrl }), marcar),
    });
  });

  // US-018: fim do prazo de guarda — anonimiza os bloqueados vencidos e apaga os anexos
  await boss.schedule('retencao-lgpd', '0 4 * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('retencao-lgpd', async () => {
    // Uma etapa com erro não impede a outra; o erro volta ao pg-boss (nova tentativa) depois das duas
    try {
      const r = await anonimizarVencidos(getDb(), new Date(), { dataDir: env.DATA_DIR });
      logger.info({ anonimizados: r.anonimizados }, 'retenção LGPD concluída');
    } finally {
      try {
        const x = await expirarExportacoesVencidas(getDb(), new Date(), { dataDir: env.DATA_DIR });
        logger.info({ expiradas: x.expiradas }, 'exportações vencidas apagadas');
      } finally {
        // E2-06: a exportação completa do consultório some em 7 dias (a pasta inteira); a pendente perdida vira "falhou"
        const c = await expirarExportacoesCompletas(getDb(), new Date(), { dataDir: env.DATA_DIR });
        logger.info({ expiradas: c }, 'exportações completas vencidas apagadas');
      }
    }
  });

  // US-018: exportação do paciente (ZIP com JSON + PDF) e expiração do link em 24 h
  await work(
    'exportacao-paciente',
    { includeMetadata: true },
    async ([job]: JobWithMetadata<{ tenantId: string; exportId: string }>[]) => {
      await gerarExportacao(job.data, {
        db: getDb(),
        dataDir: env.DATA_DIR,
        appUrl: env.APP_URL,
        boss,
        ultimaTentativa: job.retryCount >= job.retryLimit,
      });
    },
  );
  await work<{ tenantId: string; exportId: string }>('expirar-exportacao', async ([job]) => {
    await expirarExportacao(job.data, { db: getDb(), dataDir: env.DATA_DIR });
  });
  // US-018 / F-13: fotos do diário apagadas e, só depois, o e-mail "pedido de exclusão atendido"
  await work('exclusao-atendida', { includeMetadata: true }, async ([job]: JobWithMetadata<DadosExclusaoAtendida>[]) => {
    await concluirExclusaoAtendida(job.data, { db: getDb(), dataDir: env.DATA_DIR, boss, ultimaTentativa: job.retryCount >= job.retryLimit });
  });

  // US-026: PDF do plano alimentar na publicação (≤ 30 s). R-244 (Plano 19): o app novo enfileira em `plano-pdf-2`, que
  // só este worker registra; `plano-pdf` continua consumida (jobs do app antigo na janela do deploy), com o mesmo handler
  const pdfDoPlano = async ([job]: JobWithMetadata<DadosJobPdf>[]) => {
    await gerarPdfDoPlano(job.data, {
      db: getDb(),
      dataDir: env.DATA_DIR,
      ultimaTentativa: job.retryCount >= job.retryLimit,
    });
  };
  for (const fila of FILAS_DO_PDF_DO_PLANO) await work(fila, { includeMetadata: true }, pdfDoPlano);
  // US-042 / RN-07: foto do diário convertida no worker (sharp + heic-decode)
  await work('diario-foto', { includeMetadata: true }, async ([job]: JobWithMetadata<DadosFotoDiario>[]) => {
    await converterFotoDoDiario(job.data, { db: getDb(), dataDir: env.DATA_DIR, ultimaTentativa: job.retryCount >= job.retryLimit });
  });
  await boss.schedule('expirar-diario-foto', '*/15 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('expirar-diario-foto', async () => {
    await expirarFotosPendentes({ db: getDb(), dataDir: env.DATA_DIR, boss }, new Date());
  });
  await boss.schedule('expirar-plano-pdf', '*/15 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('expirar-plano-pdf', async () => {
    await expirarPdfsPendentes(getDb(), new Date());
  });
  // BB-17: os PDFs antigos sem o selo de IA (marcados pela migration), aos poucos; sem nada a refazer, a rodada é só a leitura
  await boss.schedule('refazer-plano-pdf', '*/5 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('refazer-plano-pdf', async () => {
    await refazerPdfsDePlano(getDb(), { dataDir: env.DATA_DIR });
  });
  // Plano 10A (US-143): PDF preparado da receita; a cada 15 min, pendente esquecido (PDF ou digitalização) → falhou e PDF base/fotos órfãos apagados
  // Plano 22 (EP-D34): o app novo enfileira em `documento-pdf-2`, que só este worker registra; `documento-pdf` continua
  // consumida (jobs do app antigo na janela do deploy), com o mesmo handler
  const pdfDoDocumento = async ([job]: JobWithMetadata<{ tenantId: string; documentoId: string }>[]) => {
    await gerarPdfDoDocumento(job.data, { db: getDb(), dataDir: env.DATA_DIR, appUrl: env.APP_URL, ultimaTentativa: job.retryCount >= job.retryLimit });
  };
  for (const fila of FILAS_DO_PDF_DO_DOCUMENTO) await work(fila, { includeMetadata: true }, pdfDoDocumento);
  // RN-157 (D4): o PDF novo com as fotos da digitalizada, assinado como "digitalizada" (foto ilegível ou cota: falha já).
  // Plano 22 (EP-D34): `documento-digitalizado-2` (app novo) e `documento-digitalizado` (app antigo), o mesmo handler
  const pdfDaDigitalizada = async ([job]: JobWithMetadata<{ tenantId: string; documentoId: string; userId: string }>[]) => {
    await montarPdfDigitalizado(job.data, { db: getDb(), dataDir: env.DATA_DIR, appUrl: env.APP_URL, ultimaTentativa: job.retryCount >= job.retryLimit });
  };
  for (const fila of FILAS_DA_DIGITALIZADA) await work(fila, { includeMetadata: true }, pdfDaDigitalizada);
  await boss.schedule('expirar-documento-pdf', '*/15 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('expirar-documento-pdf', async () => {
    await expirarPdfsDeDocumentoPendentes(getDb(), new Date());
    await limparArquivosOrfaosDeDocumentos(getDb(), new Date(), env.DATA_DIR);
  });
  // Plano 11 (spec da IA §5.6): leitura de laudo. Um job por vez (padrão do boss.work). O modo e o modelo vêm do ambiente;
  // a chave só existe aqui (RNF-103). O log diz só o modo, nunca a chave. A fila expira em 300 s (T10), acima do pior caso
  // do handler (preparo + uma chamada de 120 s); se expirar mesmo assim, a execução antiga não passa do portão do envio.
  const ia = configIA(env);
  const { provedor: provedorIA } = provedorIADoAmbiente(env);
  // A-D27: o log diz a retenção em vigor ('zero', '30-dias' ou 'nenhuma' — sem ela, nada com dado de paciente sai)
  logger.info({ ia: ia.modo, provedor: provedorIA?.nome ?? 'nenhum', modelo: ia.modelo, chave: provedorIA ? 'presente' : 'ausente', retencao: ia.retencao ?? 'nenhuma' }, 'IA de laudos');
  await work('ia', { includeMetadata: true }, async ([job]: JobWithMetadata<DadosJobIA>[]) => {
    await processarTarefaIA(job.data, {
      db: getDb(), dataDir: env.DATA_DIR, modo: ia.modo, provedor: provedorIA, geo: ia.geo, tetoGlobalMicroUsd: ia.tetoGlobalMicroUsd,
      destino: ia.destino, retencao: ia.retencao,
      appUrl: env.APP_URL, ultimaTentativa: job.retryCount >= job.retryLimit,
      // pg-boss 12: o sinal é abortado quando o job expira (resolveWithinSeconds) ou no encerramento do worker
      abortado: () => job.signal.aborted,
    });
  });
  await boss.schedule('expirar-ia', '*/15 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('expirar-ia', async () => {
    const agora = new Date();
    // Plano 14B (D20, R9): as gerações de modelos na mesma varredura, mesmo se a das tarefas falhar
    try {
      await expirarTarefasIA(getDb(), agora, ia.destino, { dataDir: env.DATA_DIR });
    } finally {
      await expirarGeracoesIA(getDb(), agora);
    }
  });
  // Plano 14A (RN-108): a retirada pelo paciente — o job nasce na transação da retirada (app ou link)
  await work<DadosRetiradaIa>('ia-retirada', async ([job]) => {
    await processarRetiradaIa(job.data, { db: getDb(), destino: ia.destino });
  });
  // Plano 15 (RN-182, D30): a revogação da IA Nutri — o job nasce na transação da revogação (app ou ficha, DP-17)
  await work<DadosRevogacaoIaNutri>('ia-nutri-revogacao', async ([job]) => {
    await processarRevogacaoIaNutri(job.data, { db: getDb() });
  });
  // Plano 15 (D10, DP-6): o e-mail genérico de sinal de risco às nutricionistas — o job nasce na transação da pergunta com
  // risco (e no job ia-paciente quando o modelo classifica `risco`, T9); dentro da janela de 15 min, ele se adia
  await work<{ tenantId: string }>('ia-nutri-risco', async ([job]) => {
    await avisarRiscoIaNutri(job.data, { db: getDb(), appUrl: env.APP_URL, boss });
  });
  // Plano 14B (D3): a fila do resumo, do rascunho e dos modelos sugeridos — o mesmo provedor; o modelo é o do assistente
  // (A-D3). Um job por vez (padrão do boss.work); expira em 900 s, acima do prazo do laço (12 min)
  // Plano 15: o modelo da IA Nutri do paciente e a segunda barreira (só nomes de modelo e o booleano)
  logger.info({ modeloAssistente: ia.modeloAssistente, modeloPaciente: ia.modeloPaciente, nutriDesligada: ia.nutriDesligada }, 'IA Nutri');
  await work('ia-assistente', { includeMetadata: true }, async ([job]: JobWithMetadata<DadosJobAssistente>[]) => {
    await processarJobAssistente(job.data, {
      db: getDb(), modo: ia.modo, provedor: provedorIA, geo: ia.geo, tetoGlobalMicroUsd: ia.tetoGlobalMicroUsd, destino: ia.destino, retencao: ia.retencao,
      modeloAssistente: ia.modeloAssistente, tetoRascunhoMicroUsd: ia.tetoRascunhoMicroUsd,
      appUrl: env.APP_URL, ultimaTentativa: job.retryCount >= job.retryLimit, abortado: () => job.signal.aborted,
    });
  });
  // Plano 15 (§4.2, RN-180): a IA Nutri do paciente — fila própria, duas por vez (uma pergunta não espera atrás de um
  // laudo); o modelo é o do paciente (D5). A varredura de minuto em minuto é a rede de segurança (presa → falhou)
  await work('ia-paciente', { includeMetadata: true, localConcurrency: 2 }, async ([job]: JobWithMetadata<DadosJobIaPaciente>[]) => {
    await processarPerguntaIaNutri(job.data, {
      db: getDb(), modo: ia.modo, provedor: provedorIA, geo: ia.geo, tetoGlobalMicroUsd: ia.tetoGlobalMicroUsd, destino: ia.destino, retencao: ia.retencao,
      modeloPaciente: ia.modeloPaciente, nutriDesligada: ia.nutriDesligada, appUrl: env.APP_URL, ultimaTentativa: job.retryCount >= job.retryLimit,
      abortado: () => job.signal.aborted, boss,
    });
  });
  await boss.schedule('expirar-ia-paciente', '* * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('expirar-ia-paciente', async () => {
    await expirarPerguntasIaNutri(getDb(), new Date());
  });
  // Plano 15 (RN-181, D22, DP-10): a retenção das conversas da IA Nutri — depois da anonimização das 04:00 (retencao-lgpd)
  await boss.schedule('ia-nutri-retencao', '15 4 * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('ia-nutri-retencao', async () => {
    await expurgarIaNutri(getDb(), new Date(), env.APP_URL);
  });
  // Plano 12 (RN-163, D23 = a): envio de exame do paciente — fotos convertidas, PDF rasterizado num processo filho (sem
  // ambiente, teto de memória vigiado), PDF limpo, páginas e o aviso agrupado. Um por vez (padrão do boss.work, RNF-162).
  await work('exame-envio', { includeMetadata: true }, async ([job]: JobWithMetadata<DadosEnvio>[]) => {
    await processarEnvio(job.data, { db: getDb(), dataDir: env.DATA_DIR, appUrl: env.APP_URL, ultimaTentativa: job.retryCount >= job.retryLimit });
  });
  // RN-166: cancelamento pelo paciente — o worker apaga o PDF limpo e as páginas
  await work<DadosEnvio>('exame-envio-limpar', async ([job]) => {
    await limparEnvio(job.data, { db: getDb(), dataDir: env.DATA_DIR });
  });
  // RN-163/RN-167: interrompidos → falhou, 90 dias → expirado (push neutro) e sobras de arquivo, de 15 em 15 min
  await boss.schedule('expirar-exame-envio', '*/15 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('expirar-exame-envio', async () => {
    await varrerEnvios({ db: getDb(), dataDir: env.DATA_DIR, boss }, new Date());
  });
  await boss.schedule('limpar-tmp', '0 4 * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('limpar-tmp', async () => {
    const n = await limparTmpOrfaos(env.DATA_DIR, new Date());
    if (n) logger.info({ apagados: n }, 'arquivos .tmp órfãos removidos');
  });
  // Plano 25 (RN-454): a imagem anexada à conversa vira JPEG sem metadados e o original sai (um por vez)
  await work('chat-anexo', { includeMetadata: true }, async ([job]: JobWithMetadata<DadosChatAnexo>[]) => {
    await converterAnexo(job.data, { db: getDb(), dataDir: env.DATA_DIR, ultimaTentativa: job.retryCount >= job.retryLimit });
  });
  // Plano 25 (RN-474): a varredura dos anexos do chat, de 15 em 15 min
  await boss.schedule('expirar-chat-anexo', '*/15 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('expirar-chat-anexo', async () => {
    await varrerAnexosDoChat({ db: getDb(), dataDir: env.DATA_DIR, boss }, new Date());
  });
  // Plano 27 (RN-533 a RN-535, spec §4.8): o envio automático do questionário pré-consulta e a manutenção dos envios abertos
  // (remarcação, consulta movida, vencidos, consulta cancelada), em duas transações por tenant (QP-D52). Um job por vez
  await boss.schedule('questionarios-automaticos', '*/30 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('questionarios-automaticos', async () => {
    await processarQuestionariosAutomaticos(getDb(), new Date(), { appUrl: env.APP_URL });
  });
  // PD-135 (RN-NPS-02 a RN-NPS-04): a pesquisa de satisfação (NPS) — cria as do dia (das 9h às 20h no fuso de cada consultório,
  // com a pesquisa ligada) e expira as abertas vencidas, em duas transações por consultório. Um job por vez, de hora em hora
  await boss.schedule('nps-pesquisas', '7 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('nps-pesquisas', async () => {
    await processarPesquisasNps(getDb(), new Date());
  });
  // Entrega 2 (relatório de composição corporal): o PDF só da nutricionista. O resultado do job (estado e id do arquivo) é o
  // `output` que a tela lê; nada de dado de saúde nele
  await work('relatorio-composicao-pdf', { includeMetadata: true }, async ([job]: JobWithMetadata<DadosDoJobRelatorio>[]) => {
    return gerarRelatorioComposicao(job.data, { db: getDb(), dataDir: env.DATA_DIR, ultimaTentativa: job.retryCount >= job.retryLimit });
  });
  // Lâminas com a marca (PD-136, fase 1): a folha A4 anexada à orientação em rascunho. O resultado do job (só o estado) é o
  // `output` que a tela lê; o texto da lâmina não vai para log
  await work('lamina-pdf', { includeMetadata: true }, async ([job]: JobWithMetadata<DadosDoJobLamina>[]) => {
    return gerarLamina(job.data, { db: getDb(), dataDir: env.DATA_DIR, ultimaTentativa: job.retryCount >= job.retryLimit });
  });
  // Plano 29 (RN-623, TN-D40): PDF do formulário em branco (o job nasce na transação do pedido); a cada 15 min, pendente há
  // mais de 30 min → falhou, depois a limpeza (linha de modelo arquivado há 30 dias e PDF sem linha há 1 h, RN-627)
  await work('formulario-pdf', { includeMetadata: true }, async ([job]: JobWithMetadata<DadosJobFormulario>[]) => {
    await gerarFormularioPdf(job.data, { db: getDb(), dataDir: env.DATA_DIR, ultimaTentativa: job.retryCount >= job.retryLimit });
  });
  await boss.schedule('expirar-formulario-pdf', '*/15 * * * *', {}, { tz: 'America/Sao_Paulo' });
  await work('expirar-formulario-pdf', async () => {
    const agora = new Date();
    try {
      await expirarFormulariosPendentes(getDb(), agora);
    } finally {
      await limparFormulariosOrfaos(getDb(), agora, { dataDir: env.DATA_DIR });
    }
  });

  // Plano 29 (RN-616, RN-629, TN-D79): a varredura do Google Agenda de 2 em 2 min — só com as credenciais. Sem elas, tira o
  // agendamento (um `schedule` gravado antes continua no pg-boss) e os dois handlers saem sem chamar o Google
  const google = credenciaisDoGoogle(env);
  if (google) await boss.schedule('google-agenda-varredura', '*/2 * * * *', {}, { tz: 'America/Sao_Paulo' });
  else await boss.unschedule('google-agenda-varredura');
  await work('google-agenda-varredura', async () => {
    if (!google) return;
    await sincronizarTodos(getDb(), new Date(), { boss });
  });
  // um consultório por job (singletonKey = tenantId): o retorno do OAuth, o "Enviar agora" e a varredura enfileiram
  await work('google-agenda', { includeMetadata: true }, async ([job]: JobWithMetadata<{ tenantId: string }>[]) => {
    if (!google) return;
    const { tenantId } = job.data;
    if (!(await tenantEmUso(getDb(), tenantId))) return; // RN-630: consultório suspenso não envia; E2-05: nem o fora de uso
    await sincronizarTenant(getDb(), tenantId, new Date(), { enderecos: google.enderecos, clientId: google.clientId, clientSecret: google.clientSecret, appUrl: env.APP_URL });
  });
  // RN-620, RN-630 (T10a): a desconexão roda com o consultório suspenso e, sem credenciais, só apaga o que é do banco
  await work('google-agenda-desconectar', { includeMetadata: true }, async ([job]: JobWithMetadata<{ tenantId: string }>[]) => {
    const r = await desconectarTenant(job.data, {
      db: getDb(),
      enderecos: google?.enderecos ?? enderecosGoogle(env.GOOGLE_BASE_TESTE),
      credenciais: google ? { clientId: google.clientId, clientSecret: google.clientSecret } : null,
      ultimaTentativa: job.retryCount >= job.retryLimit,
    });
    if (r === 'tentar_de_novo') throw new Error('google-agenda-desconectar: tentar de novo'); // o pg-boss repete (2 vezes)
  });

  // Planos e Cobrança, Entrega 2: o motor da assinatura (08:00) e o resumo aos admins (08:30), em src/worker/assinatura.ts
  await registrarFilasDaAssinatura(boss, { getDb, appUrl: env.APP_URL, paraAdmins: (montar) => paraAdmins(montar), dataDir: env.DATA_DIR });
  // Planos e Cobrança, Entrega 3: os eventos do webhook do Asaas e os jobs da assinatura no Asaas, em src/worker/cobranca.ts
  await registrarFilasDaCobranca(boss, { getDb, env });

  await recordHeartbeat(getDb()); // batida imediata ao subir
  logger.info('worker iniciado');

  let parando: Promise<void> | undefined;
  // Idempotente: SIGTERM seguido de SIGINT não para o pg-boss duas vezes (item adiado do Plano 01)
  return () =>
    (parando ??= (async () => {
      await boss.stop({ graceful: true, timeout: 30_000 });
      await encerrarSentry();
      await closeDb();
    })());
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = getWorkerEnv(); // falha rápido se faltar configuração
  // item 4 do code review do PR #22: SIGTERM/SIGINT ouvidos antes da espera pelo schema (sinais.ts)
  await rodarComSinais({
    iniciar: (sinal) => startWorker(env, sinal),
    fechar: async () => {
      await encerrarSentry();
      await closeDb();
    },
  });
}
