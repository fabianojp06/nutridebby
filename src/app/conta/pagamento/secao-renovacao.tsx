import type { ReactNode } from 'react';
import { and, desc, eq } from 'drizzle-orm';
import { cobrancas } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { ConfirmarBotao } from '@/components/confirmar-botao';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { preencher } from '@/modules/assinatura/textos';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { cancelarRenovacaoAction, desfazerCancelamentoAction } from './renovacao-actions';
import type { PropsDaSecao } from './secao';

/**
 * Renovação e cancelamento (E3-06, Task 8). A página `/conta/pagamento` (só da Task 5) o chama como função
 * (`await SecaoRenovacao(props)`). Três situações: renova em {data} (com "Cancelar a renovação", que pede confirmação);
 * renovação cancelada (com "Desfazer" até o fim do período pago); e o estorno registrado do período mais recente. A conta
 * sem ciclo (parceria, Decisão 21) e a que não está `ativa` com período não mostram a renovação.
 */
export async function SecaoRenovacao(props: PropsDaSecao): Promise<ReactNode> {
  const { tenant, liberado, hoje } = props;
  const estorno = await estornoRegistrado(props);
  const fim = tenant.assinaturaPeriodoFim;
  const daRenovacao = tenant.assinaturaEstado === 'ativa' && fim !== null && tenant.assinaturaCiclo !== null;
  if (!daRenovacao && !estorno && !props.recusa) return null;
  const cancelada = tenant.assinaturaRenovacaoCanceladaEm !== null;
  return (
    <section aria-labelledby="renovacao" className="space-y-3 rounded-3xl border border-borda bg-cartao p-5">
      <h2 id="renovacao" className="font-titulo text-lg font-semibold">
        {M.renovacaoTitulo}
      </h2>
      {props.recusa && (
        <p role="alert" className="font-medium text-erro">
          {props.recusa}
        </p>
      )}
      {estorno && <p>{preencher(M.estornoRegistrado, { data: estorno })}</p>}
      {daRenovacao && fim && !cancelada && (
        <>
          <p>{preencher(M.renovaEm, { data: formatarData(fim) })}</p>
          {liberado && (
            <form action={cancelarRenovacaoAction}>
              <ConfirmarBotao mensagem={preencher(M.confirmarCancelamento, { data: formatarData(fim) })}>{M.cancelarRenovacao}</ConfirmarBotao>
            </form>
          )}
        </>
      )}
      {daRenovacao && fim && cancelada && (
        <>
          <p>{preencher(M.renovacaoCancelada, { data: formatarData(fim) })}</p>
          {liberado && hoje <= fim && (
            <form action={desfazerCancelamentoAction}>
              <button className="text-link underline">{M.desfazerCancelamento}</button>
            </form>
          )}
        </>
      )}
    </section>
  );
}

/**
 * "O pagamento de {data} foi estornado.": a `periodo` estornada mais recente (que não é duplicidade), a menos que um período
 * pago depois dela tenha vindo (aí o estorno é história). A data é a do pagamento, em Brasília.
 */
async function estornoRegistrado({ ctx, ambiente }: PropsDaSecao): Promise<string | null> {
  if (!ambiente) return null;
  const linhas = await withTenant(ctx, (tx) =>
    tx
      .select({ status: cobrancas.status, pagoEm: cobrancas.pagoEm, estornadoEm: cobrancas.estornadoEm, duplicidade: cobrancas.duplicidade })
      .from(cobrancas)
      .where(and(eq(cobrancas.tenantId, ctx.tenantId), eq(cobrancas.ambiente, ambiente), eq(cobrancas.tipo, 'periodo')))
      .orderBy(desc(cobrancas.pagoEm)),
  );
  const maisRecente = linhas.find((l) => l.pagoEm !== null && !l.duplicidade);
  if (!maisRecente || maisRecente.status !== 'estornada' || !maisRecente.pagoEm) return null;
  return formatarData(hojeNoFuso(FUSO_DA_COBRANCA, maisRecente.pagoEm));
}
