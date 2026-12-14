import { and, eq, sql } from 'drizzle-orm';
import { auditLog, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { comBanco } from './whatsapp';

/**
 * Plano 25 (CH-D85): quantas linhas `ler` da entidade `chat` existem para a mensagem `mensagemId`, feitas pela própria conta `email` (a paciente que abriu a mesma foto não conta) — a foto no balão grava uma
 * por pessoa e por janela de 30 min. Lê pela sessão `nutri` da conta `email` (a paciente não lê `audit_log`).
 */
export async function leiturasDaMensagem(email: string, mensagemId: string): Promise<number> {
  return comBanco(async (db) => {
    const [conta] = await db.select({ id: user.id, tenantId: user.tenantId }).from(user).where(eq(user.email, email));
    if (!conta?.tenantId) throw new Error(`conta ${email} não existe (rode pnpm e2e:seed)`);
    const r = await withTenant(
      { tenantId: conta.tenantId, role: 'nutri', actorUserId: conta.id },
      (tx) => tx.execute(sql`select count(*)::int as n from ${auditLog} where ${and(eq(auditLog.entidade, 'chat'), eq(auditLog.entidadeId, mensagemId), eq(auditLog.acao, 'ler'), eq(auditLog.actorUserId, conta.id))}`),
      db,
    );
    return Number((r.rows[0] as { n: number }).n);
  });
}
