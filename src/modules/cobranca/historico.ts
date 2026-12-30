/**
 * Planos e Cobrança, Entrega 3 (E3-07): o histórico de cobranças da tela `/conta/pagamento`. Lê `cobrancas` em `withTenant`
 * com a sessão da nutricionista (RLS: só as do consultório; só as do ambiente do Asaas do app, Decisão 19).
 */
import { and, desc, eq } from 'drizzle-orm';
import { cobrancas } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { preencher } from '@/modules/assinatura/textos';
import { CATALOGO, PLANOS, type Plano } from '@/modules/planos/catalogo';
import type { AmbienteAsaas } from './asaas/config';
import type { Ciclo, Forma } from './regras/periodo';
import type { StatusDaCobranca } from './regras/status';
import type { StatusDaNota } from './nota-fiscal';
import { MSG_COBRANCA as M } from './textos';

export const LINHAS_DO_HISTORICO = 24;

export type LinhaDoHistorico = {
  id: string;
  criadaEm: Date;
  descricao: string;
  forma: Forma;
  parcelas: number;
  valorCentavos: number;
  status: StatusDaCobranca;
  linkFatura: string | null;
  /** O link do PDF da nota; só vem com a nota autorizada. */
  notaUrl: string | null;
  notaStatus: StatusDaNota | null;
};

/** "Mensalidade {plano}", "Anuidade {plano}" ou "Diferença para o {plano}". */
export function descricaoDaCobranca(c: { tipo: string; ciclo: string; plano: string }): string {
  const plano = (PLANOS as readonly string[]).includes(c.plano) ? CATALOGO[c.plano as Plano].nome : c.plano;
  const modelo = c.tipo === 'diferenca' ? M.descricaoDiferenca : (c.ciclo as Ciclo) === 'anual' ? M.descricaoAnuidade : M.descricaoMensalidade;
  return preencher(modelo, { plano });
}

export async function historicoDeCobrancas(ctx: TenantContext, ambiente: AmbienteAsaas): Promise<LinhaDoHistorico[]> {
  const linhas = await withTenant(
    ctx,
    (tx) => tx.select().from(cobrancas).where(and(eq(cobrancas.tenantId, ctx.tenantId), eq(cobrancas.ambiente, ambiente))).orderBy(desc(cobrancas.createdAt), desc(cobrancas.id)).limit(LINHAS_DO_HISTORICO),
  );
  return linhas.map((c) => ({
    id: c.id,
    criadaEm: c.createdAt,
    descricao: descricaoDaCobranca(c),
    forma: c.forma as Forma,
    parcelas: c.parcelas,
    valorCentavos: c.valorCentavos,
    status: c.status as StatusDaCobranca,
    linkFatura: c.linkFatura,
    notaUrl: c.notaStatus === 'autorizada' ? c.notaUrl : null,
    notaStatus: c.notaStatus as StatusDaNota | null,
  }));
}
