import type { JobWithMetadata, PgBoss } from 'pg-boss';
import type { Db } from '@/db/client';
import type { EmailMessage } from '@/email/types';
import type { QueueName } from '@/jobs/queues';
import { logger } from '@/lib/logger';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { rodarMotor } from '@/modules/assinatura/motor';
import { enviarResumo } from '@/modules/assinatura/resumo';
import { gerarExportacaoCompleta } from '@/modules/assinatura/exportacao-completa-job';
import { workSemDetalhe } from './sem-detalhe';

/** Planos e Cobrança, Entrega 2: as filas da assinatura (declaradas em `QUEUES`, `src/jobs/queues.ts`). */
export const FILA_DO_MOTOR = 'assinaturas-motor' satisfies QueueName;
export const FILA_DO_RESUMO = 'assinaturas-resumo' satisfies QueueName;
export const FILA_DA_EXPORTACAO_DO_CONSULTORIO = 'exportacao-consultorio' satisfies QueueName;

export type DepsDaAssinatura = {
  getDb: () => Db;
  /** APP_URL do worker: os links dos avisos. */
  appUrl: string;
  /** Um e-mail por admin numa transação só (`avisarAdmins` do worker), para quem não tem transação aberta. */
  paraAdmins: (montar: (para: string) => EmailMessage) => Promise<number>;
  /** DATA_DIR do worker: a pasta da exportação completa (E2-06). */
  dataDir: string;
};

/**
 * As filas e os handlers da Entrega 2, registrados uma vez por `src/worker/index.ts`. Todo handler passa por
 * `workSemDetalhe` (RNF-11). Onde as próximas tarefas plugam:
 * - Task 5 (E2-04): o handler de `assinaturas-resumo` (`enviarResumo`), aqui embaixo do agendamento das 08:30.
 * - Task 7 (E2-06): o handler de `exportacao-consultorio`.
 * - Task 8 (E2-07): nada aqui — o inventário entra no próprio motor (`src/modules/assinatura/motor.ts`).
 */
export async function registrarFilasDaAssinatura(boss: PgBoss, deps: DepsDaAssinatura): Promise<void> {
  const work = workSemDetalhe(boss);

  // E2-02 (spec §12.4): o motor às 08:00 de Brasília. A virada do dia acontece aqui, não à meia-noite (Decisão 1).
  // O e-mail de cada aviso sai pela instância do worker (`useBoss`), na transação da conta.
  await boss.schedule(FILA_DO_MOTOR, '0 8 * * *', {}, { tz: FUSO_DA_COBRANCA });
  await work(FILA_DO_MOTOR, async () => {
    const r = await rodarMotor(deps.getDb(), new Date(), { appUrl: deps.appUrl });
    // só contagens: nenhum nome de consultório no log
    logger.info(
      { modo: r.modo, mudaram: r.mudaram.length, seguradas: r.seguradas.length, avisos: r.avisos, aguardandoEliminacao: r.aguardandoEliminacao.length, falhas: r.falhas.length },
      'motor da assinatura concluído',
    );
  });

  // E2-04: o resumo aos admins às 08:30, independente do motor. O e-mail de cada admin sai na transação que marca o dia.
  await boss.schedule(FILA_DO_RESUMO, '30 8 * * *', {}, { tz: FUSO_DA_COBRANCA });
  await work(FILA_DO_RESUMO, async () => {
    const admins = await enviarResumo(deps.getDb(), new Date(), { appUrl: deps.appUrl });
    logger.info({ admins }, 'resumo das assinaturas concluído');
  });

  // E2-06: a exportação completa do consultório, pedida pela nutricionista (um job por pedido, em sequência)
  await work(
    FILA_DA_EXPORTACAO_DO_CONSULTORIO,
    { includeMetadata: true },
    async ([job]: JobWithMetadata<{ tenantId: string; exportacaoId: string }>[]) => {
      await gerarExportacaoCompleta(job.data, {
        db: deps.getDb(),
        dataDir: deps.dataDir,
        appUrl: deps.appUrl,
        boss,
        ultimaTentativa: job.retryCount >= job.retryLimit,
      });
    },
  );
}
