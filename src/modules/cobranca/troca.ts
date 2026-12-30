/**
 * Planos e Cobrança, Entrega 3 (E3-05; §8, §12.1, §12.6; Decisões 11, 12 e 26; rev. 1, 5 e 8): a troca de plano da tela
 * "Plano e cobrança".
 *
 * - Subir vale quando a diferença proporcional é paga: uma cobrança `diferenca` avulsa (à vista no PIX e no boleto, até 3x no
 *   cartão), vencendo em hoje + 3, pelo mesmo caminho da tela (insere `criando`, chama o Asaas com `referencia = cobrancas.id`,
 *   liga a `pendente`). O pagamento (webhook, `aplicar.ts`) troca o plano sem mexer no período. A diferença abaixo do mínimo
 *   do Asaas sobe na hora, sem cobrança (`aplicarPlanoSemCobranca`).
 * - O proporcional é `diferencaProporcional` (rev. 5: com o início gravado do período), em centavos, para baixo.
 * - Nunca duas cobranças: com qualquer cobrança aberta (`criando`, `pendente`, `vencida`; a `agendada` da assinatura do cartão
 *   não conta, rev. 1), nada de troca (Decisão 11). O INSERT trava a conta (`FOR NO KEY UPDATE`, como a aplicação e o motor)
 *   e reconfere as abertas na mesma transação; o índice `cobrancas_uma_aberta` é a última defesa.
 * - Descer, o ciclo e a forma valem só na renovação: `agendarNaRenovacao` (`src/modules/plataforma/renovacao.ts`).
 *
 * Contextos: `tenants` (a própria linha) lida no contexto vazio; `cobrancas`, `patients` e `equipe_membros` só em
 * `withTenant` com a sessão `nutri` (o gatilho `cobrancas_regras`: ela só cria `criando` e só liga a própria).
 */
import { and, eq, inArray } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { cobrancas, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { agora as relogio } from '@/lib/agora';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { preencher } from '@/modules/assinatura/textos';
import { formatarData, hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { CATALOGO, PLANOS, type Plano } from '@/modules/planos/catalogo';
import { aplicarPlanoSemCobranca, ambienteDoApp, textoDaCobrancaAberta } from '@/modules/plataforma/renovacao';
import type { JobDaCobranca } from './aplicar';
import { ErroAsaas, type ClienteAsaas, type CobrancaAsaas, type FormaAsaas } from './asaas/cliente';
import type { AmbienteAsaas } from './asaas/config';
import { ajustesParaOPlano } from './cabe';
import { asaasDoApp, cobrancaAberta, pagamentoLiberadoPara } from './pagamento';
import {
  CICLOS,
  diasCorridos,
  diferencaProporcional,
  FORMAS,
  MAX_PARCELAS,
  precoDoCiclo,
  VALOR_MINIMO_COBRANCA_CENTAVOS,
  VENCIMENTO_DA_COBRANCA_IMEDIATA_DIAS,
  type Ciclo,
  type Forma,
} from './regras/periodo';
import { MSG_COBRANCA as M } from './textos';

export type PreviaDaTroca =
  | { tipo: 'subir'; diferencaCentavos: number; semCobranca: boolean; diasRestantes: number }
  | { tipo: 'descer'; ajustes: { pacientesAMais: number; recepcaoAtiva: number }; naRenovacaoEm: string }
  | { erro: string };

type DepsDaPrevia = { db?: Db; ambiente?: AmbienteAsaas | null };

const ABERTAS = ['criando', 'pendente', 'vencida'] as const;
const FORMA_NO_ASAAS: Record<Forma, FormaAsaas> = { cartao: 'CREDIT_CARD', pix: 'PIX', boleto: 'BOLETO' };
const ehPlano = (v: unknown): v is Plano => typeof v === 'string' && (PLANOS as readonly string[]).includes(v);
const ehCiclo = (v: unknown): v is Ciclo => typeof v === 'string' && (CICLOS as readonly string[]).includes(v);
const ehForma = (v: unknown): v is Forma => typeof v === 'string' && (FORMAS as readonly string[]).includes(v);

type Conta = {
  plano: Plano;
  ciclo: Ciclo;
  inicio: string;
  fim: string;
  asaasAmbiente: string | null;
  asaasClienteId: string | null;
};

/** A conta `ativa` com o período (início e fim), o ciclo e a forma gravados; senão, `null`. */
async function contaQueTroca(db: Db, tenantId: string): Promise<Conta | null> {
  const [t] = await db
    .select({
      estado: tenants.assinaturaEstado,
      plano: tenants.plano,
      ciclo: tenants.assinaturaCiclo,
      forma: tenants.assinaturaForma,
      inicio: tenants.assinaturaPeriodoInicio,
      fim: tenants.assinaturaPeriodoFim,
      asaasAmbiente: tenants.asaasAmbiente,
      asaasClienteId: tenants.asaasClienteId,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!t || t.estado !== 'ativa' || !t.inicio || !t.fim || !ehPlano(t.plano) || !ehCiclo(t.ciclo) || !ehForma(t.forma)) return null;
  return { plano: t.plano, ciclo: t.ciclo, inicio: t.inicio, fim: t.fim, asaasAmbiente: t.asaasAmbiente, asaasClienteId: t.asaasClienteId };
}

async function previa(ctx: TenantContext, plano: Plano, hoje: string, db: Db, ambiente: AmbienteAsaas | null): Promise<{ conta: Conta; previa: PreviaDaTroca } | { erro: string }> {
  if (ctx.role !== 'nutri' || !ctx.actorUserId) return { erro: M.soANutricionista };
  if (!ambiente) return { erro: M.indisponivel };
  if (!ehPlano(plano)) return { erro: M.escolhaInvalida };
  const t = await contaQueTroca(db, ctx.tenantId);
  // o período vencido (antes do motor do dia) não troca: a conta vai a em atraso
  if (!t || hoje > t.fim) return { erro: M.trocaSoNaAtiva };
  if (plano === t.plano) return { erro: M.trocaMesmoPlano };
  const aberta = await cobrancaAberta(ctx, { db, ambiente });
  if (aberta) return { erro: textoDaCobrancaAberta(aberta) };

  if (precoDoCiclo(plano, t.ciclo) > precoDoCiclo(t.plano, t.ciclo)) {
    const diferencaCentavos = diferencaProporcional({ planoAtual: t.plano, planoNovo: plano, ciclo: t.ciclo, periodoInicio: t.inicio, periodoFim: t.fim, hoje });
    return {
      conta: t,
      previa: { tipo: 'subir', diferencaCentavos, semCobranca: diferencaCentavos < VALOR_MINIMO_COBRANCA_CENTAVOS, diasRestantes: Math.max(0, diasCorridos(hoje, t.fim)) },
    };
  }
  // rev. 8: contados na sessão `nutri` (a RLS de `patients` e `equipe_membros`)
  const ajustes = await withTenant(ctx, (tx) => ajustesParaOPlano(tx, ctx.tenantId, plano), db);
  return { conta: t, previa: { tipo: 'descer', ajustes, naRenovacaoEm: t.fim } };
}

/** O que a troca para `plano` faria hoje (`AAAA-MM-DD` em Brasília). Só a sessão `nutri`, na conta `ativa` com período. */
export async function previaDaTroca(ctx: TenantContext, plano: Plano, hoje: string, deps: DepsDaPrevia = {}): Promise<PreviaDaTroca> {
  const r = await previa(ctx, plano, hoje, deps.db ?? getDb(), ambienteDoApp(deps.ambiente));
  return 'erro' in r ? { erro: r.erro } : r.previa;
}

export type DepsDaTroca = {
  db?: Db;
  /** `null`: o Asaas não está configurado. Sem o campo, o do ambiente (`asaasDoApp`). */
  asaas?: ClienteAsaas | null;
  ambiente?: AmbienteAsaas;
  agora?: Date;
  emProducao?: boolean;
  /** O job da subida sem cobrança no mensal do cartão (padrão: `boss.send` na transação). */
  enfileirarJob?: (job: JobDaCobranca, tx: Tx) => Promise<unknown>;
};

/** 1 fora do cartão; de 1 a 3 no cartão, cada parcela com o mínimo do Asaas. */
function parcelasDaDiferenca(forma: Forma, parcelas: number, valor: number): boolean {
  if (!Number.isInteger(parcelas) || parcelas < 1) return false;
  if (forma !== 'cartao') return parcelas === 1;
  return parcelas <= MAX_PARCELAS && (parcelas === 1 || Math.floor(valor / parcelas) >= VALOR_MINIMO_COBRANCA_CENTAVOS);
}

function ehUnicaViolada(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; e && typeof e === 'object' && i < 5; i++) {
    const pg = e as { code?: unknown; cause?: unknown };
    if (pg.code === '23505') return true;
    e = pg.cause;
  }
  return false;
}

class TrocaComAberta extends Error {
  constructor(readonly texto: string) {
    super('troca com cobrança aberta');
  }
}

/** A linha `criando` ligada ao Asaas (`pendente`) ou levada a `falhou`, só se ainda estiver `criando` (molde de `pagamento.ts`). */
async function ligar(ctx: TenantContext, db: Db, id: string, c: CobrancaAsaas | null): Promise<void> {
  const set = c
    ? { status: 'pendente', asaasId: c.id, asaasParcelamentoId: c.parcelamentoId, asaasAssinaturaId: c.assinaturaId, linkFatura: c.linkFatura, updatedAt: new Date() }
    : { status: 'falhou', updatedAt: new Date() };
  await withTenant(ctx, (tx) => tx.update(cobrancas).set(set).where(and(eq(cobrancas.id, id), eq(cobrancas.status, 'criando'))), db);
}

export async function subirDePlano(
  ctx: TenantContext,
  i: { plano: Plano; forma: Forma; parcelas: number },
  deps: DepsDaTroca = {},
): Promise<{ ok: true; cobrancaId: string | null } | { erro: string }> {
  if (ctx.role !== 'nutri' || !ctx.actorUserId) return { erro: M.soANutricionista };
  const db = deps.db ?? getDb();
  const doApp = deps.asaas === undefined ? asaasDoApp() : null;
  const asaas = deps.asaas !== undefined ? deps.asaas : doApp!.asaas;
  const ambiente = deps.ambiente ?? doApp?.cfg?.ambiente ?? null;
  if (!asaas || !ambiente) return { erro: M.indisponivel };
  if (!(await pagamentoLiberadoPara(ctx.tenantId, { asaas: { ambiente }, emProducao: deps.emProducao ?? doApp?.emProducao ?? false }, db))) return { erro: M.indisponivel };
  if (!ehPlano(i.plano) || !ehForma(i.forma)) return { erro: M.escolhaInvalida };

  const hoje = hojeNoFuso(FUSO_DA_COBRANCA, deps.agora ?? relogio());
  const r = await previa(ctx, i.plano, hoje, db, ambiente);
  if ('erro' in r) return { erro: r.erro };
  const { conta: t, previa: p } = r;
  if ('erro' in p) return p;
  // descer só na renovação (`agendarNaRenovacao`)
  if (p.tipo !== 'subir') return { erro: preencher(M.trocaDescer, { nome: CATALOGO[i.plano].nome, data: formatarData(p.naRenovacaoEm) }) };

  // Decisão 12: abaixo do mínimo do Asaas, o plano novo vale agora, sem cobrança
  if (p.semCobranca) {
    await aplicarPlanoSemCobranca(db, { tenantId: ctx.tenantId, plano: i.plano }, { enfileirarJob: deps.enfileirarJob });
    return { ok: true, cobrancaId: null };
  }
  if (!parcelasDaDiferenca(i.forma, i.parcelas, p.diferencaCentavos)) return { erro: M.parcelasInvalidas };
  // a conta ativa com período já pagou por este ambiente; sem o cliente nele (troca de ambiente), a tela pede outro pagamento
  const clienteId = t.asaasAmbiente === ambiente ? t.asaasClienteId : null;
  if (!clienteId) return { erro: M.naoPodePagarAgora };

  const vencimento = somarDias(hoje, VENCIMENTO_DA_COBRANCA_IMEDIATA_DIAS);
  let cobrancaId: string;
  try {
    cobrancaId = await withTenant(
      ctx,
      async (tx) => {
        // a mesma trava da aplicação e do motor: dois pedidos (ou o pedido e a renovação) não passam juntos pela conferência
        await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).for('no key update');
        const [outra] = await tx
          .select({ valorCentavos: cobrancas.valorCentavos, vencimento: cobrancas.vencimento })
          .from(cobrancas)
          .where(and(eq(cobrancas.tenantId, ctx.tenantId), eq(cobrancas.ambiente, ambiente), inArray(cobrancas.status, [...ABERTAS])))
          .limit(1);
        if (outra) throw new TrocaComAberta(textoDaCobrancaAberta(outra));
        const [l] = await tx
          .insert(cobrancas)
          .values({
            tenantId: ctx.tenantId,
            ambiente,
            tipo: 'diferenca',
            plano: i.plano,
            ciclo: t.ciclo,
            forma: i.forma,
            parcelas: i.parcelas,
            valorCentavos: p.diferencaCentavos,
            vencimento,
            status: 'criando',
            solicitadoPor: ctx.actorUserId,
          })
          .returning({ id: cobrancas.id });
        return l.id;
      },
      db,
    );
  } catch (e) {
    if (e instanceof TrocaComAberta) return { erro: e.texto };
    if (ehUnicaViolada(e)) return { erro: M.confirmando };
    throw e;
  }

  try {
    const c = await asaas.criarCobranca({
      clienteId,
      forma: FORMA_NO_ASAAS[i.forma],
      valorCentavos: p.diferencaCentavos,
      vencimento,
      descricao: preencher(M.descricaoDiferencaNoAsaas, { plano: CATALOGO[i.plano].nome }),
      referencia: cobrancaId,
      parcelas: i.parcelas,
    });
    await ligar(ctx, db, cobrancaId, c);
  } catch (e) {
    if (!(e instanceof ErroAsaas)) throw e;
    // pode ter sido feita no Asaas: a linha fica `criando` e a conciliação (Task 6) a acha pela referência
    if (e.tipo === 'tempo_esgotado') return { erro: M.confirmando };
    await ligar(ctx, db, cobrancaId, null);
    return { erro: e.tipo === 'recusado' ? M.recusada : M.tenteDeNovo };
  }
  return { ok: true, cobrancaId };
}
