/**
 * Planos e Cobrança, Entrega 3 (E3-04, §12.5, Review Focus 4): com um boleto emitido e ainda no prazo, o bloqueio espera o
 * vencimento dele mais 3 dias úteis bancários (Decisão 18). O motor da E2 chama esta leitura dentro da transação de cada
 * conta (`withTenant` com o papel `worker`) e passa o resultado a `proximoPasso` como `compensacaoAte`.
 */
import { and, eq, gte, inArray, isNotNull, max, sql } from 'drizzle-orm';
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

/**
 * Revisão final (crítico 1): o pedido da tela que segura a assinatura do cartão de conta fora de `ativa`/`em_atraso`.
 * Quem está em `teste`, `so_exportar` ou `encerrada` e pede o mensal no cartão ganha uma assinatura do Asaas; ela não é a
 * sobra de quem saiu de vez e não pode ser apagada pela conciliação nem pelo motor antes de a nutricionista ter como pagar.
 * Segura: a `periodo` pedida pela tela (`solicitado_por`) ainda `criando` (a assinatura pode ter sido gravada antes de a
 * linha ganhar os ids; a conciliação a resolve em 30 minutos), ou `pendente`/`vencida` desta assinatura até o vencimento
 * mais `DIAS_UTEIS_DE_COMPENSACAO` dias úteis (o prazo da `diferenca`, passo 6 da conciliação: depois dele, a assinatura
 * de quem não pagou é apagada e o Asaas não gera mais faturas). Com a renovação cancelada (`desde`), só o pedido feito
 * depois do cancelamento (o critério do passo 5 da conciliação). Lê na transação do consultório (`app_current_tenant()`).
 */
export async function pedidoSeguraAAssinatura(tx: Tx, ambiente: AmbienteAsaas, p: { assinaturaId: string; hoje: string; desde: Date | null }): Promise<boolean> {
  const pedidos = await tx
    .select({ status: cobrancas.status, assinaturaId: cobrancas.asaasAssinaturaId, vencimento: cobrancas.vencimento })
    .from(cobrancas)
    .where(
      and(
        sql`${cobrancas.tenantId} = app_current_tenant()`,
        eq(cobrancas.ambiente, ambiente),
        eq(cobrancas.tipo, 'periodo'),
        isNotNull(cobrancas.solicitadoPor),
        inArray(cobrancas.status, ['criando', 'pendente', 'vencida']),
        p.desde ? gte(cobrancas.createdAt, p.desde) : undefined,
      ),
    );
  return pedidos.some((l) => l.status === 'criando' || (l.assinaturaId === p.assinaturaId && p.hoje <= somarDiasUteis(l.vencimento, DIAS_UTEIS_DE_COMPENSACAO)));
}
