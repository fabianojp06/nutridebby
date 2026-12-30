/**
 * Planos e Cobrança, Entrega 3 (E3-05; §8, Decisões 11, 12, 13 e 14; rev. 8): o que a troca de plano grava na assinatura
 * da conta, em `tenants`, no contexto vazio (colunas protegidas por `tenants_assinatura_da_admin`: só o contexto vazio e o
 * worker com o marcador do motor as mudam; aqui, nunca o marcador). Chamado só depois de `requireNutri` (as actions de
 * `src/app/conta/pagamento/troca-actions.ts`) e por `src/modules/cobranca/troca.ts`.
 *
 * - `agendarNaRenovacao`: descer de plano, mudar o ciclo ou a forma valem só na renovação (`assinatura_*_proximo`). Descer
 *   exige caber no plano novo (§8): o que ajustar é contado em `withTenant` com a sessão `nutri` (rev. 8: `patients` e
 *   `equipe_membros` passam pela RLS e, no contexto vazio, contariam 0). Com uma cobrança aberta, nada se agenda (Decisão 11).
 * - `desfazerAgendamento`: zera o agendamento (`limparAgendamento`).
 * - `aplicarPlanoSemCobranca`: a subida cuja diferença fica abaixo do mínimo do Asaas vale na hora (Decisão 12). No mensal do
 *   cartão, o valor da assinatura do Asaas segue pelo job `asaas-assinatura-valor`, enfileirado na mesma transação.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { fromDrizzle } from 'pg-boss';
import type { Db, Tx } from '@/db/client';
import { cobrancas, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getEnv } from '@/env';
import { getBoss } from '@/jobs/boss';
import { preencher } from '@/modules/assinatura/textos';
import type { JobDaCobranca } from '@/modules/cobranca/aplicar';
import { configDoAsaas, type AmbienteAsaas } from '@/modules/cobranca/asaas/config';
import { ajustesParaOPlano } from '@/modules/cobranca/cabe';
import { CICLOS, FORMAS, precoDoCiclo, type Ciclo, type Forma } from '@/modules/cobranca/regras/periodo';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { formatarData } from '@/modules/pacientes/datas';
import { formatarPreco, PLANOS, type Plano } from '@/modules/planos/catalogo';
import { limparAgendamento } from './assinatura-asaas';

const ABERTAS = ['criando', 'pendente', 'vencida'] as const;

const ehPlano = (v: unknown): v is Plano => typeof v === 'string' && (PLANOS as readonly string[]).includes(v);
const ehCiclo = (v: unknown): v is Ciclo => typeof v === 'string' && (CICLOS as readonly string[]).includes(v);
const ehForma = (v: unknown): v is Forma => typeof v === 'string' && (FORMAS as readonly string[]).includes(v);

/** O ambiente do Asaas do processo, salvo o dado; `null` sem o Asaas configurado. */
export function ambienteDoApp(dado?: AmbienteAsaas | null): AmbienteAsaas | null {
  if (dado !== undefined) return dado;
  return configDoAsaas(getEnv())?.ambiente ?? null;
}

/** A frase do que ajustar para caber no plano (§8): arquivar pacientes e desativar a recepção; `null` se já cabe. */
export function textoDosAjustes(a: { pacientesAMais: number; recepcaoAtiva: number }): string | null {
  const partes = [
    ...(a.pacientesAMais > 0 ? [preencher(M.trocaArquivar, { n: a.pacientesAMais })] : []),
    ...(a.recepcaoAtiva > 0 ? [M.trocaDesativeRecepcao] : []),
  ];
  return partes.length ? partes.join(' ') : null;
}

/** A frase da Decisão 11 para uma cobrança aberta. */
export function textoDaCobrancaAberta(c: { valorCentavos: number; vencimento: string }): string {
  return preencher(M.trocaComCobrancaAberta, { valor: formatarPreco(c.valorCentavos), data: formatarData(c.vencimento) });
}

export type AgendamentoNaRenovacao = { tenantId: string; userId: string; plano?: Plano; ciclo?: Ciclo; forma?: Forma; agora: Date };

export async function agendarNaRenovacao(db: Db, i: AgendamentoNaRenovacao, deps: { ambiente?: AmbienteAsaas | null } = {}): Promise<{ ok: true } | { erro: string }> {
  if (i.plano === undefined && i.ciclo === undefined && i.forma === undefined) return { erro: M.escolhaInvalida };
  if ((i.plano !== undefined && !ehPlano(i.plano)) || (i.ciclo !== undefined && !ehCiclo(i.ciclo)) || (i.forma !== undefined && !ehForma(i.forma))) return { erro: M.escolhaInvalida };

  const [t] = await db
    .select({ estado: tenants.assinaturaEstado, plano: tenants.plano, periodoFim: tenants.assinaturaPeriodoFim, ciclo: tenants.assinaturaCiclo, forma: tenants.assinaturaForma })
    .from(tenants)
    .where(eq(tenants.id, i.tenantId));
  if (!t || t.estado !== 'ativa' || !t.periodoFim || !ehCiclo(t.ciclo) || !ehForma(t.forma) || !ehPlano(t.plano)) return { erro: M.trocaSoNaAtiva };
  const atual = t.plano;
  // subir vale com a diferença paga (§8), nunca por agendamento
  if (i.plano !== undefined && precoDoCiclo(i.plano, t.ciclo) > precoDoCiclo(atual, t.ciclo)) return { erro: M.escolhaInvalida };

  // rev. 8: o que ajustar e as cobranças abertas na sessão `nutri` (a RLS de `patients`, `equipe_membros` e `cobrancas`)
  const ambiente = ambienteDoApp(deps.ambiente);
  const conferido = await withTenant({ tenantId: i.tenantId, role: 'nutri', actorUserId: i.userId }, async (tx) => {
    if (ambiente) {
      const [aberta] = await tx
        .select({ valorCentavos: cobrancas.valorCentavos, vencimento: cobrancas.vencimento })
        .from(cobrancas)
        .where(and(eq(cobrancas.tenantId, i.tenantId), eq(cobrancas.ambiente, ambiente), inArray(cobrancas.status, [...ABERTAS])))
        .limit(1);
      if (aberta) return { erro: textoDaCobrancaAberta(aberta) };
    }
    if (i.plano !== undefined && i.plano !== atual) {
      const ajustar = textoDosAjustes(await ajustesParaOPlano(tx, i.tenantId, i.plano));
      if (ajustar) return { erro: ajustar };
    }
    return null;
  }, db);
  if (conferido) return conferido;

  // o igual ao atual desfaz o agendado daquele campo; o campo não pedido fica como está
  const set = {
    ...(i.plano !== undefined ? { assinaturaPlanoProximo: i.plano === atual ? null : i.plano } : {}),
    ...(i.ciclo !== undefined ? { assinaturaCicloProximo: i.ciclo === t.ciclo ? null : i.ciclo } : {}),
    ...(i.forma !== undefined ? { assinaturaFormaProxima: i.forma === t.forma ? null : i.forma } : {}),
    updatedAt: i.agora,
  };
  await db.update(tenants).set(set).where(and(eq(tenants.id, i.tenantId), eq(tenants.assinaturaEstado, 'ativa')));
  return { ok: true };
}

export async function desfazerAgendamento(db: Db, i: { tenantId: string; userId: string }): Promise<void> {
  await limparAgendamento(db, i.tenantId);
}

type EnfileirarJob = (job: JobDaCobranca, tx: Tx) => Promise<unknown>;

const enviarJob: EnfileirarJob = async (j, tx) => {
  const id = await (await getBoss()).send(j.fila, j.dados, { db: fromDrizzle(tx, sql) });
  if (!id) throw new Error(`A fila ${j.fila} recusou o job`);
};

/**
 * Decisão 12: o plano maior vale na hora, sem cobrança, só na conta `ativa` (o período não muda). No mensal do cartão com a
 * assinatura do Asaas, o valor dela passa ao preço do plano novo pelo job `asaas-assinatura-valor` (idempotente).
 */
export async function aplicarPlanoSemCobranca(db: Db, i: { tenantId: string; plano: Plano }, deps: { enfileirarJob?: EnfileirarJob } = {}): Promise<void> {
  const enfileirar = deps.enfileirarJob ?? enviarJob;
  await db.transaction(async (tx) => {
    const [t] = await tx
      .update(tenants)
      .set({ plano: i.plano, updatedAt: new Date() })
      .where(and(eq(tenants.id, i.tenantId), eq(tenants.assinaturaEstado, 'ativa')))
      .returning({ ciclo: tenants.assinaturaCiclo, forma: tenants.assinaturaForma, assinaturaId: tenants.asaasAssinaturaId });
    if (t && t.ciclo === 'mensal' && t.forma === 'cartao' && t.assinaturaId) await enfileirar({ fila: 'asaas-assinatura-valor', dados: { tenantId: i.tenantId } }, tx);
  });
}
