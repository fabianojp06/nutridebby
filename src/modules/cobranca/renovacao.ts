/**
 * Planos e Cobrança, Entrega 3 (E3-04, §12.5, Decisões 2, 3, 13, 14, 21, 27 e 28): a renovação, todo dia às 07:00 de
 * Brasília. PIX, boleto e anual no cartão: a cobrança do período seguinte nasce 10 dias antes do fim do período, com o
 * e-mail `cobranca_gerada`. Mensal no cartão: o Asaas cobra sozinho (assinatura); aqui só a troca de plano agendada muda o
 * valor (`atualizarAssinatura`), e a conta sem assinatura (vinda do PIX ou do boleto, ou retomada da pausa) ganha uma.
 *
 * Nunca cobrar duas vezes o mesmo período: só cria sem cobrança `periodo` aberta (o índice `cobrancas_uma_aberta` é a
 * última defesa), cada criação segue o caminho da tela (Task 5: insere `criando`, chama o Asaas com `referencia =
 * cobrancas.id`, liga a linha a `pendente`), a criação que estoura o prazo fica `criando` para a conciliação achar pela
 * referência, e uma assinatura nova só nasce depois de conferir que não há outra viva (Decisão 27). O pagamento move o
 * período (`aplicar.ts`): a conta renovada sai da janela dos 10 dias e não é cobrada de novo.
 *
 * Contextos (regra 1 do CLAUDE.md): a lista das contas lê `tenants` entre consultórios no `db` sem contexto (só ids e o nome);
 * cada conta é lida e as `cobrancas` gravadas em `withTenant` com o papel `worker`; a assinatura do Asaas e o agendamento
 * em `tenants` só por `src/modules/plataforma/assinatura-asaas.ts`, no contexto vazio. Nenhuma chamada ao Asaas dentro de
 * transação. O log leva só o id do consultório e o nome do erro.
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm';
import { fromDrizzle } from 'pg-boss';
import type { Db, Tx } from '@/db/client';
import { cobrancas, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { enqueueEmail } from '@/email/queue';
import type { EmailMessage } from '@/email/types';
import { getWorkerEnv } from '@/env';
import { getBoss } from '@/jobs/boss';
import { logger, nomeDoErro } from '@/lib/logger';
import { urlDoApp } from '@/lib/url-do-app';
import { emailsDaNutri } from '@/modules/agenda/aviso-nutri';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { preencher } from '@/modules/assinatura/textos';
import { formatarData, hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { CATALOGO, formatarPreco, LIMITE_PACIENTES_ESSENCIAL, PLANOS, type Plano } from '@/modules/planos/catalogo';
import { gravarAssinaturaAsaas, limparAgendamento } from '@/modules/plataforma/assinatura-asaas';
import { aplicarSituacaoDaCobranca, type JobDaCobranca } from './aplicar';
import { ErroAsaas, type ClienteAsaas, type CobrancaAsaas, type FormaAsaas } from './asaas/cliente';
import type { AmbienteAsaas } from './asaas/config';
import { ajustesParaOPlano } from './cabe';
import { lerConsultoriosDeTeste, pagamentoLiberado } from './pagamento';
import { ANTECEDENCIA_DA_RENOVACAO_DIAS, CICLOS, FORMAS, MAX_PARCELAS, precoDoCiclo, VENCIMENTO_DA_COBRANCA_IMEDIATA_DIAS, type Ciclo, type Forma } from './regras/periodo';
import type { StatusDaCobranca } from './regras/status';
import { MSG_COBRANCA as M } from './textos';

export type DepsDaRenovacao = {
  asaas: ClienteAsaas;
  ambiente: AmbienteAsaas;
  /** O e-mail na transação (padrão: `enqueueEmail` com o tenant). */
  enfileirar?: (msg: EmailMessage, tx: Tx) => Promise<unknown>;
  /** O job na transação (padrão: `boss.send` com `fromDrizzle(tx)`), para a aplicação da cobrança da assinatura. */
  enfileirarJob?: (job: JobDaCobranca, tx: Tx) => Promise<unknown>;
  /** APP_URL dos links dos e-mails (padrão: o do worker). */
  appUrl?: string;
  /** Decisão 28: com o sandbox no servidor de produção, só os consultórios de teste. Padrão: falso. */
  emProducao?: boolean;
};

export type ResultadoDaRenovacao = { criadas: number; atualizadas: number; trocasRecusadas: number; falhas: { tenantId: string; nome: string }[] };

const ABERTAS: readonly StatusDaCobranca[] = ['criando', 'pendente', 'vencida'];
const ABERTA_NO_ASAAS = new Set(['PENDING', 'OVERDUE']);
const FORMA_NO_ASAAS: Record<Forma, FormaAsaas> = { cartao: 'CREDIT_CARD', pix: 'PIX', boleto: 'BOLETO' };
const LINK_DO_PAGAMENTO = '/conta/pagamento';

const ehPlano = (v: unknown): v is Plano => typeof v === 'string' && (PLANOS as readonly string[]).includes(v);
const ehCiclo = (v: unknown): v is Ciclo => typeof v === 'string' && (CICLOS as readonly string[]).includes(v);
const ehForma = (v: unknown): v is Forma => typeof v === 'string' && (FORMAS as readonly string[]).includes(v);
const maior = (a: string, b: string) => (a > b ? a : b);

type Linha = typeof cobrancas.$inferSelect;

/** O que cada passo da conta precisa: o banco, o relógio, o Asaas e as filas. */
type Ctx = {
  db: Db;
  agora: Date;
  hoje: string;
  asaas: ClienteAsaas;
  ambiente: AmbienteAsaas;
  /** O de `deps`; sem ele, `enfileirarDe` usa o `enqueueEmail` com o tenant da conta. */
  enfileirar: ((msg: EmailMessage, tx: Tx) => Promise<unknown>) | undefined;
  enfileirarJob: (job: JobDaCobranca, tx: Tx) => Promise<unknown>;
  appUrl: () => string;
};

/** O e-mail na transação da conta (`enqueueEmail` com o tenant, salvo o de `deps`). */
const enfileirarDe = (c: Pick<Ctx, 'enfileirar'>, tenantId: string) => c.enfileirar ?? ((msg: EmailMessage, tx: Tx) => enqueueEmail(msg, { tx, tenantId }));

export function contextoDoWorker(deps: Omit<DepsDaRenovacao, 'emProducao'>, db: Db, agora: Date): Ctx {
  return {
    db,
    agora,
    hoje: hojeNoFuso(FUSO_DA_COBRANCA, agora),
    asaas: deps.asaas,
    ambiente: deps.ambiente,
    enfileirar: deps.enfileirar,
    enfileirarJob:
      deps.enfileirarJob ??
      (async (j, tx) => {
        const id = await (await getBoss()).send(j.fila, j.dados, { db: fromDrizzle(tx, sql) });
        if (!id) throw new Error(`A fila ${j.fila} recusou o job`);
      }),
    appUrl: () => deps.appUrl ?? getWorkerEnv().APP_URL,
  };
}

const doWorker = (tenantId: string): TenantContext => ({ tenantId, role: 'worker' });

/** As contas que a renovação olha hoje (sem contexto, entre consultórios: só id e nome). */
async function contasDoDia(db: Db, ambiente: AmbienteAsaas, hoje: string) {
  return db
    .select({ id: tenants.id, nome: tenants.nomeExibicao })
    .from(tenants)
    .where(
      and(
        eq(tenants.status, 'ativa'),
        inArray(tenants.assinaturaEstado, ['ativa', 'em_atraso']),
        isNotNull(tenants.assinaturaPeriodoFim),
        lte(tenants.assinaturaPeriodoFim, somarDias(hoje, ANTECEDENCIA_DA_RENOVACAO_DIAS)),
        isNotNull(tenants.assinaturaCiclo),
        isNotNull(tenants.assinaturaForma),
        isNull(tenants.assinaturaRenovacaoCanceladaEm),
        eq(tenants.asaasAmbiente, ambiente),
        isNotNull(tenants.asaasClienteId),
      ),
    )
    .orderBy(tenants.id);
}

export async function rodarRenovacoes(db: Db, agora: Date, deps: DepsDaRenovacao): Promise<ResultadoDaRenovacao> {
  const c = contextoDoWorker(deps, db, agora);
  const r: ResultadoDaRenovacao = { criadas: 0, atualizadas: 0, trocasRecusadas: 0, falhas: [] };
  const emProducao = deps.emProducao ?? false;
  const consultoriosDeTeste = deps.ambiente === 'sandbox' && emProducao ? await lerConsultoriosDeTeste(db) : [];

  for (const conta of await contasDoDia(db, deps.ambiente, c.hoje)) {
    if (!pagamentoLiberado(conta.id, { asaas: { ambiente: deps.ambiente }, emProducao, consultoriosDeTeste })) continue;
    try {
      const d = await renovarConta(c, conta.id, false);
      r.criadas += d.criadas;
      r.atualizadas += d.atualizadas;
      if (d.trocaRecusada) r.trocasRecusadas++;
      if (d.falhou) r.falhas.push({ tenantId: conta.id, nome: conta.nome });
    } catch (err) {
      logger.warn({ tenantId: conta.id, erro: nomeDoErro(err) }, 'renovação da cobrança: a conta falhou; tenta de novo amanhã');
      r.falhas.push({ tenantId: conta.id, nome: conta.nome });
    }
  }
  return r;
}

type Estado = {
  nome: string;
  plano: Plano;
  periodoFim: string;
  ciclo: Ciclo;
  forma: Forma;
  proximo: Plano | null;
  cicloR: Ciclo;
  formaR: Forma;
  clienteId: string;
  assinaturaId: string | null;
  aberta: Linha | null;
  parcelasDaUltima: number | null;
  ajustes: { pacientesAMais: number; recepcaoAtiva: number } | null;
};

/** A conta relida na transação `worker`, com as condições da lista conferidas de novo; `null` = nada a fazer hoje. */
async function lerEstado(c: Ctx, tenantId: string): Promise<Estado | null> {
  return withTenant(
    doWorker(tenantId),
    async (tx) => {
      const [t] = await tx
        .select({
          status: tenants.status,
          nome: tenants.nomeExibicao,
          estado: tenants.assinaturaEstado,
          plano: tenants.plano,
          periodoFim: tenants.assinaturaPeriodoFim,
          ciclo: tenants.assinaturaCiclo,
          forma: tenants.assinaturaForma,
          planoProximo: tenants.assinaturaPlanoProximo,
          cicloProximo: tenants.assinaturaCicloProximo,
          formaProxima: tenants.assinaturaFormaProxima,
          canceladaEm: tenants.assinaturaRenovacaoCanceladaEm,
          ambiente: tenants.asaasAmbiente,
          clienteId: tenants.asaasClienteId,
          assinaturaId: tenants.asaasAssinaturaId,
        })
        .from(tenants)
        .where(eq(tenants.id, tenantId));
      if (!t || t.status !== 'ativa' || !['ativa', 'em_atraso'].includes(t.estado) || t.canceladaEm !== null) return null;
      if (t.ambiente !== c.ambiente || !t.clienteId || !t.periodoFim || !ehPlano(t.plano) || !ehCiclo(t.ciclo) || !ehForma(t.forma)) return null;
      if (c.hoje < somarDias(t.periodoFim, -ANTECEDENCIA_DA_RENOVACAO_DIAS)) return null;

      const [aberta] = await tx
        .select()
        .from(cobrancas)
        .where(and(eq(cobrancas.tenantId, tenantId), eq(cobrancas.ambiente, c.ambiente), eq(cobrancas.tipo, 'periodo'), inArray(cobrancas.status, [...ABERTAS])))
        .limit(1);
      const [ultima] = await tx
        .select({ parcelas: cobrancas.parcelas })
        .from(cobrancas)
        .where(and(eq(cobrancas.tenantId, tenantId), eq(cobrancas.tipo, 'periodo'), eq(cobrancas.status, 'paga'), eq(cobrancas.duplicidade, false), isNotNull(cobrancas.pagoEm)))
        .orderBy(desc(cobrancas.pagoEm))
        .limit(1);
      const proximo = ehPlano(t.planoProximo) && t.planoProximo !== t.plano ? t.planoProximo : null;
      // (rev. 8) a contagem passa pela RLS: na sessão `worker` do consultório, nunca no contexto vazio
      const ajustes = proximo ? await ajustesParaOPlano(tx, tenantId, proximo) : null;
      return {
        nome: t.nome,
        plano: t.plano,
        periodoFim: t.periodoFim,
        ciclo: t.ciclo,
        forma: t.forma,
        proximo,
        cicloR: ehCiclo(t.cicloProximo) ? t.cicloProximo : t.ciclo,
        formaR: ehForma(t.formaProxima) ? t.formaProxima : t.forma,
        clienteId: t.clienteId,
        assinaturaId: t.assinaturaId,
        aberta: aberta ?? null,
        parcelasDaUltima: ultima?.parcelas ?? null,
        ajustes,
      };
    },
    c.db,
  );
}

type DaConta = { criadas: number; atualizadas: number; trocaRecusada: boolean; falhou: boolean };

async function renovarConta(c: Ctx, tenantId: string, assinaturaJaApagada: boolean): Promise<DaConta> {
  const d: DaConta = { criadas: 0, atualizadas: 0, trocaRecusada: false, falhou: false };
  const e = await lerEstado(c, tenantId);
  if (!e) return d;

  const cabe = !e.ajustes || (e.ajustes.pacientesAMais === 0 && e.ajustes.recepcaoAtiva === 0);
  d.trocaRecusada = e.proximo !== null && !cabe;
  const planoR: Plano = e.proximo && cabe ? e.proximo : e.plano;
  const venceu = c.hoje >= e.periodoFim;
  const cartaoMensalR = e.formaR === 'cartao' && e.cicloR === 'mensal';

  if (cartaoMensalR && e.assinaturaId) {
    // Decisão 2: a assinatura do Asaas cobra sozinha; só a troca de plano agendada mexe nela
    if (e.proximo) d.atualizadas += await trocaNoCartao(c, tenantId, e, e.assinaturaId, cabe, venceu);
  } else if (e.assinaturaId) {
    // Decisão 13: do mensal no cartão para outra forma ou para o anual. A assinatura sai antes (e o que ela já cobrou é
    // relido e aplicado); a renovação recomeça com a conta relida, sem a assinatura
    if (assinaturaJaApagada) return d;
    await apagarAssinatura(c, tenantId, e.assinaturaId);
    return renovarConta(c, tenantId, true);
  } else if (e.aberta) {
    // (rev. 12, Decisão 14) a descida agendada que passou a caber troca a cobrança aberta que o sistema gerou pelo plano atual
    const a = e.aberta;
    const trocavel = a.status !== 'criando' && a.solicitadoPor === null && a.asaasAssinaturaId === null && e.proximo !== null && cabe && a.plano !== e.proximo;
    if (trocavel && (await cancelarAberta(c, tenantId, a))) {
      const r = await criar(c, tenantId, e, { plano: planoR, aviso: null });
      if (r === 'criada' || r === 'confirmando') d.atualizadas++;
      if (r === 'falhou') d.falhou = true;
    }
  } else {
    const aviso = d.trocaRecusada && !venceu ? motivoDaTroca(e.ajustes!) : null;
    const r = await criar(c, tenantId, e, { plano: planoR, aviso });
    if (r === 'criada' || r === 'confirmando') d.criadas++;
    if (r === 'falhou') d.falhou = true;
  }

  // Decisão 14: no vencimento, a descida que não coube sai do agendamento; vale o plano atual, que é o que ela usa
  if (d.trocaRecusada && venceu) await limparAgendamento(c.db, tenantId);
  return d;
}

/** O que ajustar para a descida caber (§12.8), nas frases de `MSG_COBRANCA`. */
function motivoDaTroca(a: { pacientesAMais: number; recepcaoAtiva: number }): string {
  const partes: string[] = [];
  if (a.pacientesAMais > 0) partes.push(preencher(M.motivoNaoCabeEssencial, { n: a.pacientesAMais + LIMITE_PACIENTES_ESSENCIAL }));
  if (a.recepcaoAtiva > 0) partes.push(M.motivoRecepcaoAtiva);
  return partes.join(' ');
}

/**
 * Cria a cobrança da renovação pelo caminho da tela (Task 5): insere `criando`, chama o Asaas com `referencia =
 * cobrancas.id` e liga a linha a `pendente`, com os e-mails na mesma transação da ligação. `confirmando` = a linha ficou
 * `criando` (prazo esgotado, ou a assinatura já existe): a conciliação a liga pela referência.
 */
async function criar(c: Ctx, tenantId: string, e: Estado, i: { plano: Plano; aviso: string | null }): Promise<'criada' | 'confirmando' | 'falhou' | 'nada'> {
  const cartaoMensal = e.formaR === 'cartao' && e.cicloR === 'mensal';
  // Decisão 5 e (rev. 7): vence no fim do período, nunca antes de hoje + 3 (no mensal em cartão, nunca antes de hoje)
  const imediato = cartaoMensal ? c.hoje : somarDias(c.hoje, VENCIMENTO_DA_COBRANCA_IMEDIATA_DIAS);
  const vencimento = maior(e.periodoFim, imediato);
  // Decisão 3: no anual em cartão, as parcelas da última paga (1 a 3); nas outras formas, 1
  const parcelas = e.formaR === 'cartao' && e.cicloR === 'anual' ? Math.min(Math.max(e.parcelasDaUltima ?? 1, 1), MAX_PARCELAS) : 1;
  const valorCentavos = precoDoCiclo(i.plano, e.cicloR);
  const w = doWorker(tenantId);

  let id: string;
  try {
    const l = await withTenant(
      w,
      async (tx) => {
        // (integração, Decisão 11) a mesma trava da troca de plano (`troca.ts`): a conta `FOR NO KEY UPDATE` e nenhuma
        // cobrança aberta do ambiente, de qualquer tipo. Com a diferença da subida em aberto, a renovação espera (sairia
        // no plano antigo); ela é paga ou cancelada pela conciliação, e a renovação do dia seguinte sai no plano certo
        await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantId)).for('no key update');
        const [outra] = await tx
          .select({ id: cobrancas.id })
          .from(cobrancas)
          .where(and(eq(cobrancas.tenantId, tenantId), eq(cobrancas.ambiente, c.ambiente), inArray(cobrancas.status, [...ABERTAS])))
          .limit(1);
        if (outra) return null;
        const [nova] = await tx
          .insert(cobrancas)
          .values({ tenantId, ambiente: c.ambiente, tipo: 'periodo', plano: i.plano, ciclo: e.cicloR, forma: e.formaR, parcelas, valorCentavos, vencimento, status: 'criando', solicitadoPor: null })
          .returning({ id: cobrancas.id });
        return nova;
      },
      c.db,
    );
    if (!l) return 'nada';
    id = l.id;
  } catch (err) {
    if (ehUnicaViolada(err)) return 'nada'; // outra cobrança aberta nasceu no meio (a tela): nada por cima
    throw err;
  }

  const descricao = preencher(M.descricaoNoAsaas, { plano: CATALOGO[i.plano].nome });
  let cobranca: CobrancaAsaas;
  let assinaturaId: string | null = null;
  try {
    if (cartaoMensal) {
      const sub = await c.asaas.criarAssinatura({ clienteId: e.clienteId, valorCentavos, proximoVencimento: vencimento, descricao, referencia: id });
      assinaturaId = sub.id;
      // Decisão 27: só grava se nenhuma outra foi gravada no meio; senão, esta sai e a linha não vale
      if (!(await gravarAssinaturaAsaas(c.db, tenantId, sub.id, { seFor: null }))) {
        await c.asaas.cancelarAssinatura(sub.id);
        await ligar(c, tenantId, id, null);
        return 'nada';
      }
      // rev. 1: o Asaas já pode ter criado a do mês seguinte (40 dias antes); a desta renovação é a de menor vencimento
      const primeira = (await c.asaas.cobrancasDaAssinatura(sub.id)).filter((p) => !p.excluida).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0];
      if (!primeira) return 'confirmando';
      cobranca = primeira;
    } else {
      cobranca = await c.asaas.criarCobranca({ clienteId: e.clienteId, forma: FORMA_NO_ASAAS[e.formaR], valorCentavos, vencimento, descricao, referencia: id, parcelas });
    }
  } catch (err) {
    if (!(err instanceof ErroAsaas)) throw err;
    logger.warn({ tenantId, operacao: err.operacao, tipo: err.tipo }, 'renovação da cobrança: o Asaas não criou a cobrança');
    // pode ter sido feita no Asaas (ou a assinatura já existe): a linha fica `criando`, e a conciliação a acha pela referência
    if (err.tipo === 'tempo_esgotado' || assinaturaId) return 'confirmando';
    await ligar(c, tenantId, id, null);
    return 'falhou';
  }

  const forma = e.formaR;
  await withTenant(
    w,
    async (tx) => {
      const ligada = await ligarNaTx(tx, id, cobranca, assinaturaId, c.agora);
      if (!ligada) return;
      const link = urlDoApp(c.appUrl(), LINK_DO_PAGAMENTO);
      const enfileirar = enfileirarDe(c, tenantId);
      for (const para of await emailsDaNutri(tx, tenantId)) {
        await enfileirar({ tipo: 'cobranca_gerada', para, consultorio: e.nome, valor: formatarPreco(valorCentavos), vencimento: formatarData(vencimento), forma, link }, tx);
        if (i.aviso && e.proximo)
          await enfileirar({ tipo: 'troca_nao_aplicada', para, consultorio: e.nome, plano: CATALOGO[e.proximo].nome, motivo: i.aviso, ate: formatarData(e.periodoFim) }, tx);
      }
    },
    c.db,
  );
  return 'criada';
}

async function ligarNaTx(tx: Tx, id: string, cobr: CobrancaAsaas | null, assinaturaId: string | null, agora: Date): Promise<boolean> {
  const set = cobr
    ? { status: 'pendente', asaasId: cobr.id, asaasParcelamentoId: cobr.parcelamentoId, asaasAssinaturaId: assinaturaId ?? cobr.assinaturaId, linkFatura: cobr.linkFatura, updatedAt: agora }
    : { status: 'falhou', updatedAt: agora };
  const r = await tx.update(cobrancas).set(set).where(and(eq(cobrancas.id, id), eq(cobrancas.status, 'criando'))).returning({ id: cobrancas.id });
  return r.length > 0;
}

const ligar = (c: Ctx, tenantId: string, id: string, cobr: CobrancaAsaas | null) => withTenant(doWorker(tenantId), (tx) => ligarNaTx(tx, id, cobr, null, c.agora), c.db);

function ehUnicaViolada(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; e && typeof e === 'object' && i < 5; i++) {
    const pg = e as { code?: unknown; cause?: unknown };
    if (pg.code === '23505') return true;
    e = pg.cause;
  }
  return false;
}

/** Apaga uma cobrança no Asaas; 404 conta como feito (a assinatura apagada leva as pendentes dela). */
async function apagarCobranca(asaas: ClienteAsaas, id: string): Promise<void> {
  try {
    await asaas.cancelarCobranca(id);
  } catch (e) {
    if (e instanceof ErroAsaas && e.tipo === 'nao_encontrado') return;
    throw e;
  }
}

/**
 * Cancela uma cobrança aberta no Asaas (o parcelamento, parcela por parcela) e, se deu certo, na linha (`worker`, só se o
 * status ainda for o lido). Devolve `false` se o Asaas recusou (já paga, fora do ar): nada novo é criado por cima.
 */
export async function cancelarAberta(c: Pick<Ctx, 'db' | 'asaas' | 'agora'>, tenantId: string, l: Pick<Linha, 'id' | 'status' | 'asaasId' | 'asaasParcelamentoId'>): Promise<boolean> {
  try {
    if (l.asaasParcelamentoId) {
      for (const p of await c.asaas.cobrancasDoParcelamento(l.asaasParcelamentoId)) if (!p.excluida && ABERTA_NO_ASAAS.has(p.status)) await apagarCobranca(c.asaas, p.id);
    } else if (l.asaasId) {
      await apagarCobranca(c.asaas, l.asaasId);
    }
  } catch (e) {
    if (e instanceof ErroAsaas) return false;
    throw e;
  }
  const r = await withTenant(
    doWorker(tenantId),
    (tx) => tx.update(cobrancas).set({ status: 'cancelada', updatedAt: c.agora }).where(and(eq(cobrancas.id, l.id), eq(cobrancas.status, l.status))).returning({ id: cobrancas.id }),
    c.db,
  );
  return r.length > 0;
}

/** A cobrança relida no Asaas, ou `null` se ele não a conhece mais. */
export async function lerOuNada(asaas: ClienteAsaas, id: string): Promise<CobrancaAsaas | null> {
  try {
    return await asaas.lerCobranca(id);
  } catch (e) {
    if (e instanceof ErroAsaas && e.tipo === 'nao_encontrado') return null;
    throw e;
  }
}

/** Aplica a situação de uma cobrança relida no Asaas, na transação `worker` do consultório (Task 4). */
export function aplicar(c: Ctx, tenantId: string, cobr: CobrancaAsaas, parcelas?: readonly CobrancaAsaas[]) {
  return withTenant(
    doWorker(tenantId),
    (tx) => aplicarSituacaoDaCobranca(tx, tenantId, cobr, c.agora, { ambiente: c.ambiente, enfileirar: c.enfileirar, enfileirarJob: c.enfileirarJob, appUrl: c.appUrl(), parcelas }),
    c.db,
  );
}

/**
 * Decisão 27: apaga a assinatura do Asaas (404 = já apagada), tira o id da conta (só se ainda for ele) e relê no Asaas as
 * cobranças abertas dela no NutriDeby: a apagada vira `cancelada`, e a que já tinha sido paga é aplicada (quem pagou nunca
 * fica sem o período).
 */
export async function apagarAssinatura(c: Ctx, tenantId: string, assinaturaId: string): Promise<void> {
  try {
    await c.asaas.cancelarAssinatura(assinaturaId);
  } catch (e) {
    if (!(e instanceof ErroAsaas && e.tipo === 'nao_encontrado')) throw e;
  }
  await gravarAssinaturaAsaas(c.db, tenantId, null, { seFor: assinaturaId });
  const abertas = await withTenant(
    doWorker(tenantId),
    (tx) =>
      tx
        .select({ asaasId: cobrancas.asaasId })
        .from(cobrancas)
        .where(and(eq(cobrancas.tenantId, tenantId), eq(cobrancas.ambiente, c.ambiente), eq(cobrancas.asaasAssinaturaId, assinaturaId), inArray(cobrancas.status, ['agendada', 'pendente', 'vencida'])))
        .orderBy(asc(cobrancas.vencimento)),
    c.db,
  );
  for (const { asaasId } of abertas) {
    const cobr = asaasId ? await lerOuNada(c.asaas, asaasId) : null;
    if (cobr) await aplicar(c, tenantId, cobr);
  }
}

/**
 * Mensal no cartão com a descida agendada (Decisão 14). Cabe: o valor da assinatura passa ao do plano novo (o `PUT` só sai
 * se a cobrança aberta dela ainda não tiver o valor novo, então não se repete), e a linha dessa cobrança acompanha. Não
 * cabe: a cobrança aberta da assinatura ganha a linha (se ainda não tinha) com o plano atual, e o `troca_nao_aplicada` sai
 * na transação que muda o plano dessa linha — uma vez só. Devolve quantas assinaturas mudaram.
 */
async function trocaNoCartao(c: Ctx, tenantId: string, e: Estado, assinaturaId: string, cabe: boolean, venceu: boolean): Promise<number> {
  let pagamentos: CobrancaAsaas[];
  try {
    pagamentos = await c.asaas.cobrancasDaAssinatura(assinaturaId);
  } catch (err) {
    if (!(err instanceof ErroAsaas && err.tipo === 'nao_encontrado')) throw err;
    // a assinatura não existe mais no Asaas: o id sai, e a renovação de amanhã cria outra
    await gravarAssinaturaAsaas(c.db, tenantId, null, { seFor: assinaturaId });
    return 0;
  }
  const prox = pagamentos.filter((p) => !p.excluida && ABERTA_NO_ASAAS.has(p.status)).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0] ?? null;
  const daLinha = (id: string) => and(eq(cobrancas.tenantId, tenantId), eq(cobrancas.ambiente, c.ambiente), eq(cobrancas.asaasId, id), inArray(cobrancas.status, ['agendada', 'pendente', 'vencida']));

  if (cabe && e.proximo) {
    const novo = precoDoCiclo(e.proximo, 'mensal');
    let mudou = 0;
    if (!prox || prox.valorCentavos !== novo) {
      await c.asaas.atualizarAssinatura(assinaturaId, { valorCentavos: novo });
      mudou = 1;
    }
    if (prox) {
      const plano = e.proximo;
      await withTenant(doWorker(tenantId), (tx) => tx.update(cobrancas).set({ plano, valorCentavos: novo, updatedAt: c.agora }).where(daLinha(prox.id)), c.db);
    }
    return mudou;
  }

  if (!prox || venceu || !e.proximo || !e.ajustes) return 0;
  await aplicar(c, tenantId, prox);
  const proximo = e.proximo;
  const motivo = motivoDaTroca(e.ajustes);
  await withTenant(
    doWorker(tenantId),
    async (tx) => {
      const marcada = await tx
        .update(cobrancas)
        .set({ plano: e.plano, updatedAt: c.agora })
        .where(and(daLinha(prox.id), ne(cobrancas.plano, e.plano)))
        .returning({ id: cobrancas.id });
      if (!marcada.length) return;
      const enfileirar = enfileirarDe(c, tenantId);
      for (const para of await emailsDaNutri(tx, tenantId))
        await enfileirar({ tipo: 'troca_nao_aplicada', para, consultorio: e.nome, plano: CATALOGO[proximo].nome, motivo, ate: formatarData(e.periodoFim) }, tx);
    },
    c.db,
  );
  return 0;
}
