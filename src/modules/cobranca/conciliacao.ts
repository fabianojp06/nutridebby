/**
 * Planos e Cobrança, Entrega 3 (E3-04, Decisões 8, 25, 26 e 27): a conciliação, aos :30 de cada hora (também às 07:30,
 * antes do motor das 08:00). Nada depende só do webhook: a verdade é a cobrança relida no Asaas, aplicada por
 * `aplicarSituacaoDaCobranca` (Task 4, idempotente: o período estende uma vez, o status só avança). Por consultório:
 *
 * 1. a `criando` com mais de 10 minutos é procurada pela referência (`cobrancas.id`): achada, ganha os ids e segue a
 *    situação do Asaas; sem nada e com mais de 30 minutos, vira `falhou`;
 * 2. (rev. 1) as cobranças da assinatura do cartão (`/subscriptions/{id}/payments`) são aplicadas uma a uma: a que nunca
 *    chegou por webhook ganha a linha, e a `agendada` passa a `pendente` na data (Decisão 26);
 * 3. (rev. 2) a assinatura de quem cancelou a renovação (ou teve o estorno do período) ou está fora de `ativa`/`em_atraso`
 *    é apagada no Asaas e sai da conta (a rede da Decisão 27), com a conta relida depois do passo 2 e salvo a do mensal no
 *    cartão que a tela acabou de pedir (`pedidoSeguraAAssinatura`, revisão final);
 * 4. cada cobrança `agendada`, `pendente` ou `vencida` é relida e aplicada;
 * 5. (rev. 8) a `periodo` aberta de quem cancelou a renovação, criada antes do cancelamento, é cancelada no Asaas e no banco;
 * 6. a `diferenca` aberta é cancelada depois do vencimento + 3 dias úteis;
 * 7. o `asaas-nota` da paga sem nota há mais de 1 hora é reenfileirado.
 *
 * Fora dos consultórios, no contexto vazio (regra 1 do CLAUDE.md; gatilho `asaas_eventos_sem_papel`): os eventos do webhook
 * com `processado_em` nulo há mais de 1 hora voltam à fila `asaas-evento` (rev. 1), e os de mais de 90 dias são apagados
 * (Decisão 25). O log leva só o id do consultório e o nome do erro.
 */
import { and, asc, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { asaasEventos, cobrancas, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getBoss } from '@/jobs/boss';
import { logger, nomeDoErro } from '@/lib/logger';
import type { ResultadoDaAplicacao } from './aplicar';
import { ErroAsaas, type CobrancaAsaas } from './asaas/cliente';
import { lerConsultoriosDeTeste, pagamentoLiberado } from './pagamento';
import { pedidoSeguraAAssinatura } from './compensacao';
import { DIAS_UTEIS_DE_COMPENSACAO, somarDiasUteis } from './regras/dias-uteis';
import { statusDoAsaas } from './regras/status';
import { aplicar, apagarAssinatura, cancelarAberta, contextoDoWorker, lerOuNada, type DepsDaRenovacao } from './renovacao';

export type DepsDaConciliacao = DepsDaRenovacao & {
  /** Devolve um evento parado à fila `asaas-evento` (padrão: `boss.send` com o id do evento como `singletonKey`, como o webhook). */
  reenfileirarEvento?: (eventoId: string) => Promise<unknown>;
};

export type ResultadoDaConciliacao = { conferidas: number; aplicadas: number; recuperadas: number; canceladas: number; eventosApagados: number };

const MINUTO = 60_000;
const CRIANDO_PROCURADA_APOS = 10 * MINUTO;
const CRIANDO_PERDIDA_APOS = 30 * MINUTO;
const EVENTO_PARADO_APOS = 60 * MINUTO;
const NOTA_PARADA_APOS = 60 * MINUTO;
/** Decisão 25: os ids dos eventos do webhook ficam 90 dias. */
const DIAS_DOS_EVENTOS = 90;
/** Teto de eventos parados devolvidos à fila por rodada (o resto vai na próxima hora). */
const MAX_EVENTOS_POR_RODADA = 500;

const mudou = (r: ResultadoDaAplicacao) => r === 'pago' || r === 'mudou' || r === 'duplicidade';
const ESTADOS_COM_ASSINATURA = ['ativa', 'em_atraso'];
/** A admin tirou a conta da cobrança (Decisão 27: `definirAssinatura` já enfileira o cancelamento); nenhum pedido a segura. */
const ESTADOS_FORA_DA_COBRANCA = ['isenta', 'pausada'];

type Ctx = ReturnType<typeof contextoDoWorker>;

export async function rodarConciliacao(db: Db, agora: Date, deps: DepsDaConciliacao): Promise<ResultadoDaConciliacao> {
  const c = contextoDoWorker(deps, db, agora);
  const r: ResultadoDaConciliacao = { conferidas: 0, aplicadas: 0, recuperadas: 0, canceladas: 0, eventosApagados: 0 };

  await reenfileirarEventosParados(db, agora, deps);

  const emProducao = deps.emProducao ?? false;
  const consultoriosDeTeste = deps.ambiente === 'sandbox' && emProducao ? await lerConsultoriosDeTeste(db) : [];
  const contas = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(and(eq(tenants.asaasAmbiente, deps.ambiente), isNotNull(tenants.asaasClienteId)))
    .orderBy(tenants.id);
  for (const { id } of contas) {
    if (!pagamentoLiberado(id, { asaas: { ambiente: deps.ambiente }, emProducao, consultoriosDeTeste })) continue;
    try {
      await conciliarConta(c, id, r);
    } catch (err) {
      logger.warn({ tenantId: id, erro: nomeDoErro(err) }, 'conciliação da cobrança: a conta falhou; tenta de novo na próxima hora');
    }
  }

  // Decisão 25 (Ruling 4 da Task 1): o DELETE só no contexto vazio
  const apagados = await db
    .delete(asaasEventos)
    .where(lt(asaasEventos.recebidoEm, new Date(agora.getTime() - DIAS_DOS_EVENTOS * 86_400_000)))
    .returning({ id: asaasEventos.id });
  r.eventosApagados = apagados.length;
  return r;
}

async function reenfileirarEventosParados(db: Db, agora: Date, deps: DepsDaConciliacao): Promise<void> {
  const reenfileirar =
    deps.reenfileirarEvento ??
    (async (eventoId: string) => {
      await (await getBoss()).send('asaas-evento', { eventoId }, { singletonKey: eventoId });
    });
  const parados = await db
    .select({ id: asaasEventos.id })
    .from(asaasEventos)
    .where(and(isNull(asaasEventos.processadoEm), lt(asaasEventos.recebidoEm, new Date(agora.getTime() - EVENTO_PARADO_APOS))))
    .orderBy(asc(asaasEventos.recebidoEm))
    .limit(MAX_EVENTOS_POR_RODADA);
  for (const { id } of parados) {
    try {
      await reenfileirar(id);
    } catch (err) {
      logger.warn({ erro: nomeDoErro(err) }, 'conciliação da cobrança: o evento parado não voltou à fila');
    }
  }
}

async function conciliarConta(c: Ctx, tenantId: string, r: ResultadoDaConciliacao): Promise<void> {
  const w = { tenantId, role: 'worker' as const };
  const lerConta = async () =>
    (
      await c.db
        .select({
          status: tenants.status,
          estado: tenants.assinaturaEstado,
          canceladaEm: tenants.assinaturaRenovacaoCanceladaEm,
          assinaturaId: tenants.asaasAssinaturaId,
          ambiente: tenants.asaasAmbiente,
        })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
    )[0];
  let t = await lerConta();
  // só o status: a cobrança e a conciliação continuam em só exportar e encerrada, para o pagamento reabrir a conta
  if (!t || t.status !== 'ativa' || t.ambiente !== c.ambiente) return;

  // 1. a `criando` órfã
  const criandos = await withTenant(
    w,
    (tx) =>
      tx
        .select({ id: cobrancas.id, createdAt: cobrancas.createdAt })
        .from(cobrancas)
        .where(and(eq(cobrancas.tenantId, tenantId), eq(cobrancas.ambiente, c.ambiente), eq(cobrancas.status, 'criando'), lt(cobrancas.createdAt, new Date(c.agora.getTime() - CRIANDO_PROCURADA_APOS)))),
    c.db,
  );
  for (const l of criandos) {
    const achada = await c.asaas.buscarCobrancaPorReferencia(l.id);
    r.conferidas++;
    if (achada) {
      if (mudou(await aplicar(c, tenantId, achada))) r.recuperadas++;
    } else if (l.createdAt.getTime() < c.agora.getTime() - CRIANDO_PERDIDA_APOS) {
      await withTenant(w, (tx) => tx.update(cobrancas).set({ status: 'falhou', updatedAt: c.agora }).where(and(eq(cobrancas.id, l.id), eq(cobrancas.status, 'criando'))), c.db);
    }
  }

  // 2. (rev. 1) as cobranças da assinatura do cartão
  const relidas = new Set<string>();
  if (t.assinaturaId) {
    let daAssinatura: CobrancaAsaas[] = [];
    try {
      daAssinatura = await c.asaas.cobrancasDaAssinatura(t.assinaturaId);
    } catch (err) {
      if (!(err instanceof ErroAsaas && err.tipo === 'nao_encontrado')) throw err;
    }
    for (const p of daAssinatura.sort((a, b) => a.vencimento.localeCompare(b.vencimento))) {
      relidas.add(p.id);
      r.conferidas++;
      if (mudou(await aplicar(c, tenantId, p))) r.aplicadas++;
    }
  }

  // 3. (rev. 2) a rede da Decisão 27: a assinatura de quem não deve mais ser cobrado no cartão. (Revisão final, crítico 1)
  // A conta é relida: o pagamento aplicado no passo 2 a levou a `ativa` (e limpou o cancelamento). E a assinatura do
  // mensal no cartão pedido pela tela em teste, só exportar ou encerrada fica enquanto o pedido segura (o mesmo critério
  // do motor); a de isenta e pausada, que a admin tirou da cobrança, sai sempre.
  t = (await lerConta()) ?? t;
  const assinaturaId = t.assinaturaId;
  const canceladaEm = t.canceladaEm;
  if (assinaturaId && (canceladaEm !== null || !ESTADOS_COM_ASSINATURA.includes(t.estado))) {
    const segura =
      !ESTADOS_FORA_DA_COBRANCA.includes(t.estado) &&
      (await withTenant(w, (tx) => pedidoSeguraAAssinatura(tx, c.ambiente, { assinaturaId, hoje: c.hoje, desde: canceladaEm }), c.db));
    if (!segura) {
      await apagarAssinatura(c, tenantId, assinaturaId);
      r.canceladas++;
    }
  }

  // 4. as abertas relidas no Asaas
  const abertas = await withTenant(
    w,
    (tx) =>
      tx
        .select({ asaasId: cobrancas.asaasId, asaasParcelamentoId: cobrancas.asaasParcelamentoId })
        .from(cobrancas)
        .where(and(eq(cobrancas.tenantId, tenantId), eq(cobrancas.ambiente, c.ambiente), inArray(cobrancas.status, ['agendada', 'pendente', 'vencida']), isNotNull(cobrancas.asaasId)))
        .orderBy(asc(cobrancas.vencimento)),
    c.db,
  );
  for (const l of abertas) {
    if (!l.asaasId || relidas.has(l.asaasId)) continue;
    const cobr = await lerOuNada(c.asaas, l.asaasId);
    r.conferidas++;
    if (!cobr) continue;
    // (rev. 9) o estorno de uma parcela só vale com todas estornadas: as parcelas lidas antes da transação
    const parcelas = l.asaasParcelamentoId && statusDoAsaas(cobr) === 'estornada' ? await c.asaas.cobrancasDoParcelamento(l.asaasParcelamentoId) : undefined;
    if (mudou(await aplicar(c, tenantId, cobr, parcelas))) r.aplicadas++;
  }

  // 5. (rev. 8) o passo 2 de `cancelarRenovacao` que falhou: a `periodo` aberta criada antes do cancelamento
  if (canceladaEm) {
    const restantes = await withTenant(
      w,
      (tx) =>
        tx
          .select()
          .from(cobrancas)
          .where(
            and(
              eq(cobrancas.tenantId, tenantId),
              eq(cobrancas.ambiente, c.ambiente),
              eq(cobrancas.tipo, 'periodo'),
              inArray(cobrancas.status, ['agendada', 'pendente', 'vencida']),
              lt(cobrancas.createdAt, canceladaEm),
            ),
          ),
      c.db,
    );
    for (const l of restantes) if (await cancelarAberta(c, tenantId, l)) r.canceladas++;
  }

  // 6. a diferença de troca de plano que passou do vencimento + 3 dias úteis
  const diferencas = await withTenant(
    w,
    (tx) =>
      tx
        .select()
        .from(cobrancas)
        .where(and(eq(cobrancas.tenantId, tenantId), eq(cobrancas.ambiente, c.ambiente), eq(cobrancas.tipo, 'diferenca'), inArray(cobrancas.status, ['pendente', 'vencida']))),
    c.db,
  );
  for (const l of diferencas) if (c.hoje > somarDiasUteis(l.vencimento, DIAS_UTEIS_DE_COMPENSACAO) && (await cancelarAberta(c, tenantId, l))) r.canceladas++;

  // 7. a nota fiscal da paga que não saiu (o job agenda uma vez só, Task 9)
  await withTenant(
    w,
    async (tx) => {
      const semNota = await tx
        .select({ id: cobrancas.id })
        .from(cobrancas)
        .where(
          and(
            eq(cobrancas.tenantId, tenantId),
            eq(cobrancas.ambiente, c.ambiente),
            eq(cobrancas.status, 'paga'),
            isNull(cobrancas.notaStatus),
            lt(cobrancas.pagoEm, new Date(c.agora.getTime() - NOTA_PARADA_APOS)),
          ),
        );
      for (const { id } of semNota) await c.enfileirarJob({ fila: 'asaas-nota', dados: { tenantId, cobrancaId: id } }, tx);
    },
    c.db,
  );
}
