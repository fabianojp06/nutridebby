/**
 * Planos e Cobrança, Entrega 3 (E3-06, Task 8): cancelar a renovação e desfazer o cancelamento (spec §8, Decisões 16 e 17).
 * O plano vale até o fim do período pago; depois o motor leva a conta a `so_exportar` e o Asaas não cobra de novo. O reembolso
 * dos 7 primeiros dias é do dono, no painel do Asaas: aqui só se registra o estorno (Task 4).
 *
 * `tenants` (colunas protegidas) e `cobrancas` (RLS por tenant) pedem dois contextos, nesta ordem (rev. 8): (1) contexto vazio
 * grava `assinatura_renovacao_cancelada_em`; (2) `withTenant` como `nutri` leva a `periodo` aberta a `cancelada`. Cada passo é
 * idempotente. O que falhar depois (o passo 2 ou o Asaas) a conciliação (Task 6) refaz. Nenhum log leva dado do Asaas.
 */
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { Db, Tx } from '@/db/client';
import { cobrancas, tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import { enqueueEmail } from '@/email/queue';
import { emailsDaNutri } from '@/modules/agenda/aviso-nutri';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { preencher } from '@/modules/assinatura/textos';
import { ErroAsaas, type ClienteAsaas } from '@/modules/cobranca/asaas/cliente';
import type { AmbienteAsaas } from '@/modules/cobranca/asaas/config';
import { CICLOS, precoDoCiclo } from '@/modules/cobranca/regras/periodo';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { CATALOGO, PLANOS, type Plano } from '@/modules/planos/catalogo';
import { gravarAssinaturaAsaas } from './assinatura-asaas';

export type EntradaDoCancelamento = { tenantId: string; userId: string; agora: Date };
export type DepsDoCancelamento = {
  asaas: ClienteAsaas | null;
  /** O ambiente do `asaas`; diferente do da conta (`tenants.asaas_ambiente`), o Asaas não é chamado (Decisão 19). */
  ambiente?: AmbienteAsaas | null;
  /** O e-mail, na transação do passo 2 (os testes passam um espião ou um que falha). */
  enfileirar?: (msg: EmailMessage, tx: Tx) => Promise<unknown>;
};

const ABERTAS = ['criando', 'pendente', 'vencida'] as const;
const ehPlano = (v: string | null): v is Plano => v !== null && (PLANOS as readonly string[]).includes(v);

async function ehANutri(db: Db, tenantId: string, userId: string): Promise<boolean> {
  const [u] = await db.select({ id: user.id }).from(user).where(and(eq(user.id, userId), eq(user.tenantId, tenantId), eq(user.appRole, 'nutri')));
  return u !== undefined;
}

async function lerConta(db: Db, tenantId: string) {
  const [t] = await db
    .select({
      nome: tenants.nomeExibicao,
      estado: tenants.assinaturaEstado,
      periodoFim: tenants.assinaturaPeriodoFim,
      marca: tenants.assinaturaRenovacaoCanceladaEm,
      plano: tenants.plano,
      ciclo: tenants.assinaturaCiclo,
      forma: tenants.assinaturaForma,
      ambiente: tenants.asaasAmbiente,
      clienteId: tenants.asaasClienteId,
      assinaturaId: tenants.asaasAssinaturaId,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return t ?? null;
}

/** Erro do Asaas que a conciliação refaz: só o nome da operação e o tipo vão ao log (nunca o corpo nem dado do cliente). */
function ehFalhaDoAsaas(e: unknown): e is ErroAsaas {
  return e instanceof ErroAsaas;
}

export async function cancelarRenovacao(db: Db, i: EntradaDoCancelamento, deps: DepsDoCancelamento): Promise<{ ok: true; ate: string } | { erro: string }> {
  if (!(await ehANutri(db, i.tenantId, i.userId))) return { erro: M.soANutricionista };
  const t = await lerConta(db, i.tenantId);
  if (!t || t.estado !== 'ativa' || !t.periodoFim) return { erro: M.cancelarSoNaAtiva };
  const ate = t.periodoFim;

  // passo 1 (contexto vazio): a marca, só se ainda nula; a renovação (Task 6) já pula a conta
  const marcou = await db
    .update(tenants)
    .set({ assinaturaRenovacaoCanceladaEm: i.agora, updatedAt: i.agora })
    .where(and(eq(tenants.id, i.tenantId), eq(tenants.assinaturaEstado, 'ativa'), isNull(tenants.assinaturaRenovacaoCanceladaEm)))
    .returning({ id: tenants.id });

  // passo 2 (nutri): a `periodo` aberta vai a `cancelada`; o e-mail sai na mesma transação, uma vez
  const enfileirar = deps.enfileirar ?? ((msg: EmailMessage, tx: Tx) => enqueueEmail(msg, { tenantId: i.tenantId, tx }));
  const canceladas = await withTenant(
    { tenantId: i.tenantId, role: 'nutri', actorUserId: i.userId },
    async (tx) => {
      const linhas = await tx
        .update(cobrancas)
        .set({ status: 'cancelada', updatedAt: i.agora })
        .where(and(eq(cobrancas.tenantId, i.tenantId), eq(cobrancas.tipo, 'periodo'), inArray(cobrancas.status, [...ABERTAS])))
        .returning({ ambiente: cobrancas.ambiente, asaasId: cobrancas.asaasId, parcelamentoId: cobrancas.asaasParcelamentoId });
      if (marcou.length > 0 || linhas.length > 0)
        for (const para of await emailsDaNutri(tx, i.tenantId)) await enfileirar({ tipo: 'renovacao_cancelada', para, consultorio: t.nome, ate: formatarData(ate) }, tx);
      return linhas;
    },
    db,
  );

  // depois dos dois commits: o Asaas. Falhou, a conciliação repete.
  const asaas = deps.ambiente !== undefined && deps.ambiente !== t.ambiente ? null : deps.asaas;
  if (asaas && t.ambiente !== null) {
    for (const l of canceladas) {
      if (l.ambiente !== t.ambiente || !l.asaasId) continue;
      try {
        if (l.parcelamentoId) {
          for (const p of await asaas.cobrancasDoParcelamento(l.parcelamentoId)) if (!p.excluida && (p.status === 'PENDING' || p.status === 'OVERDUE')) await desfeito(asaas.cancelarCobranca(p.id));
        } else await desfeito(asaas.cancelarCobranca(l.asaasId));
      } catch (e) {
        if (!ehFalhaDoAsaas(e)) throw e;
      }
    }
    if (t.assinaturaId) {
      try {
        await desfeito(asaas.cancelarAssinatura(t.assinaturaId));
        await gravarAssinaturaAsaas(db, i.tenantId, null, { seFor: t.assinaturaId });
      } catch (e) {
        if (!ehFalhaDoAsaas(e)) throw e;
      }
    }
  }
  return { ok: true, ate };
}

/** 404 conta como feito (já apagada no Asaas). */
async function desfeito(p: Promise<void>): Promise<void> {
  try {
    await p;
  } catch (e) {
    if (!(e instanceof ErroAsaas) || e.tipo !== 'nao_encontrado') throw e;
  }
}

/**
 * Decisão 17: até o fim do período pago (hoje ≤ `periodo_fim`), com a marca e a conta `ativa`. No mensal em cartão recria a
 * assinatura do Asaas com o vencimento no fim do período; nos outros casos, a renovação (Task 6) cobra no prazo de sempre.
 * A recriação vem antes de limpar a marca: se o Asaas falhar, a marca fica e a nutricionista tenta de novo.
 */
export async function desfazerCancelamento(db: Db, i: EntradaDoCancelamento, deps: { asaas: ClienteAsaas | null; ambiente?: AmbienteAsaas | null }): Promise<{ ok: true } | { erro: string }> {
  if (!(await ehANutri(db, i.tenantId, i.userId))) return { erro: M.soANutricionista };
  const t = await lerConta(db, i.tenantId);
  if (!t || t.estado !== 'ativa' || !t.periodoFim) return { erro: M.cancelarSoNaAtiva };
  if (!t.marca) return { erro: M.semCancelamento };
  if (hojeNoFuso(FUSO_DA_COBRANCA, i.agora) > t.periodoFim) return { erro: M.desfazerForaDoPrazo };

  const cartaoMensal = t.forma === 'cartao' && t.ciclo === 'mensal' && (CICLOS as readonly string[]).includes(t.ciclo);
  if (cartaoMensal && deps.asaas && (deps.ambiente === undefined || deps.ambiente === t.ambiente) && t.ambiente !== null && t.clienteId && ehPlano(t.plano) && !t.assinaturaId) {
    try {
      const sub = await deps.asaas.criarAssinatura({
        clienteId: t.clienteId,
        valorCentavos: precoDoCiclo(t.plano, 'mensal'),
        proximoVencimento: t.periodoFim,
        descricao: preencher(M.descricaoNoAsaas, { plano: CATALOGO[t.plano].nome }),
        referencia: i.tenantId,
      });
      await gravarAssinaturaAsaas(db, i.tenantId, sub.id);
    } catch (e) {
      if (!ehFalhaDoAsaas(e)) throw e;
      return { erro: M.tenteDeNovo };
    }
  }
  await db
    .update(tenants)
    .set({ assinaturaRenovacaoCanceladaEm: null, updatedAt: i.agora })
    .where(and(eq(tenants.id, i.tenantId), eq(tenants.assinaturaEstado, 'ativa'), isNotNull(tenants.assinaturaRenovacaoCanceladaEm)));
  return { ok: true };
}
