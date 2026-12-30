'use server';

import { redirect } from 'next/navigation';
import { getDb } from '@/db/client';
import { agora as relogio } from '@/lib/agora';
import { requireNutri } from '@/lib/tenant-session';
import { PAGAMENTO_PATH } from '@/modules/assinatura/acesso';
import { asaasDoApp } from '@/modules/cobranca/pagamento';
import { cancelarRenovacao, desfazerCancelamento } from '@/modules/plataforma/cancelamento';
import { codigoDaRecusa } from './recusa';

/**
 * E3-06 (§8, Decisão 17): "Cancelar a renovação" e "Desfazer o cancelamento". A sessão `nutri` conferida antes de tudo (com o DPA
 * pendente, como a página; a recepção vai a "Sem permissão"), e o módulo confere de novo a conta, o estado e o prazo. Feito, volta à
 * página, que mostra a situação atual; recusado, volta com `?recusa=<código>` (`recusa.ts`) e a seção mostra a frase.
 */
export async function cancelarRenovacaoAction(): Promise<void> {
  const { ctx } = await requireNutri(PAGAMENTO_PATH, { permitirDpaPendente: true });
  if (ctx.actorUserId) {
    const { cfg, asaas } = asaasDoApp();
    const r = await cancelarRenovacao(getDb(), { tenantId: ctx.tenantId, userId: ctx.actorUserId, agora: relogio() }, { asaas, ambiente: cfg?.ambiente ?? null });
    if ('erro' in r) redirect(`${PAGAMENTO_PATH}?recusa=${codigoDaRecusa(r.erro)}`);
  }
  redirect(PAGAMENTO_PATH);
}

export async function desfazerCancelamentoAction(): Promise<void> {
  const { ctx } = await requireNutri(PAGAMENTO_PATH, { permitirDpaPendente: true });
  if (ctx.actorUserId) {
    const { cfg, asaas } = asaasDoApp();
    const r = await desfazerCancelamento(getDb(), { tenantId: ctx.tenantId, userId: ctx.actorUserId, agora: relogio() }, { asaas, ambiente: cfg?.ambiente ?? null });
    if ('erro' in r) redirect(`${PAGAMENTO_PATH}?recusa=${codigoDaRecusa(r.erro)}`);
  }
  redirect(PAGAMENTO_PATH);
}
