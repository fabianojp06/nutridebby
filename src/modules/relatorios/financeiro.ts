import { getDb } from '@/db/client';
import { withTenant, type TenantContext } from '@/db/tenant';
import { configuracaoNaTransacao } from '@/modules/financeiro/configuracoes';
import { porCategoriaNoPeriodo, recebidoEPagoPorMes } from '@/modules/financeiro/resumo';
import { fecharLeitura, prepararSecao, type DepsRel, type OpcoesRel, type TenantRel } from './comum';
import type { Periodo } from './periodo';
import type { RelFinanceiro } from './tipos';

/**
 * US-484 (RN-491): "Recebido", "Pago" (e o "Resultado", que a tela calcula) por mês e "Por categoria", numa transação, só
 * pelas funções do módulo do Financeiro (nenhuma consulta a `fin_*` aqui, RN-491/RE-D68). Sem a configuração do
 * Financeiro, o estado vazio da US-484. Nutricionista; a recepção só com a permissão (RN-480, T11b).
 */
export async function relatorioFinanceiro(ctx: TenantContext, tenant: TenantRel, p: Periodo, o: OpcoesRel, deps: DepsRel<RelFinanceiro> = {}): Promise<RelFinanceiro> {
  prepararSecao(ctx, tenant, 'financeiro', p, o);
  return withTenant(
    ctx,
    async (tx) => {
      if (!(await configuracaoNaTransacao(tx))) return fecharLeitura<RelFinanceiro>(tx, { configurado: false }, deps);
      const localId = o.localId ?? undefined;
      const meses = await recebidoEPagoPorMes(tx, ctx.tenantId, p, localId);
      const porCategoria = await porCategoriaNoPeriodo(tx, ctx.tenantId, p, localId);
      // RN-482: com o local, "Pago" e o resultado ficam sem valor ("Saídas não têm local.")
      return fecharLeitura<RelFinanceiro>(tx, { configurado: true, meses: localId ? meses.map((m) => ({ ...m, pago: null })) : meses, porCategoria }, deps);
    },
    deps.db ?? getDb(),
  );
}
