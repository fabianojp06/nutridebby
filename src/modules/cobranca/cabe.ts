/**
 * Entrega 3 (E3-03, §12.8): o que o consultório precisa ajustar para caber num plano. Usado pela tela de pagamento (o
 * Essencial com mais de 30 ativos) e pela troca de plano (Task 7). Só contagens e, na lista para arquivar, o id e o nome do
 * paciente ativo: a mesma leitura da lista de pacientes, sem `auditRead` (regra 8 do CLAUDE.md).
 */
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { equipeMembros, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { LIMITE_PACIENTES_ESSENCIAL, type Plano } from '@/modules/planos/catalogo';
import { pacientesAtivos } from '@/modules/planos/limite';

/** Na sessão da transação (`withTenant`): quantos pacientes ativos passam do Essencial e quantas recepções ativas há fora do Completo. */
export async function ajustesParaOPlano(tx: Tx, tenantId: string, plano: Plano): Promise<{ pacientesAMais: number; recepcaoAtiva: number }> {
  const pacientesAMais = plano === 'essencial' ? Math.max(0, (await pacientesAtivos(tx, tenantId)) - LIMITE_PACIENTES_ESSENCIAL) : 0;
  let recepcaoAtiva = 0;
  if (plano !== 'completo') {
    const [r] = await tx.select({ n: count() }).from(equipeMembros).where(and(eq(equipeMembros.tenantId, tenantId), isNull(equipeMembros.desativadaEm)));
    recepcaoAtiva = Number(r?.n ?? 0);
  }
  return { pacientesAMais, recepcaoAtiva };
}

/** Teto da lista "Arquivar" da tela (o Essencial só se mostra assim com mais de 30 ativos). */
const LIMITE_DA_LISTA = 500;

/** Os pacientes ativos do consultório (id e nome, em ordem de nome), na sessão `nutri`. */
export async function pacientesAtivosDoConsultorio(ctx: TenantContext, db: Db = getDb()): Promise<{ id: string; nome: string }[]> {
  return withTenant(
    ctx,
    (tx) =>
      tx
        .select({ id: patients.id, nome: patients.nome })
        .from(patients)
        .where(and(eq(patients.tenantId, ctx.tenantId), eq(patients.status, 'ativo')))
        .orderBy(asc(patients.nome), asc(patients.id))
        .limit(LIMITE_DA_LISTA),
    db,
  );
}
