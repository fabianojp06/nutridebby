import { and, eq, inArray } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { iaTarefas } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import type { MotivoFalha } from './constantes';
import { estornar, marcarIncerto } from './cota';

/**
 * Peças do job `ia` que o `leitura-job.ts` (exame) e o `bioimpedancia/job.ts` (Plano 21B) dividem. Num arquivo à parte para
 * o roteador do `leitura-job.ts` poder importar o job novo sem ciclo de imports.
 */
/** Relançado ao pg-boss: a falha aconteceu antes de o provedor processar (RN-105). */
export class RepetirIaError extends Error {
  override name = 'RepetirIaError';
}

export async function encerrarComFalha(db: Db, ctx: TenantContext, tarefaId: string, motivo: MotivoFalha, reserva: 'estornar' | 'manter', agora: Date): Promise<void> {
  await withTenant(
    ctx,
    async (tx) => {
      const r = await tx
        .update(iaTarefas)
        .set({ status: 'falhou', erro: motivo, parametros: null, resultado: null, concluidoEm: agora, updatedAt: agora })
        .where(and(eq(iaTarefas.id, tarefaId), inArray(iaTarefas.status, ['na_fila', 'processando'])))
        .returning({ id: iaTarefas.id });
      if (!r.length) return;
      if (reserva === 'estornar') await estornar(tx, tarefaId, agora);
      else await marcarIncerto(tx, tarefaId, agora);
    },
    db,
  );
  logger.warn({ tarefaId, tenantId: ctx.tenantId, motivo }, 'leitura de laudo pela IA não concluída');
}
