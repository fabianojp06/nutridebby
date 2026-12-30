import type { Queryable } from '@/db/client';
import { cobrancaConfig } from '@/db/schema';

/**
 * Planos e Cobrança, Entrega 2 (E2-02): a chave global da cobrança (`cobranca_config`, linha única, fora da RLS; qualquer
 * contexto lê, só a admin muda — gatilho `cobranca_config_da_admin`). Sem a linha, desligada: o motor não faz nada.
 * A ligação em lote (`ligarCobranca`) entra aqui na Task 9.
 */
export async function lerConfigDaCobranca(q: Queryable): Promise<{ ligadaEm: Date | null; bloqueioLigado: boolean }> {
  const [c] = await q.select({ ligadaEm: cobrancaConfig.ligadaEm, bloqueioLigado: cobrancaConfig.bloqueioLigado }).from(cobrancaConfig).limit(1);
  return c ? { ligadaEm: c.ligadaEm, bloqueioLigado: c.bloqueioLigado } : { ligadaEm: null, bloqueioLigado: false };
}
