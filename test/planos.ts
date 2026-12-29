import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import type { EstadoAssinatura, Plano } from '@/modules/planos/catalogo';

/** Planos e Cobrança: marca a assinatura do consultório no contexto vazio (como a admin). */
export async function definirAssinaturaDeTeste(db: Db, tenantId: string, estado: EstadoAssinatura, plano: Plano | null): Promise<void> {
  await db.execute(sql`update tenants set assinatura_estado = ${estado}, plano = ${plano}, assinatura_estado_em = now() where id = ${tenantId}`);
}

/** Para espalhar nas fixtures parciais `as TenantRow`: sem estes campos, `planoEfetivo` dá `null` e o recurso aparece bloqueado. */
export const ASSINATURA_ISENTA = { plano: null, assinaturaEstado: 'isenta', assinaturaEstadoEm: new Date(0) } as const;
