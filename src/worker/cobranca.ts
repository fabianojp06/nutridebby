import { eq } from 'drizzle-orm';
import type { JobWithMetadata, PgBoss } from 'pg-boss';
import type { Db } from '@/db/client';
import { tenants } from '@/db/schema';
import { emProducao, type WorkerEnv } from '@/env';
import type { QueueName } from '@/jobs/queues';
import { logger } from '@/lib/logger';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { criarClienteAsaas, ErroAsaas } from '@/modules/cobranca/asaas/cliente';
import { configDoAsaas } from '@/modules/cobranca/asaas/config';
import { rodarConciliacao } from '@/modules/cobranca/conciliacao';
import { processarEventoAsaas } from '@/modules/cobranca/eventos-job';
import { agendarNotaDaCobranca } from '@/modules/cobranca/nota-fiscal';
import { precoDoCiclo } from '@/modules/cobranca/regras/periodo';
import { rodarRenovacoes } from '@/modules/cobranca/renovacao';
import { PLANOS, type Plano } from '@/modules/planos/catalogo';
import { gravarAssinaturaAsaas } from '@/modules/plataforma/assinatura-asaas';
import { workSemDetalhe } from './sem-detalhe';

/** Planos e Cobrança, Entrega 3: as filas da cobrança (declaradas em `QUEUES`, `src/jobs/queues.ts`). */
export const FILA_DO_EVENTO_ASAAS = 'asaas-evento' satisfies QueueName;
export const FILA_DA_NOTA = 'asaas-nota' satisfies QueueName;
export const FILA_DO_VALOR_DA_ASSINATURA = 'asaas-assinatura-valor' satisfies QueueName;
export const FILA_DO_CANCELAMENTO_DA_ASSINATURA = 'asaas-assinatura-cancelar' satisfies QueueName;
export const FILA_DA_RENOVACAO = 'cobranca-renovacao' satisfies QueueName;
export const FILA_DA_CONCILIACAO = 'cobranca-conciliacao' satisfies QueueName;
export const FILAS_DA_COBRANCA = [
  FILA_DO_EVENTO_ASAAS,
  FILA_DA_NOTA,
  FILA_DO_VALOR_DA_ASSINATURA,
  FILA_DO_CANCELAMENTO_DA_ASSINATURA,
  FILA_DA_RENOVACAO,
  FILA_DA_CONCILIACAO,
] as const satisfies readonly QueueName[];

export type DepsDaCobranca = { getDb: () => Db; env: WorkerEnv };

/**
 * As filas e os handlers da Entrega 3, registrados uma vez por `src/worker/index.ts`. Todo handler passa por
 * `workSemDetalhe` (RNF-11). Sem o Asaas configurado (`configDoAsaas` nulo), nenhum handler e as filas agendadas saem da
 * agenda (molde do Google Agenda): o job que chegar fica na fila até o Asaas ser configurado. E3-04 (Task 6): a renovação
 * (07:00) e a conciliação (aos :30 de cada hora), no fuso de Brasília. Onde a próxima tarefa pluga: a nota fiscal
 * (`asaas-nota`) na Task 9.
 */
export async function registrarFilasDaCobranca(boss: PgBoss, deps: DepsDaCobranca): Promise<void> {
  const cfg = configDoAsaas(deps.env);
  if (!cfg) {
    await boss.unschedule(FILA_DA_RENOVACAO);
    await boss.unschedule(FILA_DA_CONCILIACAO);
    return;
  }
  const asaas = criarClienteAsaas(cfg, { logger });
  const work = workSemDetalhe(boss);

  // E3-02: o evento do webhook. Lê o Asaas fora da transação e aplica no consultório; idempotente
  await work(FILA_DO_EVENTO_ASAAS, { includeMetadata: true }, async ([job]: JobWithMetadata<{ eventoId: string }>[]) => {
    const resultado = await processarEventoAsaas({ eventoId: job.data.eventoId }, { db: deps.getDb(), asaas, ambiente: cfg.ambiente, appUrl: deps.env.APP_URL });
    logger.info({ resultado }, 'evento do Asaas processado'); // só o resultado: nada do evento nem do consultório
  });

  // E3-02 (diferença paga no mensal do cartão): o valor da assinatura do Asaas passa a ser o preço do plano atual da conta.
  // Idempotente (grava o mesmo valor de novo); sem assinatura, ou fora do mensal do cartão, nada a fazer
  await work(FILA_DO_VALOR_DA_ASSINATURA, { includeMetadata: true }, async ([job]: JobWithMetadata<{ tenantId: string }>[]) => {
    const [t] = await deps
      .getDb()
      .select({ plano: tenants.plano, ciclo: tenants.assinaturaCiclo, forma: tenants.assinaturaForma, assinaturaId: tenants.asaasAssinaturaId, ambiente: tenants.asaasAmbiente })
      .from(tenants)
      .where(eq(tenants.id, job.data.tenantId));
    if (!t?.assinaturaId || t.ambiente !== cfg.ambiente || t.ciclo !== 'mensal' || t.forma !== 'cartao' || !(PLANOS as readonly string[]).includes(t.plano ?? '')) return;
    await asaas.atualizarAssinatura(t.assinaturaId, { valorCentavos: precoDoCiclo(t.plano as Plano, 'mensal') });
  });

  // (rev. 2, Decisão 27) apaga uma assinatura do Asaas (a antiga, ou a do período estornado). 404 = já apagada. O id só sai
  // da conta se ainda for o gravado (a tela pode ter gravado uma nova no meio)
  await work(
    FILA_DO_CANCELAMENTO_DA_ASSINATURA,
    { includeMetadata: true },
    async ([job]: JobWithMetadata<{ tenantId: string; assinaturaId: string }>[]) => {
      const { tenantId, assinaturaId } = job.data;
      try {
        await asaas.cancelarAssinatura(assinaturaId);
      } catch (e) {
        if (!(e instanceof ErroAsaas && e.tipo === 'nao_encontrado')) throw e;
      }
      await gravarAssinaturaAsaas(deps.getDb(), tenantId, null, { seFor: assinaturaId });
    },
  );

  // E3-07 (Task 9, Decisão 20): a nota fiscal do pagamento, agendada uma vez (idempotente). Sem a configuração fiscal
  // (`sem_config`) o job termina sem nota e a cobrança fica sem `nota_status`: a conciliação (Task 6) o enfileira de novo
  await work(FILA_DA_NOTA, { includeMetadata: true }, async ([job]: JobWithMetadata<{ tenantId: string; cobrancaId: string }>[]) => {
    const resultado = await agendarNotaDaCobranca(deps.getDb(), { tenantId: job.data.tenantId, cobrancaId: job.data.cobrancaId }, { asaas, ambiente: cfg.ambiente });
    logger.info({ resultado }, 'nota fiscal do pagamento'); // só o resultado
  });
  // ── E3-04 (Task 6): a renovação 10 dias antes e a conciliação de hora em hora ──
  // O log leva só as contagens e os ids dos consultórios que falharam: nunca nome, e-mail, valor nem corpo do Asaas
  const dasCobrancas = { asaas, ambiente: cfg.ambiente, appUrl: deps.env.APP_URL, emProducao: emProducao(deps.env) };
  await work(FILA_DA_RENOVACAO, async () => {
    const r = await rodarRenovacoes(deps.getDb(), new Date(), dasCobrancas);
    logger.info({ criadas: r.criadas, atualizadas: r.atualizadas, trocasRecusadas: r.trocasRecusadas, falhas: r.falhas.map((f) => f.tenantId) }, 'renovação da cobrança');
  });
  await work(FILA_DA_CONCILIACAO, async () => {
    const r = await rodarConciliacao(deps.getDb(), new Date(), dasCobrancas);
    logger.info({ ...r }, 'conciliação da cobrança');
  });
  await boss.schedule(FILA_DA_RENOVACAO, '0 7 * * *', {}, { tz: FUSO_DA_COBRANCA });
  await boss.schedule(FILA_DA_CONCILIACAO, '30 * * * *', {}, { tz: FUSO_DA_COBRANCA });
}
