/**
 * Planos e Cobrança, Entrega 3 (E3-03; Decisões 1, 5, 6, 10, 21, 26, 27 e 28): o pedido de pagamento da tela "Plano e
 * cobrança" (`/conta/pagamento`). A assinatura continua no nosso banco; o Asaas só cobra.
 *
 * Ordem de um pedido: confere (papel, Asaas disponível para o consultório, escolha, parcelas, Essencial que cabe) → relê no
 * Asaas a cobrança aberta e as da assinatura gravada (paga e ainda não aplicada: recusa sem apagar nada) → cria o
 * cliente no Asaas se não houver um neste ambiente (o CPF/CNPJ vai só ao Asaas, nunca ao banco) → apaga a assinatura antiga
 * do cartão (Decisão 27) → cancela a cobrança `periodo` aberta (Decisão 10) → grava a linha `criando` (o índice
 * `cobrancas_uma_aberta` barra o pedido em dobro) → chama o Asaas com `referencia = cobrancas.id` → liga a linha (`pendente`,
 * com os ids e o link da fatura) ou a leva a `falhou`. No prazo esgotado a linha fica `criando` e a conciliação (Task 6) a
 * recupera pela referência.
 *
 * Contextos: `cobrancas` só em `withTenant` com a sessão `nutri` (gatilho `cobrancas_regras`: ela só cria `criando`, só liga
 * a própria e só cancela uma aberta); `tenants` (a própria linha) é lida e, pelo `assinatura-asaas.ts`, gravada no contexto
 * vazio; `cobranca_config.consultorios_de_teste` e o e-mail da nutricionista (`user`) também no contexto vazio.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb, type Db, type Queryable } from '@/db/client';
import { cobrancaConfig, cobrancas, tenants, user } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { emProducao, getEnv } from '@/env';
import { agora as relogio } from '@/lib/agora';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { preencher } from '@/modules/assinatura/textos';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { CATALOGO, PLANOS, type EstadoAssinatura, type Plano } from '@/modules/planos/catalogo';
import { gravarAssinaturaAsaas, gravarClienteAsaas } from '@/modules/plataforma/assinatura-asaas';
import { criarClienteAsaas, ErroAsaas, type ClienteAsaas, type CobrancaAsaas, type FormaAsaas } from './asaas/cliente';
import { configDoAsaas, type AmbienteAsaas, type ConfigAsaas } from './asaas/config';
import { ajustesParaOPlano } from './cabe';
import { normalizarDocumento } from './documento';
import { CICLOS, FORMAS, MAX_PARCELAS, precoDoCiclo, VENCIMENTO_DA_COBRANCA_IMEDIATA_DIAS, type Ciclo, type Forma } from './regras/periodo';
import { statusDoAsaas, type StatusDaCobranca } from './regras/status';
import { MSG_COBRANCA as M } from './textos';

export type PedidoDePagamento = { plano: Plano; ciclo: Ciclo; forma: Forma; parcelas: number; documento?: string; nomeNaNota?: string };
export type ResultadoDoPagamento = { ok: true; cobrancaId: string } | { erro: string; pacientesAMais?: number };
export type DepsDoPagamento = {
  db?: Db;
  /** `null`: o Asaas não está configurado. Sem o campo, o do ambiente (`asaasDoApp`). */
  asaas?: ClienteAsaas | null;
  ambiente?: AmbienteAsaas;
  agora?: Date;
  emProducao?: boolean;
};

const ABERTAS: readonly StatusDaCobranca[] = ['criando', 'pendente', 'vencida'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORMA_NO_ASAAS: Record<Forma, FormaAsaas> = { cartao: 'CREDIT_CARD', pix: 'PIX', boleto: 'BOLETO' };
const ABERTA_NO_ASAAS = new Set(['PENDING', 'OVERDUE']);

// --- o Asaas do app e a Decisão 28 ---------------------------------------------------------------------------------------

export type AsaasDoApp = { cfg: ConfigAsaas | null; asaas: ClienteAsaas | null; emProducao: boolean };

/** A configuração do Asaas do processo (`ASAAS_*`), o cliente HTTP e se é a produção de verdade. */
export function asaasDoApp(): AsaasDoApp {
  const env = getEnv();
  const cfg = configDoAsaas(env);
  return { cfg, asaas: cfg ? criarClienteAsaas(cfg) : null, emProducao: emProducao(env) };
}

/**
 * Decisão 28 (rev. 10): sem o Asaas, falso; com o sandbox no servidor de produção, só os consultórios da lista
 * `cobranca_config.consultorios_de_teste`; nos outros casos, verdadeiro. A tela, o link do plano e os jobs (Task 6) usam.
 */
export function pagamentoLiberado(tenantId: string, i: { asaas: Pick<ConfigAsaas, 'ambiente'> | null; emProducao: boolean; consultoriosDeTeste: readonly string[] }): boolean {
  if (!i.asaas) return false;
  if (i.asaas.ambiente === 'sandbox' && i.emProducao) return i.consultoriosDeTeste.includes(tenantId);
  return true;
}

export async function lerConsultoriosDeTeste(q: Queryable): Promise<string[]> {
  const [c] = await q.select({ lista: cobrancaConfig.consultoriosDeTeste }).from(cobrancaConfig).limit(1);
  return c?.lista ?? [];
}

/** `pagamentoLiberado` lendo a lista só quando ela decide (sandbox em produção). */
export async function pagamentoLiberadoPara(tenantId: string, i: { asaas: Pick<ConfigAsaas, 'ambiente'> | null; emProducao: boolean }, db: Db = getDb()): Promise<boolean> {
  const precisaDaLista = i.asaas?.ambiente === 'sandbox' && i.emProducao;
  return pagamentoLiberado(tenantId, { ...i, consultoriosDeTeste: precisaDaLista ? await lerConsultoriosDeTeste(db) : [] });
}

// --- leituras -------------------------------------------------------------------------------------------------------------

type Conta = {
  nome: string;
  estado: EstadoAssinatura;
  plano: string | null;
  periodoFim: string | null;
  ciclo: string | null;
  planoProximo: string | null;
  cicloProximo: string | null;
  dadosEliminadosEm: Date | null;
  asaasAmbiente: string | null;
  asaasClienteId: string | null;
  asaasAssinaturaId: string | null;
};

async function lerConta(db: Db, tenantId: string): Promise<Conta | null> {
  const [t] = await db
    .select({
      nome: tenants.nomeExibicao,
      estado: tenants.assinaturaEstado,
      plano: tenants.plano,
      periodoFim: tenants.assinaturaPeriodoFim,
      ciclo: tenants.assinaturaCiclo,
      planoProximo: tenants.assinaturaPlanoProximo,
      cicloProximo: tenants.assinaturaCicloProximo,
      dadosEliminadosEm: tenants.dadosEliminadosEm,
      asaasAmbiente: tenants.asaasAmbiente,
      asaasClienteId: tenants.asaasClienteId,
      asaasAssinaturaId: tenants.asaasAssinaturaId,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return t ? { ...t, estado: t.estado as EstadoAssinatura } : null;
}

type Linha = typeof cobrancas.$inferSelect;

/** A cobrança `periodo` aberta do consultório no ambiente (no máximo uma, pelo índice `cobrancas_uma_aberta`). */
async function periodoAberto(ctx: TenantContext, ambiente: AmbienteAsaas, db: Db): Promise<Linha | null> {
  const [l] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select()
        .from(cobrancas)
        .where(and(eq(cobrancas.tenantId, ctx.tenantId), eq(cobrancas.ambiente, ambiente), eq(cobrancas.tipo, 'periodo'), inArray(cobrancas.status, [...ABERTAS])))
        .limit(1),
    db,
  );
  return l ?? null;
}

export type CobrancaAberta = {
  id: string;
  tipo: string;
  forma: Forma;
  valorCentavos: number;
  vencimento: string;
  linkFatura: string | null;
  status: StatusDaCobranca;
};

type DepsDaLeitura = { db?: Db; asaas?: ClienteAsaas | null; ambiente?: AmbienteAsaas | null };

function ambienteDe(deps: DepsDaLeitura): AmbienteAsaas | null {
  if (deps.ambiente !== undefined) return deps.ambiente;
  return configDoAsaas(getEnv())?.ambiente ?? null;
}

/** A cobrança aberta mais recente do consultório no ambiente (`criando`, `pendente` ou `vencida`; a `agendada` não conta). */
export async function cobrancaAberta(ctx: TenantContext, deps: DepsDaLeitura = {}): Promise<CobrancaAberta | null> {
  const ambiente = ambienteDe(deps);
  if (!ambiente || ctx.role !== 'nutri') return null;
  const [l] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ id: cobrancas.id, tipo: cobrancas.tipo, forma: cobrancas.forma, valorCentavos: cobrancas.valorCentavos, vencimento: cobrancas.vencimento, linkFatura: cobrancas.linkFatura, status: cobrancas.status })
        .from(cobrancas)
        .where(and(eq(cobrancas.tenantId, ctx.tenantId), eq(cobrancas.ambiente, ambiente), inArray(cobrancas.status, [...ABERTAS])))
        .orderBy(desc(cobrancas.createdAt))
        .limit(1),
    deps.db ?? getDb(),
  );
  return l ? { ...l, forma: l.forma as Forma, status: l.status as StatusDaCobranca } : null;
}

/** O QR e o "copia e cola" do PIX, só da própria cobrança aberta de PIX já ligada ao Asaas; qualquer falha → `null`. */
export async function pixDaCobranca(ctx: TenantContext, cobrancaId: string, deps: DepsDaLeitura = {}): Promise<{ imagemBase64: string; copiaECola: string } | null> {
  if (ctx.role !== 'nutri' || !UUID.test(cobrancaId)) return null;
  const ambiente = ambienteDe(deps);
  const asaas = deps.asaas !== undefined ? deps.asaas : asaasDoApp().asaas;
  if (!ambiente || !asaas) return null;
  const [l] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ asaasId: cobrancas.asaasId })
        .from(cobrancas)
        .where(and(eq(cobrancas.id, cobrancaId), eq(cobrancas.tenantId, ctx.tenantId), eq(cobrancas.ambiente, ambiente), eq(cobrancas.forma, 'pix'), inArray(cobrancas.status, ['pendente', 'vencida'])))
        .limit(1),
    deps.db ?? getDb(),
  );
  if (!l?.asaasId) return null;
  try {
    const { imagemBase64, copiaECola } = await asaas.qrCodePix(l.asaasId);
    return { imagemBase64, copiaECola };
  } catch (e) {
    if (e instanceof ErroAsaas) return null;
    throw e;
  }
}

// --- o pedido -------------------------------------------------------------------------------------------------------------

const ehPlano = (v: unknown): v is Plano => typeof v === 'string' && (PLANOS as readonly string[]).includes(v);
const ehCiclo = (v: unknown): v is Ciclo => typeof v === 'string' && (CICLOS as readonly string[]).includes(v);
const ehForma = (v: unknown): v is Forma => typeof v === 'string' && (FORMAS as readonly string[]).includes(v);

/** 1 fora do anual em cartão; de 1 a 3 no anual em cartão. */
export function parcelasValidas(forma: Forma, ciclo: Ciclo, parcelas: number): boolean {
  if (!Number.isInteger(parcelas) || parcelas < 1) return false;
  return forma === 'cartao' && ciclo === 'anual' ? parcelas <= MAX_PARCELAS : parcelas === 1;
}

/**
 * `novo`: o plano, o ciclo e a forma pedidos (teste, só exportar, encerrada ainda com os dados e ativa sem período, a de
 * ciclo nulo da admin, Decisão 21). `renovacao` (rev. 7): em atraso, ou ativa com a renovação aberta — só a forma e as
 * parcelas mudam. `null`: nada a cobrar agora (isenta, pausada, ativa em dia sem renovação aberta, dados eliminados).
 */
function modoDoPedido(t: Conta, aberta: Linha | null): 'novo' | 'renovacao' | null {
  switch (t.estado) {
    case 'teste':
    case 'so_exportar':
      return 'novo';
    case 'encerrada':
      return t.dadosEliminadosEm ? null : 'novo';
    case 'ativa':
      if (!t.periodoFim) return 'novo';
      return aberta ? 'renovacao' : null;
    case 'em_atraso':
      return 'renovacao';
    default:
      return null;
  }
}

const maior = (a: string, b: string) => (a > b ? a : b);

function ehUnicaVioladaDaAberta(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; e && typeof e === 'object' && i < 5; i++) {
    const pg = e as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (pg.code === '23505') return true;
    e = pg.cause;
  }
  return false;
}

/** O erro do Asaas na tela: recusa → "recusou"; o resto (fora do ar, chave, não achado) → "tente de novo". */
const mensagemDoErro = (e: ErroAsaas) => (e.tipo === 'recusado' ? M.recusada : M.tenteDeNovo);

/**
 * Cancela a cobrança `periodo` aberta no Asaas (o parcelamento, parcela por parcela) e na linha. 404 conta como feito
 * (a assinatura apagada leva as pendentes dela). Devolve `false` se o Asaas não cancelou: nada novo é criado.
 */
async function cancelarAberta(ctx: TenantContext, asaas: ClienteAsaas, l: Linha, db: Db): Promise<boolean> {
  try {
    if (l.asaasParcelamentoId) {
      const parcelas = await asaas.cobrancasDoParcelamento(l.asaasParcelamentoId);
      for (const p of parcelas) if (!p.excluida && ABERTA_NO_ASAAS.has(p.status)) await apagarCobranca(asaas, p.id);
    } else if (l.asaasId) {
      await apagarCobranca(asaas, l.asaasId);
    }
  } catch (e) {
    if (e instanceof ErroAsaas) return false;
    throw e;
  }
  await withTenant(
    ctx,
    (tx) => tx.update(cobrancas).set({ status: 'cancelada', updatedAt: new Date() }).where(and(eq(cobrancas.id, l.id), eq(cobrancas.status, l.status))),
    db,
  );
  return true;
}

async function apagarCobranca(asaas: ClienteAsaas, id: string): Promise<void> {
  try {
    await asaas.cancelarCobranca(id);
  } catch (e) {
    if (e instanceof ErroAsaas && e.tipo === 'nao_encontrado') return;
    throw e;
  }
}

/**
 * (revisão final) Alguma cobrança que o pedido apagaria já foi paga no Asaas e ainda não foi aplicada aqui (o webhook não
 * chegou)? Relê a `periodo` aberta e as linhas ainda não pagas da assinatura gravada (`agendada`, `pendente`, `vencida`).
 * Paga → o pedido é recusado sem apagar nada: a assinatura e a linha ficam como estão, e o job do webhook (ou a conciliação)
 * aplica o pagamento como de costume. Sem isto, apagar a assinatura antes faria o pagamento virar `duplicidade` (Decisão 27).
 * `erro`: o Asaas não respondeu, nada é apagado.
 */
async function jaPagaNoAsaas(ctx: TenantContext, asaas: ClienteAsaas, ambiente: AmbienteAsaas, aberta: Linha | null, assinaturaId: string | null, db: Db): Promise<boolean | 'erro'> {
  const aReler: Linha[] = aberta ? [aberta] : [];
  if (assinaturaId) {
    const daAssinatura = await withTenant(
      ctx,
      (tx) =>
        tx
          .select()
          .from(cobrancas)
          .where(and(eq(cobrancas.tenantId, ctx.tenantId), eq(cobrancas.ambiente, ambiente), eq(cobrancas.asaasAssinaturaId, assinaturaId), inArray(cobrancas.status, ['agendada', 'pendente', 'vencida']))),
      db,
    );
    for (const l of daAssinatura) if (!aReler.some((a) => a.id === l.id)) aReler.push(l);
  }
  try {
    for (const l of aReler) {
      const doAsaas = l.asaasParcelamentoId ? await asaas.cobrancasDoParcelamento(l.asaasParcelamentoId) : l.asaasId ? [await lerOuNada(asaas, l.asaasId)] : [];
      if (doAsaas.some((c) => c !== null && statusDoAsaas(c) === 'paga')) return true;
    }
  } catch (e) {
    if (e instanceof ErroAsaas) return 'erro';
    throw e;
  }
  return false;
}

/** 404: a cobrança não existe mais no Asaas (a assinatura apagada leva as pendentes), então não está paga. */
async function lerOuNada(asaas: ClienteAsaas, id: string): Promise<CobrancaAsaas | null> {
  try {
    return await asaas.lerCobranca(id);
  } catch (e) {
    if (e instanceof ErroAsaas && e.tipo === 'nao_encontrado') return null;
    throw e;
  }
}

/** A linha `criando` ligada ao Asaas (`pendente`) ou levada a `falhou`, só se ainda estiver `criando`. */
async function ligar(ctx: TenantContext, db: Db, id: string, c: CobrancaAsaas | null, assinaturaId: string | null = null): Promise<void> {
  const set = c
    ? { status: 'pendente', asaasId: c.id, asaasParcelamentoId: c.parcelamentoId, asaasAssinaturaId: assinaturaId ?? c.assinaturaId, linkFatura: c.linkFatura, updatedAt: new Date() }
    : { status: 'falhou', updatedAt: new Date() };
  await withTenant(ctx, (tx) => tx.update(cobrancas).set(set).where(and(eq(cobrancas.id, id), eq(cobrancas.status, 'criando'))), db);
}

export async function iniciarPagamento(ctx: TenantContext, p: PedidoDePagamento, deps: DepsDoPagamento = {}): Promise<ResultadoDoPagamento> {
  if (ctx.role !== 'nutri' || !ctx.actorUserId) return { erro: M.soANutricionista };
  const db = deps.db ?? getDb();
  const doApp = deps.asaas === undefined ? asaasDoApp() : null;
  const asaas = deps.asaas !== undefined ? deps.asaas : doApp!.asaas;
  const ambiente = deps.ambiente ?? doApp?.cfg?.ambiente ?? null;
  if (!asaas || !ambiente) return { erro: M.indisponivel };
  if (!(await pagamentoLiberadoPara(ctx.tenantId, { asaas: { ambiente }, emProducao: deps.emProducao ?? doApp?.emProducao ?? false }, db))) return { erro: M.indisponivel };
  if (!ehPlano(p.plano) || !ehCiclo(p.ciclo) || !ehForma(p.forma)) return { erro: M.escolhaInvalida };

  const t = await lerConta(db, ctx.tenantId);
  if (!t) return { erro: M.naoPodePagarAgora };
  const hoje = hojeNoFuso(FUSO_DA_COBRANCA, deps.agora ?? relogio());
  const aberta = await periodoAberto(ctx, ambiente, db);
  const modo = modoDoPedido(t, aberta);
  if (!modo) return { erro: M.naoPodePagarAgora };

  // rev. 7: na renovação, o plano e o ciclo são os dela (da cobrança aberta; sem ela, os agendados ou os atuais)
  const plano: Plano | null = modo === 'novo' ? p.plano : ([aberta?.plano, t.planoProximo, t.plano].find(ehPlano) ?? null);
  const ciclo: Ciclo = modo === 'novo' ? p.ciclo : ([aberta?.ciclo, t.cicloProximo, t.ciclo].find(ehCiclo) ?? p.ciclo);
  if (!plano) return { erro: M.naoPodePagarAgora };
  if (!parcelasValidas(p.forma, ciclo, p.parcelas)) return { erro: M.parcelasInvalidas };
  if (modo === 'novo' && plano === 'essencial') {
    const { pacientesAMais } = await withTenant(ctx, (tx) => ajustesParaOPlano(tx, ctx.tenantId, 'essencial'), db);
    if (pacientesAMais > 0) return { erro: preencher(M.essencialNaoCabe, { n: pacientesAMais }), pacientesAMais };
  }
  // a cobrança que ainda está sendo criada (prazo esgotado): a conciliação a resolve; nada de outra por cima
  if (aberta?.status === 'criando') return { erro: M.confirmando };

  const mesmoAmbiente = t.asaasAmbiente === ambiente;
  // (revisão final) antes de apagar qualquer coisa: o que seria apagado já foi pago no Asaas?
  const paga = await jaPagaNoAsaas(ctx, asaas, ambiente, aberta, mesmoAmbiente ? t.asaasAssinaturaId : null, db);
  if (paga === 'erro') return { erro: M.tenteDeNovo };
  if (paga) return { erro: M.pagamentoJaRecebido };

  let clienteId = mesmoAmbiente ? t.asaasClienteId : null;
  if (!clienteId) {
    const doc = normalizarDocumento(p.documento ?? '');
    if (!doc) return { erro: M.documentoInvalido };
    const [u] = await db.select({ email: user.email }).from(user).where(and(eq(user.id, ctx.actorUserId), eq(user.tenantId, ctx.tenantId)));
    if (!u) return { erro: M.soANutricionista };
    try {
      clienteId = (await asaas.criarCliente({ nome: p.nomeNaNota?.trim() || t.nome, cpfCnpj: doc.digitos, email: u.email, referencia: ctx.tenantId })).id;
    } catch (e) {
      if (e instanceof ErroAsaas) return { erro: mensagemDoErro(e) };
      throw e;
    }
    await gravarClienteAsaas(db, ctx.tenantId, ambiente, clienteId);
  }

  // Decisão 27 (rev. 2): uma assinatura viva por consultório; a do outro ambiente não vale aqui (rev. 14)
  const antiga = mesmoAmbiente ? t.asaasAssinaturaId : null;
  if (antiga) {
    try {
      await asaas.cancelarAssinatura(antiga);
    } catch (e) {
      if (!(e instanceof ErroAsaas)) throw e;
      if (e.tipo !== 'nao_encontrado') return { erro: M.tenteDeNovo };
    }
    await gravarAssinaturaAsaas(db, ctx.tenantId, null, { seFor: antiga });
  }
  if (aberta && !(await cancelarAberta(ctx, asaas, aberta, db))) return { erro: M.tenteDeNovo };

  const cartaoMensal = p.forma === 'cartao' && ciclo === 'mensal';
  // Decisão 5 (rev. 16): hoje + 3 (no mensal em cartão, hoje: as seguintes seguem esse dia); na renovação, não antes do fim do período
  const imediato = cartaoMensal ? hoje : somarDias(hoje, VENCIMENTO_DA_COBRANCA_IMEDIATA_DIAS);
  const vencimento = modo === 'renovacao' && t.periodoFim ? maior(t.periodoFim, imediato) : imediato;
  const valorCentavos = precoDoCiclo(plano, ciclo);

  let cobrancaId: string;
  try {
    const [l] = await withTenant(
      ctx,
      (tx) =>
        tx
          .insert(cobrancas)
          .values({ tenantId: ctx.tenantId, ambiente, tipo: 'periodo', plano, ciclo, forma: p.forma, parcelas: p.parcelas, valorCentavos, vencimento, status: 'criando', solicitadoPor: ctx.actorUserId })
          .returning({ id: cobrancas.id }),
      db,
    );
    cobrancaId = l.id;
  } catch (e) {
    if (ehUnicaVioladaDaAberta(e)) return { erro: M.confirmando };
    throw e;
  }

  const descricao = preencher(M.descricaoNoAsaas, { plano: CATALOGO[plano].nome });
  let assinaturaCriada = false;
  try {
    if (cartaoMensal) {
      const sub = await asaas.criarAssinatura({ clienteId, valorCentavos, proximoVencimento: vencimento, descricao, referencia: cobrancaId });
      assinaturaCriada = true;
      await gravarAssinaturaAsaas(db, ctx.tenantId, sub.id);
      // rev. 1: o Asaas já pode ter criado a do mês seguinte (40 dias antes); a da tela é a de menor vencimento
      const primeira = (await asaas.cobrancasDaAssinatura(sub.id)).filter((c) => !c.excluida).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0];
      if (!primeira) return { erro: M.confirmando };
      await ligar(ctx, db, cobrancaId, primeira, sub.id);
    } else {
      const c = await asaas.criarCobranca({ clienteId, forma: FORMA_NO_ASAAS[p.forma], valorCentavos, vencimento, descricao, referencia: cobrancaId, parcelas: p.parcelas });
      await ligar(ctx, db, cobrancaId, c);
    }
  } catch (e) {
    if (!(e instanceof ErroAsaas)) throw e;
    // pode ter sido feita no Asaas (ou a assinatura já existe): a linha fica `criando`, e a conciliação a acha pela referência
    if (e.tipo === 'tempo_esgotado' || assinaturaCriada) return { erro: M.confirmando };
    await ligar(ctx, db, cobrancaId, null);
    return { erro: mensagemDoErro(e) };
  }
  return { ok: true, cobrancaId };
}
