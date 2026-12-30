/**
 * Planos e Cobrança, Entrega 3 (E3-04, §12.5, Review Focus 4): com um boleto emitido e ainda no prazo, o bloqueio espera o
 * vencimento dele mais 3 dias úteis bancários (Decisão 18). O motor da E2 chama esta leitura dentro da transação de cada
 * conta (`withTenant` com o papel `worker`) e passa o resultado a `proximoPasso` como `compensacaoAte`.
 */
import { and, eq, inArray, max, sql } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { cobrancas } from '@/db/schema';
import type { AmbienteAsaas } from './asaas/config';
import { DIAS_UTEIS_DE_COMPENSACAO, somarDiasUteis } from './regras/dias-uteis';

/**
 * O maior vencimento dos boletos `pendente` ou `vencida` do consultório da transação (no ambiente do Asaas), mais
 * `DIAS_UTEIS_DE_COMPENSACAO` dias úteis; sem boleto aberto, `null`. O consultório é o da sessão (`app_current_tenant()`),
 * além da RLS.
 */
export async function compensacaoDoBoleto(tx: Tx, ambiente: AmbienteAsaas): Promise<string | null> {
  const [r] = await tx
    .select({ vencimento: max(cobrancas.vencimento) })
    .from(cobrancas)
    .where(
      and(
        sql`${cobrancas.tenantId} = app_current_tenant()`,
        eq(cobrancas.ambiente, ambiente),
        eq(cobrancas.forma, 'boleto'),
        inArray(cobrancas.status, ['pendente', 'vencida']),
      ),
    );
  return r?.vencimento ? somarDiasUteis(r.vencimento, DIAS_UTEIS_DE_COMPENSACAO) : null;
}
