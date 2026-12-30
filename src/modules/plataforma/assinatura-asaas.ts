/**
 * Planos e Cobrança, Entrega 3 (Decisões 6, 19 e 27): o cliente e a assinatura do consultório no Asaas, gravados em
 * `tenants` no contexto vazio (colunas protegidas por `tenants_assinatura_da_admin`: só o contexto vazio e o worker com o
 * marcador do motor as mudam; aqui, nunca o marcador). Só ids do Asaas: o CPF/CNPJ nunca é guardado.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { tenants } from '@/db/schema';
import type { AmbienteAsaas } from '@/modules/cobranca/asaas/config';

/**
 * O cliente do Asaas do consultório. Trocar de ambiente (sandbox → produção) zera a assinatura gravada: a do outro
 * ambiente não existe neste (Decisão 19).
 */
export async function gravarClienteAsaas(db: Db, tenantId: string, ambiente: AmbienteAsaas, clienteId: string): Promise<void> {
  await db
    .update(tenants)
    .set({
      asaasAmbiente: ambiente,
      asaasClienteId: clienteId,
      asaasAssinaturaId: sql`case when ${tenants.asaasAmbiente} is distinct from ${ambiente} then null else ${tenants.asaasAssinaturaId} end`,
      updatedAt: new Date(),
    })
    .where(eq(tenants.id, tenantId));
}

/**
 * A assinatura do cartão no Asaas (`null` limpa). Com `seFor`, só grava se a gravada ainda for aquela (o cancelamento de
 * uma assinatura antiga não apaga a nova que a tela gravou no meio). Devolve se gravou.
 */
export async function gravarAssinaturaAsaas(db: Db, tenantId: string, assinaturaId: string | null, o: { seFor?: string | null } = {}): Promise<boolean> {
  const condicao =
    o.seFor === undefined
      ? eq(tenants.id, tenantId)
      : and(eq(tenants.id, tenantId), o.seFor === null ? isNull(tenants.asaasAssinaturaId) : eq(tenants.asaasAssinaturaId, o.seFor));
  const r = await db.update(tenants).set({ asaasAssinaturaId: assinaturaId, updatedAt: new Date() }).where(condicao).returning({ id: tenants.id });
  return r.length > 0;
}

/**
 * Zera o que foi agendado para a renovação (`assinatura_plano_proximo`, `assinatura_ciclo_proximo` e
 * `assinatura_forma_proxima`), no contexto vazio. A troca de plano (Task 7) desfaz o agendamento por aqui.
 */
export async function limparAgendamento(db: Db, tenantId: string): Promise<void> {
  await db
    .update(tenants)
    .set({ assinaturaPlanoProximo: null, assinaturaCicloProximo: null, assinaturaFormaProxima: null, updatedAt: new Date() })
    .where(eq(tenants.id, tenantId));
}
