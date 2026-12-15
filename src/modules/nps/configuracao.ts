import { eq, sql } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';

/**
 * PD-135 (RN-NPS-01): a nutricionista liga ou desliga "Enviar pesquisa de satisfação (NPS)" em Configurações. Nasce desligado
 * (opt-in). Ligar guarda o relógio do banco (só se estava desligado: salvar de novo não muda a data); desligar volta a nulo —
 * nenhuma pesquisa nova sai, as abertas continuam respondíveis até vencer e o relatório continua. `tenants` não é auditada: a
 * mudança fica no log (só ids), como o recebimento de exames (Plano 12). Só a sessão `nutri` (a recepção nem tem a tela; no
 * banco, `tenants_so_nutri` a recusa).
 */
export async function definirPesquisaNps(ctx: TenantContext, ligar: boolean, deps: { db?: Db } = {}): Promise<void> {
  if (ctx.role !== 'nutri') throw new Error('definirPesquisaNps: só a nutricionista');
  await withTenant(
    ctx,
    (tx) =>
      tx
        .update(tenants)
        .set({ npsAtivadoEm: ligar ? sql`coalesce(${tenants.npsAtivadoEm}, now())` : null, updatedAt: sql`now()` })
        .where(eq(tenants.id, ctx.tenantId)),
    deps.db ?? getDb(),
  );
  logger.info({ tenantId: ctx.tenantId, actorUserId: ctx.actorUserId ?? null, ligado: ligar }, 'pesquisa de satisfação (NPS)');
}
