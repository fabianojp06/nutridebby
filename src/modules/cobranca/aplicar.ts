/**
 * Planos e Cobrança, Entrega 3 (E3-02, Decisões 3, 4, 9, 15, 16, 22, 26 e 27): a situação de uma cobrança relida no Asaas
 * aplicada ao NutriDeby. Usada pelo job do evento do webhook (`eventos-job.ts`) e pela conciliação (Task 6), sempre dentro
 * de `withTenant({ tenantId, role: 'worker' })`.
 *
 * Idempotência (Review Focus 1): a conta é travada `FOR NO KEY UPDATE` ANTES de a cobrança ser lida (dois jobs da mesma
 * cobrança andam em fila, e o segundo lê o que o primeiro gravou), o status só avança (`podeIrPara`) e o UPDATE da cobrança
 * é condicional ao status lido (`… where status = <lido> returning`): só quem muda o status move a assinatura. O
 * `CONFIRMED` seguido do `RECEIVED` da mesma cobrança, o evento repetido e o fora de ordem estendem o período uma vez só.
 *
 * Quem pagou nunca é bloqueado (Review Focus 2): a `so_exportar` e a `encerrada` sem eliminação voltam a `ativa` na hora; o
 * pagamento que não pode comprar período (dados já eliminados, cobrança cancelada paga com a conta em dia, assinatura antiga
 * do Asaas, conta isenta) fica `duplicidade` e vai ao resumo para o dono conferir e reembolsar.
 *
 * A assinatura (colunas protegidas de `tenants`) muda só com o marcador do motor (`ligarMarcadorDoMotor`; guarda em
 * `motor.test.ts`: só o motor e este arquivo o chamam). Nada do Asaas é chamado aqui: as chamadas externas vão por job
 * depois do commit (`asaas-nota`, `asaas-assinatura-valor`, `asaas-assinatura-cancelar`).
 */
import { and, desc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { fromDrizzle } from 'pg-boss';
import type { Tx } from '@/db/client';
import { cobrancas, tenants } from '@/db/schema';
import { enqueueEmail } from '@/email/queue';
import type { EmailMessage } from '@/email/types';
import { getWorkerEnv } from '@/env';
import { getBoss } from '@/jobs/boss';
import { urlDoApp } from '@/lib/url-do-app';
import { emailsDaNutri } from '@/modules/agenda/aviso-nutri';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { ligarMarcadorDoMotor } from '@/modules/assinatura/motor';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { formatarPreco, PLANOS, type EstadoAssinatura, type Plano } from '@/modules/planos/catalogo';
import type { CobrancaAsaas } from './asaas/cliente';
import type { AmbienteAsaas } from './asaas/config';
import { adicionarCiclo, periodoAposPagamento, precoDoCiclo, type Ciclo, type Forma } from './regras/periodo';
import { podeIrPara, statusDoAsaas, statusLocal, type StatusDaCobranca } from './regras/status';

export type ResultadoDaAplicacao = 'pago' | 'mudou' | 'sem_mudanca' | 'duplicidade' | 'desconhecida';

/** Os jobs que a aplicação enfileira na própria transação (o handler roda depois do commit). Payload só com ids. */
export type JobDaCobranca =
  | { fila: 'asaas-nota'; dados: { tenantId: string; cobrancaId: string } }
  | { fila: 'asaas-assinatura-valor'; dados: { tenantId: string } }
  | { fila: 'asaas-assinatura-cancelar'; dados: { tenantId: string; assinaturaId: string } };

export type DepsDaAplicacao = {
  ambiente: AmbienteAsaas;
  /** O e-mail na transação (padrão: `enqueueEmail` com o tenant). */
  enfileirar?: (msg: EmailMessage, tx: Tx) => Promise<unknown>;
  /** O job na transação (padrão: `boss.send` com `fromDrizzle(tx)`). */
  enfileirarJob?: (job: JobDaCobranca, tx: Tx) => Promise<unknown>;
  /** APP_URL dos links dos e-mails (padrão: o do worker). */
  appUrl?: string;
  /** (rev. 9) As parcelas do parcelamento, lidas no Asaas FORA da transação: o estorno só vale com todas estornadas. */
  parcelas?: readonly CobrancaAsaas[];
};

const ABERTAS: readonly StatusDaCobranca[] = ['criando', 'pendente', 'vencida'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK_DO_PAGAMENTO = '/conta/pagamento';

type Conta = Awaited<ReturnType<typeof travarConta>>;
type Linha = typeof cobrancas.$inferSelect;

async function travarConta(tx: Tx, tenantId: string) {
  // FOR NO KEY UPDATE (como o motor da E2): a próxima aplicação da mesma conta espera esta terminar
  const [t] = await tx
    .select({
      nome: tenants.nomeExibicao,
      estado: tenants.assinaturaEstado,
      plano: tenants.plano,
      periodoFim: tenants.assinaturaPeriodoFim,
      pausaDe: tenants.assinaturaPausaDe,
      ciclo: tenants.assinaturaCiclo,
      forma: tenants.assinaturaForma,
      planoProximo: tenants.assinaturaPlanoProximo,
      cicloProximo: tenants.assinaturaCicloProximo,
      formaProxima: tenants.assinaturaFormaProxima,
      primeiroPagamentoEm: tenants.assinaturaPrimeiroPagamentoEm,
      dadosEliminadosEm: tenants.dadosEliminadosEm,
      asaasAssinaturaId: tenants.asaasAssinaturaId,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .for('no key update');
  return t;
}

/**
 * A linha da cobrança: (rev. 9) pelo parcelamento quando há um (o `asaas_id` da 1ª parcela não é sobrescrito, Decisão 3),
 * senão pelo id do Asaas, senão pela referência (= `cobrancas.id`, a linha `criando` da tela ou da renovação que ainda não
 * gravou o id), e então grava os ids do Asaas.
 *
 * (revisão final) A linha é lida `FOR UPDATE` (a conta já está travada antes: a ordem tenants → cobrancas se mantém): sem a
 * trava, o passo 2 de `cancelarRenovacao` podia levá-la a `cancelada` entre esta leitura e o UPDATE condicional, que não
 * pegava linha, e o pagamento se perdia (`sem_mudanca`, evento ignorado, a conciliação não relê a `cancelada`). Com a trava,
 * ou o passo 2 espera e já encontra a linha `paga`, ou ela é lida `cancelada` e o pagamento segue a Decisão 9.
 */
async function acharLinha(tx: Tx, tenantId: string, ambiente: AmbienteAsaas, c: CobrancaAsaas): Promise<Linha | null> {
  const doConsultorio = and(eq(cobrancas.tenantId, tenantId), eq(cobrancas.ambiente, ambiente));
  if (c.parcelamentoId) {
    const [l] = await tx.select().from(cobrancas).where(and(doConsultorio, eq(cobrancas.asaasParcelamentoId, c.parcelamentoId))).limit(1).for('update');
    if (l) return l;
  }
  const [porId] = await tx.select().from(cobrancas).where(and(doConsultorio, eq(cobrancas.asaasId, c.id))).limit(1).for('update');
  if (porId) return porId;
  if (!c.referencia || !UUID.test(c.referencia)) return null;
  const [porRef] = await tx.select().from(cobrancas).where(and(doConsultorio, eq(cobrancas.id, c.referencia))).limit(1).for('update');
  // A linha já ligada a outra cobrança do Asaas só vale se for o mesmo parcelamento (a outra parcela). As cobranças de uma
  // assinatura repetem a referência dela (a linha da 1ª fatura): a do mês seguinte não pode cair na linha da 1ª (Task 6)
  if (!porRef) return null;
  const mesmoParcelamento = porRef.asaasParcelamentoId !== null && porRef.asaasParcelamentoId === c.parcelamentoId;
  if (porRef.asaasId !== null && porRef.asaasId !== c.id && !mesmoParcelamento) return null;
  const ids = {
    asaasId: porRef.asaasId ?? c.id,
    asaasParcelamentoId: porRef.asaasParcelamentoId ?? c.parcelamentoId,
    asaasAssinaturaId: porRef.asaasAssinaturaId ?? c.assinaturaId,
  };
  const [gravada] = await tx.update(cobrancas).set(ids).where(eq(cobrancas.id, porRef.id)).returning();
  return gravada ?? null;
}

/** O plano da cobrança da assinatura que o NutriDeby ainda não conhece: o agendado, o da conta ou o do preço mensal. */
function planoDaAssinatura(t: Conta, c: CobrancaAsaas): Plano {
  const conhecido = (p: string | null): p is Plano => p !== null && (PLANOS as readonly string[]).includes(p);
  if (conhecido(t.planoProximo)) return t.planoProximo;
  if (conhecido(t.plano)) return t.plano;
  return PLANOS.find((p) => precoDoCiclo(p, 'mensal') === c.valorCentavos) ?? 'essencial';
}

async function outraAberta(tx: Tx, l: Pick<Linha, 'id' | 'tenantId' | 'ambiente' | 'tipo'>): Promise<boolean> {
  const [o] = await tx
    .select({ id: cobrancas.id })
    .from(cobrancas)
    .where(and(eq(cobrancas.tenantId, l.tenantId), eq(cobrancas.ambiente, l.ambiente), eq(cobrancas.tipo, l.tipo), inArray(cobrancas.status, [...ABERTAS]), ne(cobrancas.id, l.id)))
    .limit(1);
  return o !== undefined;
}

/** O P0001 do gatilho do Essencial (0172) em qualquer nível da cadeia de `cause` (o Drizzle embrulha o erro do pg). */
function ehRecusaDoEssencial(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; e && typeof e === 'object' && i < 5; i++) {
    const pg = e as { code?: unknown; message?: unknown; cause?: unknown };
    if (pg.code === 'P0001' && pg.message === 'o plano Essencial não comporta os pacientes ativos do consultório') return true;
    e = pg.cause;
  }
  return false;
}

export async function aplicarSituacaoDaCobranca(tx: Tx, tenantId: string, c: CobrancaAsaas, agora: Date, deps: DepsDaAplicacao): Promise<ResultadoDaAplicacao> {
  const hoje = hojeNoFuso(FUSO_DA_COBRANCA, agora);
  const enfileirar = deps.enfileirar ?? ((msg: EmailMessage, t: Tx) => enqueueEmail(msg, { tenantId, tx: t }));
  const enfileirarJob =
    deps.enfileirarJob ??
    (async (j: JobDaCobranca, t: Tx) => {
      const id = await (await getBoss()).send(j.fila, j.dados, { db: fromDrizzle(t, sql) });
      if (!id) throw new Error(`A fila ${j.fila} recusou o job`);
    });
  const link = () => urlDoApp(deps.appUrl ?? getWorkerEnv().APP_URL, LINK_DO_PAGAMENTO);

  const t = await travarConta(tx, tenantId);
  if (!t) return 'desconhecida';

  let linha = await acharLinha(tx, tenantId, deps.ambiente, c);
  if (!linha) {
    if (c.assinaturaId === null) return 'desconhecida';
    const doAsaas = statusDoAsaas(c);
    if (c.assinaturaId !== t.asaasAssinaturaId) {
      // (rev. 2, Decisão 27) cobrança de uma assinatura do Asaas que não é a gravada: a antiga vai ser apagada, e o que ela
      // cobrou não compra período (fica `duplicidade`, para o reembolso)
      await enfileirarJob({ fila: 'asaas-assinatura-cancelar', dados: { tenantId, assinaturaId: c.assinaturaId } }, tx);
      if (doAsaas !== 'paga') return 'sem_mudanca';
      const [dup] = await tx
        .insert(cobrancas)
        .values({
          tenantId,
          ambiente: deps.ambiente,
          tipo: 'periodo',
          plano: planoDaAssinatura(t, c),
          ciclo: 'mensal',
          forma: 'cartao',
          valorCentavos: c.valorCentavos,
          vencimento: c.vencimento,
          status: 'paga',
          asaasId: c.id,
          asaasAssinaturaId: c.assinaturaId,
          linkFatura: c.linkFatura,
          pagoEm: agora,
          duplicidade: true,
        })
        .returning({ id: cobrancas.id });
      await enfileirarJob({ fila: 'asaas-nota', dados: { tenantId, cobrancaId: dup.id } }, tx);
      return 'duplicidade';
    }
    // (rev. 1, Decisão 26) cobrança nova da assinatura do cartão: nasce `agendada` (fora do índice de uma aberta) e segue a
    // transição normal abaixo até o status relido. A apagada ou estornada que o NutriDeby nunca conheceu não vira linha.
    if (doAsaas === null || doAsaas === 'cancelada' || doAsaas === 'estornada') return 'sem_mudanca';
    const [nova] = await tx
      .insert(cobrancas)
      .values({
        tenantId,
        ambiente: deps.ambiente,
        tipo: 'periodo',
        plano: planoDaAssinatura(t, c),
        ciclo: 'mensal',
        forma: 'cartao',
        valorCentavos: c.valorCentavos,
        vencimento: c.vencimento,
        status: 'agendada',
        asaasId: c.id,
        asaasAssinaturaId: c.assinaturaId,
        linkFatura: c.linkFatura,
      })
      .returning();
    linha = nova;
    const novo = statusLocal(c, { periodoFim: t.periodoFim, hoje });
    if (novo === 'agendada' || ((novo === 'pendente' || novo === 'vencida') && (await outraAberta(tx, nova)))) return 'mudou';
  }

  const novo = statusLocal(c, { periodoFim: t.periodoFim, hoje });
  if (novo === null) return 'desconhecida'; // chargeback e status desconhecido: nada muda

  // (rev. 9) parcelamento: uma parcela estornada só registra (a linha continua paga e vai ao resumo); todas → estornada
  if (novo === 'estornada' && linha.asaasParcelamentoId !== null) {
    const parcelas = deps.parcelas ?? [];
    const todas = parcelas.length > 0 && parcelas.every((p) => p.status === 'REFUNDED');
    if (!todas) {
      if (linha.status !== 'paga' || linha.estornadoEm !== null) return 'sem_mudanca';
      const r = await tx
        .update(cobrancas)
        .set({ estornadoEm: agora, updatedAt: agora })
        .where(and(eq(cobrancas.id, linha.id), eq(cobrancas.status, 'paga'), sql`${cobrancas.estornadoEm} is null`))
        .returning({ id: cobrancas.id });
      return r.length ? 'mudou' : 'sem_mudanca';
    }
  }

  const atual = linha.status as StatusDaCobranca;
  if (!podeIrPara(atual, novo)) return 'sem_mudanca';
  // a `agendada` só vira aberta quando a anterior do mesmo tipo saiu do índice (`cobrancas_uma_aberta`)
  if (atual === 'agendada' && ABERTAS.includes(novo) && (await outraAberta(tx, linha))) return 'sem_mudanca';

  const [mudada] = await tx
    .update(cobrancas)
    .set({
      status: novo,
      updatedAt: agora,
      ...(novo === 'paga' ? { pagoEm: agora } : {}),
      ...(novo === 'estornada' ? { estornadoEm: agora } : {}),
      ...(c.linkFatura && !linha.linkFatura ? { linkFatura: c.linkFatura } : {}),
    })
    .where(and(eq(cobrancas.id, linha.id), eq(cobrancas.status, atual)))
    .returning();
  if (!mudada) return 'sem_mudanca'; // outro job mudou antes (a conta travada torna isto raro; fica a última defesa)

  if (novo === 'paga') return pagou(tx, t, mudada, atual, { agora, hoje, enfileirar, enfileirarJob, link });
  if (novo === 'estornada') await estornou(tx, t, mudada, { agora, hoje, enfileirar, enfileirarJob });
  return 'mudou';
}

type Ctx = {
  agora: Date;
  hoje: string;
  enfileirar: (msg: EmailMessage, tx: Tx) => Promise<unknown>;
  enfileirarJob: (job: JobDaCobranca, tx: Tx) => Promise<unknown>;
};

async function pagou(tx: Tx, t: Conta, l: Linha, de: StatusDaCobranca, o: Ctx & { link: () => string }): Promise<ResultadoDaAplicacao> {
  const tenantId = l.tenantId;
  const nota = () => o.enfileirarJob({ fila: 'asaas-nota', dados: { tenantId, cobrancaId: l.id } }, tx);
  // Decisões 9, 22 e 27: o pagamento que não compra período
  const duplicidade =
    t.dadosEliminadosEm !== null ||
    t.estado === 'isenta' ||
    ((de === 'cancelada' || de === 'falhou') && t.estado === 'ativa') ||
    (l.asaasAssinaturaId !== null && l.asaasAssinaturaId !== t.asaasAssinaturaId);
  if (duplicidade) {
    await tx.update(cobrancas).set({ duplicidade: true, updatedAt: o.agora }).where(eq(cobrancas.id, l.id));
    await nota();
    return 'duplicidade';
  }

  await ligarMarcadorDoMotor(tx);
  const plano = l.plano as Plano;
  if (l.tipo === 'diferenca') {
    // a subida de plano: o período não muda; no mensal do cartão, o valor da assinatura do Asaas muda depois do commit.
    // (revisão final) A subida paga desfaz a descida agendada: senão a renovação cobraria e aplicaria o plano menor
    await tx.update(tenants).set({ plano, assinaturaPlanoProximo: null, updatedAt: o.agora }).where(eq(tenants.id, tenantId));
    if (t.ciclo === 'mensal' && t.forma === 'cartao' && t.asaasAssinaturaId) {
      // (Task 11) as cobranças abertas da assinatura passam ao plano e ao valor novos, como o `updatePendingPayments` do job
      // faz no Asaas: senão o débito da próxima, aplicado com o plano da linha, devolveria a conta ao plano antigo
      await tx
        .update(cobrancas)
        .set({ plano, valorCentavos: precoDoCiclo(plano, 'mensal'), updatedAt: o.agora })
        .where(
          and(
            eq(cobrancas.tenantId, tenantId),
            eq(cobrancas.ambiente, l.ambiente),
            eq(cobrancas.tipo, 'periodo'),
            eq(cobrancas.asaasAssinaturaId, t.asaasAssinaturaId),
            inArray(cobrancas.status, ['agendada', 'pendente', 'vencida']),
          ),
        );
      await o.enfileirarJob({ fila: 'asaas-assinatura-valor', dados: { tenantId } }, tx);
    }
    await nota();
    return 'pago';
  }

  const ciclo = l.ciclo as Ciclo;
  const forma = l.forma as Forma;
  const estado = t.estado as EstadoAssinatura;
  const pausada = estado === 'pausada';
  const calculado = periodoAposPagamento({ estado, pausaDe: t.pausaDe as EstadoAssinatura | null, periodoFim: t.periodoFim, ciclo, hoje: o.hoje });
  // (revisão final) a cobrança da assinatura do cartão: o período não começa antes do vencimento dela, senão a próxima
  // (vencimento + 1 mês) cairia depois do fim do período e a conta iria a `em_atraso` todo mês com o cartão em dia. É o
  // mensal em cartão pedido pela tela em atraso (fim 20/02, assinatura nova vencendo 27/02 e depois 27/03): o período vai de
  // 27/02 a 27/03, e não de 20/02 a 20/03 (Decisão 4); os dias do atraso não são cobrados, como na rev. 6
  const p =
    l.asaasAssinaturaId !== null && ciclo === 'mensal' && l.vencimento > calculado.inicio ? { inicio: l.vencimento, fim: adicionarCiclo(l.vencimento, ciclo) } : calculado;
  const novoEstado = pausada ? 'pausada' : 'ativa';
  const base = {
    assinaturaEstado: novoEstado,
    // regra da E2: a data do estado e a referência do ciclo só mudam com o estado
    ...(novoEstado !== estado ? { assinaturaEstadoEm: o.agora, assinaturaCicloRef: o.hoje } : {}),
    // (rev. 4) a pausada paga continua pausada, e a retomada volta a `ativa` com o período pago
    ...(pausada ? { assinaturaPausaDe: 'ativa', assinaturaPausaDias: 0 } : {}),
    assinaturaPeriodoInicio: p.inicio,
    assinaturaPeriodoFim: p.fim,
    assinaturaCiclo: ciclo,
    assinaturaForma: forma,
    assinaturaPrimeiroPagamentoEm: t.primeiroPagamentoEm ?? o.agora,
    // o pagamento de um período novo desfaz o cancelamento da renovação (estorno ou cancelamento anterior)
    assinaturaRenovacaoCanceladaEm: null,
    ...(t.cicloProximo === ciclo ? { assinaturaCicloProximo: null } : {}),
    ...(t.formaProxima === forma ? { assinaturaFormaProxima: null } : {}),
    // (rev. 15) a encerrada reaberta deixa de esperar a eliminação
    ...(estado === 'encerrada' ? { eliminacaoAvisadaEm: null, eliminacaoInventario: null } : {}),
    updatedAt: o.agora,
  };
  try {
    // savepoint: o P0001 do Essencial que não cabe desfaz só este UPDATE
    await tx.transaction(async (sp) => {
      await sp
        .update(tenants)
        .set({ ...base, plano, ...(t.planoProximo === plano ? { assinaturaPlanoProximo: null } : {}) })
        .where(eq(tenants.id, tenantId));
    });
  } catch (err) {
    if (!ehRecusaDoEssencial(err)) throw err;
    // Decisão 15: mais de 30 ativos no Essencial → o período pago no Consultório, e o Essencial agendado para a renovação
    await tx.update(tenants).set({ ...base, plano: 'consultorio', assinaturaPlanoProximo: 'essencial' }).where(eq(tenants.id, tenantId));
  }

  const msg = (para: string): EmailMessage => ({
    tipo: 'pagamento_confirmado',
    para,
    consultorio: t.nome,
    valor: formatarPreco(l.valorCentavos),
    periodoAte: formatarData(p.fim),
    link: o.link(),
  });
  for (const para of await emailsDaNutri(tx, tenantId)) await o.enfileirar(msg(para), tx);
  await nota();
  return 'pago';
}

/**
 * Decisão 16 e (rev. 3): o estorno da `periodo` paga mais recente (que não é duplicidade) cancela a renovação e encerra o
 * período hoje (o motor do dia seguinte leva a conta a `so_exportar`); a assinatura do Asaas é apagada depois do commit. O
 * estorno de outra cobrança (duplicidade, período antigo, diferença) não muda a assinatura e vai ao resumo.
 */
async function estornou(tx: Tx, t: Conta, l: Linha, o: Ctx): Promise<void> {
  const tenantId = l.tenantId;
  if (l.tipo === 'periodo' && !l.duplicidade && l.pagoEm !== null) {
    const [recente] = await tx
      .select({ id: cobrancas.id })
      .from(cobrancas)
      .where(
        and(
          eq(cobrancas.tenantId, tenantId),
          eq(cobrancas.tipo, 'periodo'),
          eq(cobrancas.duplicidade, false),
          isNotNull(cobrancas.pagoEm),
          inArray(cobrancas.status, ['paga', 'estornada']),
        ),
      )
      .orderBy(desc(cobrancas.pagoEm))
      .limit(1);
    if (recente?.id === l.id) {
      await ligarMarcadorDoMotor(tx);
      await tx.update(tenants).set({ assinaturaRenovacaoCanceladaEm: o.agora, assinaturaPeriodoFim: o.hoje, updatedAt: o.agora }).where(eq(tenants.id, tenantId));
      if (t.asaasAssinaturaId) await o.enfileirarJob({ fila: 'asaas-assinatura-cancelar', dados: { tenantId, assinaturaId: t.asaasAssinaturaId } }, tx);
    }
  }
  for (const para of await emailsDaNutri(tx, tenantId))
    await o.enfileirar({ tipo: 'cobranca_estornada', para, consultorio: t.nome, valor: formatarPreco(l.valorCentavos) }, tx);
}
