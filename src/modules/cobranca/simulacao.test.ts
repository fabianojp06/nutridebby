import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CHAVE_DO_SIMULADOR, criarSimuladorAsaas, type SimuladorAsaas } from '../../../test/asaas-simulador';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Db, Tx } from '@/db/client';
import * as schema from '@/db/schema';
import { cobrancas, tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import type { WorkerEnv } from '@/env';
import { logger } from '@/lib/logger';
import { rodarMotor } from '@/modules/assinatura/motor';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { definirAssinatura, retomarCiclo } from '@/modules/plataforma/assinatura';
import { definirBloqueio, definirNotaFiscal, ligarCobranca } from '@/modules/plataforma/cobranca';
import { registrarFilasDaCobranca } from '@/worker/cobranca';
import type { JobDaCobranca } from './aplicar';
import { criarClienteAsaas, type ClienteAsaas } from './asaas/cliente';
import { rodarConciliacao } from './conciliacao';
import { processarEventoAsaas } from './eventos-job';
import { iniciarPagamento, type PedidoDePagamento } from './pagamento';
import { rodarRenovacoes } from './renovacao';
import { previaDaTroca, subirDePlano } from './troca';
import { receberWebhookAsaas } from './webhook';

// Planos e Cobrança, Entrega 3 (E3-08, Task 11 Step 1): o ciclo completo no simulador do Asaas, com o aceite da spec §11
// ("teste → pago → atraso → só exportar → pago de novo; webhook repetido não cobra nem libera duas vezes").
//
// O relógio é sempre parâmetro (horários de Brasília, como o worker agenda): à meia-noite o Asaas do simulador vira o dia
// (`avancarDia`: cria as cobranças da assinatura 40 dias antes, debita o cartão guardado no vencimento e vence o resto);
// às 07:00 a renovação, às 07:30 a conciliação, às 08:00 o motor (o bloqueio começa aí) e às 12:30 outra conciliação. Toda
// mudança no simulador vira webhook (cada evento entregue DUAS vezes, e o cartão manda CONFIRMED e RECEIVED), processado pelo
// job do evento; os jobs que a aplicação e o motor enfileiram rodam pelos handlers reais do worker (`registrarFilasDaCobranca`).
// A cobrança é ligada no dia 0 (04/01/2027) e o bloqueio no dia 7 (`definirBloqueio`), uma vez para o arquivo.
//
// As rotinas varrem TODAS as contas: banco clonado só para este arquivo (test/ddl.ts), como renovacao.test.ts e
// conciliacao.test.ts. O banco dono só prepara o cenário (estado inicial das contas que não começam pela ligação) e lê.
const banco = bancoProprioParaDdl();
let app: { pool: Pool; db: Db };
let dono: Db;

const APP = 'https://app.teste.dev';
const TOKEN = 'token-do-webhook-da-simulacao-sem-valor-real-0123456789';
const ADMIN = randomUUID();
const CPF_DE_TESTE = '52998224725';
/** O nome dos pacientes de todas as contas: nenhum e-mail pode trazê-lo. */
const PACIENTE = 'Sigilosa';
const LIGACAO = '2027-01-04'; // dia 0 (segunda)
const BLOQUEIO = '2027-01-11'; // dia 7

/** Um instante de Brasília (UTC−3, sem horário de verão). */
const em = (dia: string, hora = '07:00') => new Date(`${dia}T${hora}:00-03:00`);
const diaSeguinte = (dia: string) => somarDias(dia, 1);

type Conta = TenantDeTeste & { nome: string; email: string };
type Handler = (jobs: { id: string; name: string; data: unknown }[]) => Promise<unknown>;
type Entrega = { eventoId: string; tipo: string; recurso: string; enfileirado: boolean };

type Mundo = {
  sim: SimuladorAsaas;
  asaas: ClienteAsaas;
  emails: EmailMessage[];
  jobs: JobDaCobranca[];
  jobsFeitos: JobDaCobranca[];
  fila: string[];
  entregas: Entrega[];
  /** Falso: a fila de webhooks do Asaas está pausada (nenhum evento chega). */
  webhooks: boolean;
  /** A próxima execução deste job encontra o Asaas fora do ar (o pg-boss tenta de novo depois). */
  falharJob: JobDaCobranca['fila'] | null;
  /** O próximo job desta fila se perde (o worker caiu antes de rodá-lo): vai a `perdidos`, sem rodar. */
  perderJob: JobDaCobranca['fila'] | null;
  perdidos: JobDaCobranca[];
  visto: Map<string, string>;
  handlers: Map<string, Handler>;
  contas: Conta[];
  /** O fim do período de cada conta, a cada mudança: um período estendido duas vezes apareceria aqui. */
  fins: Map<string, (string | null)[]>;
};

let avisos: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  app = makeDb(banco.appUrl);
  dono = drizzle({ client: banco.pool, schema }) as unknown as Db;
  avisos = vi.spyOn(logger, 'warn');

  // A ligação em lote (Decisão 3) põe em teste toda conta isenta com o DPA aceito: as das fixtures ficam de fora
  await dono.execute(sql`update tenants set dpa_aceito_em = null`);
  expect(
    await definirNotaFiscal(app.db, { adminUserId: ADMIN, servicoId: 'svc_simulacao', servicoCodigo: null, servicoNome: 'Licença de software', aliquotaIss: 2, descricao: 'Assinatura do NutriDeby' }),
  ).toEqual({ ok: true });
  const debby = await novaConta('Debby');
  expect(await definirAssinatura(app.db, { adminUserId: ADMIN, tenantId: debby.tenantId, estado: 'isenta', plano: null })).toEqual({ ok: true });
  contaA = await novaConta('A');
  await dono.update(tenants).set({ dpaAceitoEm: em('2027-01-02', '09:00') }).where(eq(tenants.id, contaA.tenantId));

  // dia 0: a cobrança liga (só com o Asaas de produção e a nota fiscal, E3-09a); só a conta A entra em teste
  expect(await ligarCobranca(app.db, { adminUserId: ADMIN, agora: em(LIGACAO, '10:00') }, { asaas: { ambiente: 'producao' } })).toEqual({ ok: true, emTeste: 1 });
  expect(await contaNoBanco(contaA)).toMatchObject({ assinaturaEstado: 'teste', assinaturaCicloRef: LIGACAO });
  // a semana só avisando: o bloqueio liga no dia 7, não antes
  expect(await definirBloqueio(app.db, { adminUserId: ADMIN, ligado: true, agora: em('2027-01-10', '10:00') })).toHaveProperty('erro');
  expect(await definirBloqueio(app.db, { adminUserId: ADMIN, ligado: true, agora: em(BLOQUEIO, '10:00') })).toEqual({ ok: true });
});
afterAll(async () => {
  avisos.mockRestore();
  await app.pool.end();
});
// cada cenário começa sem conta elegível às rotinas (as dos anteriores voltam a isenta, sem o Asaas), como os moldes
afterEach(async () => {
  await dono.execute(
    sql`update tenants set assinatura_estado = 'isenta', assinatura_pausa_de = null, assinatura_pausa_dias = null, assinatura_ciclo = null, assinatura_forma = null, assinatura_renovacao_cancelada_em = null, asaas_ambiente = null, asaas_cliente_id = null, asaas_assinatura_id = null`,
  );
});

let contaA: Conta;

// --- as contas ------------------------------------------------------------------------------------------------------------

async function novaConta(rotulo: string): Promise<Conta> {
  const nome = `Consultório ${rotulo} ${randomUUID().slice(0, 4)}`;
  const T = await novoTenant(app.db, nome);
  const [u] = await app.db.select({ email: user.email }).from(user).where(eq(user.id, T.nutriId));
  for (let i = 0; i < 3; i++) await novoPaciente(app.db, T.ctx, { nome: `${PACIENTE} ${rotulo}${i}` });
  return { ...T, nome, email: u.email };
}

const contaNoBanco = async (T: TenantDeTeste) => (await dono.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0];
const linhas = (T: TenantDeTeste) =>
  withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) => tx.select().from(cobrancas).where(eq(cobrancas.tenantId, T.tenantId)).orderBy(asc(cobrancas.createdAt), asc(cobrancas.id)),
    app.db,
  );
const linha = async (T: TenantDeTeste, id: string) => (await linhas(T)).find((l) => l.id === id)!;

/** A conta em teste desde `dia` (o que a ligação ou o aceite do convite gravam). */
async function emTeste(T: Conta, dia: string) {
  await dono.update(tenants).set({ assinaturaEstado: 'teste', assinaturaEstadoEm: em(dia, '10:00'), assinaturaCicloRef: dia }).where(eq(tenants.id, T.tenantId));
}

/** A conta ativa com um período já pago e o cliente do Asaas (o estado em que o pagamento anterior a deixou). */
async function ativa(m: Mundo, T: Conta, c: { inicio: string; fim: string; forma: 'pix' | 'boleto' | 'cartao' }): Promise<string> {
  const clienteId = (await m.asaas.criarCliente({ nome: 'Pagadora', cpfCnpj: CPF_DE_TESTE, email: 'pagadora@nutridebby.test', referencia: T.tenantId })).id;
  await dono
    .update(tenants)
    .set({
      assinaturaEstado: 'ativa',
      assinaturaEstadoEm: em(c.inicio, '10:00'),
      assinaturaCicloRef: c.inicio,
      plano: 'consultorio',
      assinaturaPeriodoInicio: c.inicio,
      assinaturaPeriodoFim: c.fim,
      assinaturaCiclo: 'mensal',
      assinaturaForma: c.forma,
      assinaturaPrimeiroPagamentoEm: em(c.inicio, '10:00'),
      asaasAmbiente: 'sandbox',
      asaasClienteId: clienteId,
    })
    .where(eq(tenants.id, T.tenantId));
  return clienteId;
}

// --- o mundo: simulador, webhooks, jobs do worker ---------------------------------------------------------------------------

/** Os handlers reais do worker (valor e cancelamento da assinatura, nota fiscal), falando com o simulador. */
async function handlersDoWorker(sim: SimuladorAsaas): Promise<Map<string, Handler>> {
  const handlers = new Map<string, Handler>();
  const boss = {
    schedule: async () => undefined,
    unschedule: async () => undefined,
    work: async (nome: string, ...resto: unknown[]) => {
      handlers.set(nome, resto.at(-1) as Handler);
      return nome;
    },
  } as unknown as PgBoss;
  // o cliente do Asaas do worker é criado com o `fetch` global: aqui, o do simulador
  vi.stubGlobal('fetch', sim.fetch);
  try {
    await registrarFilasDaCobranca(boss, { getDb: () => app.db, env: { APP_URL: APP, ASAAS_AMBIENTE: 'sandbox', ASAAS_API_KEY: CHAVE_DO_SIMULADOR } as WorkerEnv });
  } finally {
    vi.unstubAllGlobals();
  }
  return handlers;
}

async function mundo(hoje: string, contas: Conta[] = []): Promise<Mundo> {
  const sim = criarSimuladorAsaas();
  sim.avancarDia(hoje);
  const m: Mundo = {
    sim,
    asaas: criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: { info: () => undefined, warn: () => undefined, error: () => undefined } }),
    emails: [],
    jobs: [],
    jobsFeitos: [],
    fila: [],
    entregas: [],
    webhooks: true,
    falharJob: null,
    perderJob: null,
    perdidos: [],
    visto: new Map(),
    handlers: await handlersDoWorker(sim),
    contas: [],
    fins: new Map(),
  };
  for (const T of contas) await acompanhar(m, T);
  avisos.mockClear();
  return m;
}

async function acompanhar(m: Mundo, T: Conta) {
  m.contas.push(T);
  m.fins.set(T.tenantId, [(await contaNoBanco(T)).assinaturaPeriodoFim]);
}

async function registrarFins(m: Mundo) {
  for (const T of m.contas) {
    const fim = (await contaNoBanco(T)).assinaturaPeriodoFim;
    const lista = m.fins.get(T.tenantId)!;
    if (lista.at(-1) !== fim) lista.push(fim);
  }
}

const deps = (m: Mundo) => ({
  enfileirar: async (msg: EmailMessage, tx: Tx) => {
    expect(tx).toBeDefined(); // o e-mail sai na transação do que o causou
    m.emails.push(msg);
  },
  enfileirarJob: async (j: JobDaCobranca) => {
    m.jobs.push(j);
  },
  appUrl: APP,
});

/** Os eventos que o Asaas mandaria pelas mudanças no simulador desde a última olhada. */
function eventosNovos(m: Mundo): { tipo: string; recurso: string }[] {
  const novos: { tipo: string; recurso: string }[] = [];
  for (const p of m.sim.cobrancas()) {
    const id = String(p.id);
    const atual = `${String(p.status)}|${String(p.deleted)}`;
    const antes = m.visto.get(id);
    if (antes === atual) continue;
    m.visto.set(id, atual);
    const [statusAntes, apagadaAntes] = antes?.split('|') ?? [];
    if (antes === undefined) novos.push({ tipo: 'PAYMENT_CREATED', recurso: id });
    if (p.status !== statusAntes) {
      const porStatus: Record<string, string[]> = {
        CONFIRMED: ['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED'],
        RECEIVED: ['PAYMENT_RECEIVED'],
        OVERDUE: ['PAYMENT_OVERDUE'],
        REFUNDED: ['PAYMENT_REFUNDED'],
      };
      for (const tipo of porStatus[String(p.status)] ?? []) novos.push({ tipo, recurso: id });
    }
    if (p.deleted === true && apagadaAntes !== 'true') novos.push({ tipo: 'PAYMENT_DELETED', recurso: id });
  }
  return novos;
}

async function entregarDuasVezes(m: Mundo, tipo: string, recurso: string) {
  const ev = m.sim.evento(tipo, recurso);
  for (let i = 0; i < 2; i++) {
    let enfileirado = false;
    const req = new Request(`${APP}/api/webhooks/asaas`, { method: 'POST', headers: { 'content-type': 'application/json', 'asaas-access-token': TOKEN }, body: ev.corpo });
    const r = await receberWebhookAsaas(req, {
      token: TOKEN,
      db: app.db,
      enfileirar: async (eventoId) => {
        m.fila.push(eventoId);
        enfileirado = true;
      },
    });
    expect(r.status).toBe(200);
    m.entregas.push({ eventoId: ev.id, tipo, recurso, enfileirado });
  }
}

async function processarFila(m: Mundo, agora: Date) {
  while (m.fila.length) {
    const eventoId = m.fila.shift()!;
    await processarEventoAsaas({ eventoId }, { db: app.db, asaas: m.asaas, ambiente: 'sandbox', agora, ...deps(m) });
  }
}

/** Os jobs enfileirados, pelos handlers do worker; o que falha fica na fila para a próxima vez (o retry do pg-boss). */
async function rodarJobs(m: Mundo): Promise<number> {
  let feitos = 0;
  for (const j of m.jobs.splice(0)) {
    if (m.perderJob === j.fila) {
      m.perderJob = null;
      m.perdidos.push(j);
      continue;
    }
    if (m.falharJob === j.fila) {
      m.falharJob = null;
      m.sim.falharProxima('indisponivel');
    }
    try {
      await m.handlers.get(j.fila)!([{ id: randomUUID(), name: j.fila, data: j.dados }]);
      m.jobsFeitos.push(j);
      feitos++;
    } catch {
      m.jobs.push(j);
    }
  }
  return feitos;
}

/** Depois de cada passo: os webhooks das mudanças no Asaas e os jobs, até nada mais mudar. */
async function assentar(m: Mundo, agora: Date) {
  for (let volta = 0; volta < 10; volta++) {
    const novos = eventosNovos(m);
    if (m.webhooks) for (const e of novos) await entregarDuasVezes(m, e.tipo, e.recurso);
    await processarFila(m, agora);
    const feitos = await rodarJobs(m);
    await registrarFins(m);
    if (!novos.length && !feitos) return;
  }
  throw new Error('a simulação não assentou em 10 voltas');
}

/** Em nenhum momento uma conta em dia (período pago cobrindo hoje) está em atraso ou só exportar; nenhuma rotina falhou. */
async function conferirInvariantes(m: Mundo, dia: string) {
  for (const T of m.contas) {
    const t = await contaNoBanco(T);
    if (t.assinaturaEstado === 'em_atraso' || t.assinaturaEstado === 'so_exportar') {
      expect(t.assinaturaPeriodoFim === null || t.assinaturaPeriodoFim < dia, `${T.nome} em dia (fim ${t.assinaturaPeriodoFim}) foi a ${t.assinaturaEstado} em ${dia}`).toBe(true);
    }
  }
  const falhas = avisos.mock.calls.filter((c: unknown[]) => String(c[1] ?? c[0]).includes('a conta falhou'));
  expect(falhas, `rotina com conta que falhou em ${dia}`).toEqual([]);
}

const rotinas = (m: Mundo) => ({ asaas: m.asaas, ambiente: 'sandbox' as const, emProducao: false, ...deps(m), reenfileirarEvento: async (id: string) => void m.fila.push(id) });

async function conciliar(m: Mundo, agora: Date) {
  await rodarConciliacao(app.db, agora, rotinas(m));
  await assentar(m, agora);
}

/** A madrugada e a manhã do dia: o Asaas vira o dia, a renovação (07:00), a conciliação (07:30) e o motor (08:00). */
async function manha(m: Mundo, dia: string, o: { antesDaConciliacao?: () => Promise<void> } = {}) {
  if (m.sim.hoje() !== dia) m.sim.avancarDia(dia);
  await assentar(m, em(dia, '00:05'));
  const r = await rodarRenovacoes(app.db, em(dia, '07:00'), rotinas(m));
  expect(r.falhas).toEqual([]);
  await assentar(m, em(dia, '07:00'));
  if (o.antesDaConciliacao) await o.antesDaConciliacao();
  await conciliar(m, em(dia, '07:30'));
  const motor = await rodarMotor(app.db, em(dia, '08:00'), { ...deps(m), ambiente: 'sandbox' });
  expect(motor.falhas).toEqual([]);
  // a primeira semana depois da ligação só avisa (§7 trava 3); o bloqueio vale a partir do dia 7 (11/01)
  expect(motor.modo).toBe(dia >= BLOQUEIO ? 'bloqueio' : 'so_avisa');
  await assentar(m, em(dia, '08:00'));
  await conferirInvariantes(m, dia);
}

/** A tarde: outra conciliação (aos :30 de cada hora; uma basta aqui). */
async function tarde(m: Mundo, dia: string) {
  await conciliar(m, em(dia, '12:30'));
  await conferirInvariantes(m, dia);
}

async function passarDias(m: Mundo, de: string, ate: string, cadaDia?: (dia: string) => Promise<void>) {
  for (let d = de; d <= ate; d = diaSeguinte(d)) {
    await manha(m, d);
    await tarde(m, d);
    if (cadaDia) await cadaDia(d);
  }
}

/** O pedido da tela `/conta/pagamento` pela nutricionista (o CPF vai só ao Asaas). */
async function pagarPelaTela(m: Mundo, T: Conta, p: Omit<PedidoDePagamento, 'documento'>, agora: Date) {
  const r = await iniciarPagamento(T.ctx, { ...p, documento: CPF_DE_TESTE }, { db: app.db, asaas: m.asaas, ambiente: 'sandbox', agora, emProducao: false });
  expect(r).toMatchObject({ ok: true });
  await assentar(m, agora);
  return linha(T, (r as { cobrancaId: string }).cobrancaId);
}

/** A pagadora paga a fatura no Asaas (PIX, boleto ou o cartão digitado na fatura). */
async function pagarNoAsaas(m: Mundo, asaasId: string, agora: Date) {
  m.sim.pagar(asaasId, hojeNoFuso('America/Sao_Paulo', agora));
  await assentar(m, agora);
}

const estado = async (T: Conta) => (await contaNoBanco(T)).assinaturaEstado;
const emailsDe = (m: Mundo, T: Conta, tipo: EmailMessage['tipo']) => m.emails.filter((e) => e.tipo === tipo && e.para === T.email);
const chamadas = (m: Mundo, metodo: string, caminho: RegExp) => m.sim.chamadas.filter((c) => c.metodo === metodo && caminho.test(c.caminho));

/** O fim de cada cenário: cada evento entregue duas vezes e enfileirado uma; nenhum e-mail com nome de paciente. */
function conferirEntregasEEmails(m: Mundo) {
  const porEvento = new Map<string, Entrega[]>();
  for (const e of m.entregas) porEvento.set(e.eventoId, [...(porEvento.get(e.eventoId) ?? []), e]);
  for (const [, es] of porEvento) {
    expect(es).toHaveLength(2);
    expect(es.filter((e) => e.enfileirado)).toHaveLength(1);
  }
  expect(m.emails.length).toBeGreaterThan(0);
  expect(JSON.stringify(m.emails)).not.toContain(PACIENTE);
  expect(m.jobs, 'job parado na fila no fim do cenário').toEqual([]);
}

describe('ciclo completo da cobrança no simulador (E3-08, spec §11)', () => {
  it('Conta A: teste → PIX pago no dia 25 (webhook) → ativa → renovação 10 dias antes → atraso → só exportar no dia 8 → paga pela tela → ativa', { timeout: 300_000 }, async () => {
    const m = await mundo(diaSeguinte(LIGACAO), [contaA]);
    const A = contaA;

    // dias 1 a 24 do teste: nada muda (o motor só avisa no dia 20)
    await passarDias(m, diaSeguinte(LIGACAO), '2027-01-28');
    expect(await estado(A)).toBe('teste');
    expect(emailsDe(m, A, 'assinatura_aviso').map((e) => (e as { aviso: string }).aviso)).toEqual(['teste_20']);

    // dia 25 (29/01): a nutricionista gera o PIX na tela e paga; o webhook (repetido) libera uma vez
    await manha(m, '2027-01-29');
    const pix1 = await pagarPelaTela(m, A, { plano: 'consultorio', ciclo: 'mensal', forma: 'pix', parcelas: 1 }, em('2027-01-29', '10:00'));
    expect(pix1).toMatchObject({ tipo: 'periodo', forma: 'pix', status: 'pendente', vencimento: '2027-02-01', valorCentavos: 8990 });
    await pagarNoAsaas(m, pix1.asaasId!, em('2027-01-29', '10:05'));
    expect(await contaNoBanco(A)).toMatchObject({ assinaturaEstado: 'ativa', plano: 'consultorio', assinaturaPeriodoInicio: '2027-01-29', assinaturaPeriodoFim: '2027-02-28' });
    expect(await linha(A, pix1.id)).toMatchObject({ status: 'paga' });
    await tarde(m, '2027-01-29');

    // nenhuma cobrança antes dos 10 dias; em 18/02 a renovação PIX nasce vencendo no fim do período
    await passarDias(m, '2027-01-30', '2027-02-17');
    expect(await linhas(A)).toHaveLength(1);
    await passarDias(m, '2027-02-18', '2027-02-18');
    const renovacao = (await linhas(A))[1];
    expect(renovacao).toMatchObject({ tipo: 'periodo', forma: 'pix', status: 'pendente', vencimento: '2027-02-28', valorCentavos: 8990, solicitadoPor: null });
    expect(emailsDe(m, A, 'cobranca_gerada')).toHaveLength(1);

    // não paga: em dia até 28/02, em atraso em 01/03 (dia seguinte ao fim), só exportar em 08/03 (dia 8 do atraso)
    await passarDias(m, '2027-02-19', '2027-02-28');
    expect(await estado(A)).toBe('ativa');
    await passarDias(m, '2027-03-01', '2027-03-01');
    expect(await estado(A)).toBe('em_atraso');
    expect(await linha(A, renovacao.id)).toMatchObject({ status: 'vencida' });
    await passarDias(m, '2027-03-02', '2027-03-07');
    expect(await estado(A)).toBe('em_atraso');
    await manha(m, '2027-03-08');
    expect(await estado(A)).toBe('so_exportar');

    // paga pela tela: cobrança nova; a vencida é cancelada no Asaas e no banco; ativa na hora, período contado do pagamento
    const pix3 = await pagarPelaTela(m, A, { plano: 'consultorio', ciclo: 'mensal', forma: 'pix', parcelas: 1 }, em('2027-03-08', '10:00'));
    expect(await linha(A, renovacao.id)).toMatchObject({ status: 'cancelada' });
    expect(m.sim.cobranca(renovacao.asaasId!)).toMatchObject({ deleted: true });
    expect(pix3).toMatchObject({ status: 'pendente', vencimento: '2027-03-11' });
    await pagarNoAsaas(m, pix3.asaasId!, em('2027-03-08', '10:05'));
    expect(await contaNoBanco(A)).toMatchObject({ assinaturaEstado: 'ativa', assinaturaPeriodoInicio: '2027-03-08', assinaturaPeriodoFim: '2027-04-08' });
    await tarde(m, '2027-03-08');
    await passarDias(m, '2027-03-09', '2027-03-12');
    expect(await estado(A)).toBe('ativa');

    // webhook repetido não cobra nem libera duas vezes: exatamente as três cobranças, dois períodos, dois e-mails de pagamento
    expect(m.sim.cobrancas().map((c) => [c.billingType, c.status, c.deleted])).toEqual([
      ['PIX', 'RECEIVED', false],
      ['PIX', 'OVERDUE', true],
      ['PIX', 'RECEIVED', false],
    ]);
    expect(chamadas(m, 'POST', /^\/payments$/)).toHaveLength(3);
    expect(m.fins.get(A.tenantId)).toEqual([null, '2027-02-28', '2027-04-08']);
    expect(emailsDe(m, A, 'pagamento_confirmado')).toHaveLength(2);
    expect((await linhas(A)).map((l) => l.status)).toEqual(['paga', 'cancelada', 'paga']);
    // cada pagamento ganhou a nota fiscal, uma vez
    expect(m.sim.notas().map((n) => n.payment)).toEqual([pix1.asaasId, pix3.asaasId]);
    expect(m.entregas.some((e) => e.tipo === 'PAYMENT_RECEIVED')).toBe(true);
    conferirEntregasEEmails(m);
  });

  it('Conta B: o boleto da renovação vencendo na sexta antes do Carnaval segura o só exportar até o 3º dia útil (13/02)', { timeout: 300_000 }, async () => {
    const B = await novaConta('B');
    const m = await mundo('2027-01-18');
    await ativa(m, B, { inicio: '2026-12-29', fim: '2027-01-29', forma: 'pix' });
    await acompanhar(m, B);

    await passarDias(m, '2027-01-18', '2027-01-29');
    const pix = (await linhas(B))[0];
    expect(pix).toMatchObject({ forma: 'pix', status: 'pendente', vencimento: '2027-01-29' });
    await passarDias(m, '2027-01-30', '2027-02-01');
    expect(await estado(B)).toBe('em_atraso');

    // 02/02: na tolerância, a nutricionista troca a forma para o boleto (rev. 7): o PIX sai, o boleto vence na sexta 05/02
    await manha(m, '2027-02-02');
    const boleto = await pagarPelaTela(m, B, { plano: 'consultorio', ciclo: 'mensal', forma: 'boleto', parcelas: 1 }, em('2027-02-02', '10:00'));
    expect(boleto).toMatchObject({ tipo: 'periodo', forma: 'boleto', status: 'pendente', vencimento: '2027-02-05', valorCentavos: 8990 });
    expect(await linha(B, pix.id)).toMatchObject({ status: 'cancelada' });
    await tarde(m, '2027-02-02');

    // sem o boleto, o só exportar viria em 06/02 (dia 8 do atraso); com ele, só depois de 05/02 + 3 dias úteis (8 e 9 são
    // Carnaval: 10, 11 e 12/02)
    await passarDias(m, '2027-02-03', '2027-02-12', async (d) => {
      expect(await estado(B), d).toBe('em_atraso');
    });
    await passarDias(m, '2027-02-13', '2027-02-13');
    expect(await estado(B)).toBe('so_exportar');
    expect(m.sim.cobrancas().map((c) => [c.billingType, c.status, c.deleted])).toEqual([
      ['PIX', 'OVERDUE', true],
      ['BOLETO', 'OVERDUE', false],
    ]);
    expect(m.fins.get(B.tenantId)).toEqual(['2027-01-29']);
    conferirEntregasEEmails(m);
  });

  it('Conta C: mensal em cartão, três meses debitados no vencimento (sem 23505, cada período uma vez, troca livre fora dos 10 dias); estorno no dia 3 → só exportar no dia seguinte; a conciliação apaga a assinatura', { timeout: 600_000 }, async () => {
    const C = await novaConta('C');
    await emTeste(C, '2027-01-05');
    const m = await mundo('2027-01-15', [C]);

    await manha(m, '2027-01-15');
    const primeira = await pagarPelaTela(m, C, { plano: 'consultorio', ciclo: 'mensal', forma: 'cartao', parcelas: 1 }, em('2027-01-15', '10:00'));
    const sub = (await contaNoBanco(C)).asaasAssinaturaId!;
    expect(primeira).toMatchObject({ forma: 'cartao', ciclo: 'mensal', vencimento: '2027-01-15', asaasAssinaturaId: sub });
    // o cartão é digitado na fatura do Asaas e fica guardado; o CONFIRMED e o RECEIVED chegam duas vezes cada
    await pagarNoAsaas(m, primeira.asaasId!, em('2027-01-15', '10:05'));
    expect(await contaNoBanco(C)).toMatchObject({ assinaturaEstado: 'ativa', assinaturaPeriodoFim: '2027-02-15', assinaturaForma: 'cartao' });
    await tarde(m, '2027-01-15');

    // Decisão 11 com a 26: a cobrança da assinatura que ainda não é devida (`agendada`) não trava a troca
    const trocaLivre = async (d: string) => {
      const fim = (await contaNoBanco(C)).assinaturaPeriodoFim!;
      const previa = await previaDaTroca(C.ctx, 'completo', d, { db: app.db, ambiente: 'sandbox' });
      if (d < somarDias(fim, -10)) expect(previa, `troca travada em ${d}, fora dos 10 dias antes de ${fim}`).toMatchObject({ tipo: 'subir' });
      else expect(previa, `troca livre em ${d}, nos 10 dias antes de ${fim}`).toHaveProperty('erro');
    };
    await passarDias(m, '2027-01-16', '2027-04-17', trocaLivre);
    // três débitos no vencimento (15/02, 15/03, 15/04), cada um estendendo o período uma vez
    expect(m.fins.get(C.tenantId)).toEqual([null, '2027-02-15', '2027-03-15', '2027-04-15', '2027-05-15']);
    expect(emailsDe(m, C, 'pagamento_confirmado')).toHaveLength(4);
    const daAssinatura = m.sim.cobrancas().filter((c) => c.subscription === sub);
    expect(daAssinatura.map((c) => [c.dueDate, c.status])).toEqual([
      ['2027-01-15', 'CONFIRMED'],
      ['2027-02-15', 'CONFIRMED'],
      ['2027-03-15', 'CONFIRMED'],
      ['2027-04-15', 'CONFIRMED'],
      ['2027-05-15', 'PENDING'],
    ]);
    expect(chamadas(m, 'POST', /^\/subscriptions$/)).toHaveLength(1);
    expect(chamadas(m, 'POST', /^\/payments$/)).toEqual([]);
    const ls = await linhas(C);
    expect(ls.map((l) => [l.vencimento, l.status])).toEqual([
      ['2027-01-15', 'paga'],
      ['2027-02-15', 'paga'],
      ['2027-03-15', 'paga'],
      ['2027-04-15', 'paga'],
      ['2027-05-15', 'agendada'],
    ]);

    // 18/04 (dia 3 do período): o estorno pedido ao dono (7 dias, CDC art. 49)
    await manha(m, '2027-04-18');
    const ultima = daAssinatura.find((c) => c.dueDate === '2027-04-15')!;
    m.perderJob = 'asaas-assinatura-cancelar';
    m.sim.estornar(String(ultima.id), '2027-04-18');
    await assentar(m, em('2027-04-18', '10:00'));
    expect(await contaNoBanco(C)).toMatchObject({ assinaturaEstado: 'ativa', assinaturaPeriodoFim: '2027-04-18' });
    expect((await contaNoBanco(C)).assinaturaRenovacaoCanceladaEm).not.toBeNull();
    expect(emailsDe(m, C, 'cobranca_estornada')).toHaveLength(1);
    // o job que apagaria a assinatura se perdeu (o worker caiu antes de rodá-lo): a conciliação é a rede (Decisão 27)
    expect(m.perdidos).toEqual([{ fila: 'asaas-assinatura-cancelar', dados: { tenantId: C.tenantId, assinaturaId: sub } }]);
    expect(m.sim.assinatura(sub)).toMatchObject({ deleted: false });
    await tarde(m, '2027-04-18');
    expect(m.sim.assinatura(sub)).toMatchObject({ deleted: true });
    expect((await contaNoBanco(C)).asaasAssinaturaId).toBeNull();
    expect((await linhas(C)).find((l) => l.vencimento === '2027-05-15')).toMatchObject({ status: 'cancelada' });

    // 19/04: só exportar (o motor, no dia seguinte, respeitando o modo)
    await passarDias(m, '2027-04-19', '2027-04-19');
    expect(await estado(C)).toBe('so_exportar');
    expect(m.fins.get(C.tenantId)!.at(-1)).toBe('2027-04-18');
    expect(m.sim.cobrancas().filter((c) => c.status === 'CONFIRMED')).toHaveLength(3); // o estornado não conta
    conferirEntregasEEmails(m);
  });

  it('Conta D: mensal em cartão sobe de plano no meio do período; a diferença paga troca o plano e a assinatura do cartão passa ao valor novo', { timeout: 300_000 }, async () => {
    const D = await novaConta('D');
    await emTeste(D, '2027-01-05');
    const m = await mundo('2027-01-15', [D]);
    await manha(m, '2027-01-15');
    const primeira = await pagarPelaTela(m, D, { plano: 'consultorio', ciclo: 'mensal', forma: 'cartao', parcelas: 1 }, em('2027-01-15', '10:00'));
    await pagarNoAsaas(m, primeira.asaasId!, em('2027-01-15', '10:05'));
    const sub = (await contaNoBanco(D)).asaasAssinaturaId!;
    await tarde(m, '2027-01-15');
    await passarDias(m, '2027-01-16', '2027-01-29');

    // 30/01, faltando 16 dos 31 dias: a diferença proporcional, arredondada para baixo (Decisão 12), no PIX
    await manha(m, '2027-01-30');
    const r = await subirDePlano(D.ctx, { plano: 'completo', forma: 'pix', parcelas: 1 }, { db: app.db, asaas: m.asaas, ambiente: 'sandbox', agora: em('2027-01-30', '10:00'), emProducao: false, ...deps(m) });
    expect(r).toMatchObject({ ok: true });
    await assentar(m, em('2027-01-30', '10:00'));
    const dif = await linha(D, (r as { cobrancaId: string }).cobrancaId);
    expect(dif).toMatchObject({ tipo: 'diferenca', plano: 'completo', status: 'pendente', valorCentavos: Math.floor((13990 - 8990) * 16 / 31), vencimento: '2027-02-02' });
    expect((await contaNoBanco(D)).plano).toBe('consultorio'); // a subida vale quando a diferença é paga
    await pagarNoAsaas(m, dif.asaasId!, em('2027-01-30', '10:05'));
    expect(await contaNoBanco(D)).toMatchObject({ plano: 'completo', assinaturaPeriodoFim: '2027-02-15' });
    // o job do worker levou o valor novo à assinatura e à cobrança dela já gerada (updatePendingPayments)
    expect(m.jobsFeitos).toContainEqual({ fila: 'asaas-assinatura-valor', dados: { tenantId: D.tenantId } });
    expect(m.sim.assinatura(sub)).toMatchObject({ value: 139.9 });
    expect(m.sim.cobrancas().find((c) => c.subscription === sub && c.dueDate === '2027-02-15')).toMatchObject({ value: 139.9, status: 'PENDING' });
    await tarde(m, '2027-01-30');

    // o débito de 15/02 sai pelo valor novo e estende o período uma vez, no plano novo
    await passarDias(m, '2027-01-31', '2027-02-16');
    expect(m.sim.cobrancas().find((c) => c.subscription === sub && c.dueDate === '2027-02-15')).toMatchObject({ value: 139.9, status: 'CONFIRMED' });
    expect(await contaNoBanco(D)).toMatchObject({ assinaturaEstado: 'ativa', plano: 'completo', assinaturaPeriodoFim: '2027-03-15' });
    expect(m.fins.get(D.tenantId)).toEqual([null, '2027-02-15', '2027-03-15']);
    const pagas = (await linhas(D))
      .filter((l) => l.status === 'paga')
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento))
      .map((l) => [l.tipo, l.plano, l.valorCentavos]);
    expect(pagas).toEqual([
      ['periodo', 'consultorio', 8990],
      ['diferenca', 'completo', Math.floor((13990 - 8990) * 16 / 31)],
      ['periodo', 'completo', 13990],
    ]);
    conferirEntregasEEmails(m);
  });

  it('Conta E: pagamento sem webhook nenhum (fila do Asaas pausada) no dia 8 do atraso entra pela conciliação das 07:30 e não é bloqueado às 08:00', { timeout: 300_000 }, async () => {
    const E = await novaConta('E');
    const m = await mundo('2027-01-31');
    m.webhooks = false;
    await ativa(m, E, { inicio: '2027-01-10', fim: '2027-02-10', forma: 'pix' });
    await acompanhar(m, E);

    await passarDias(m, '2027-01-31', '2027-02-17');
    expect(await estado(E)).toBe('em_atraso');
    const pix = (await linhas(E))[0];
    expect(pix).toMatchObject({ forma: 'pix', status: 'vencida', vencimento: '2027-02-10' });

    // 18/02 (dia 8 do atraso): ela paga às 07:10; nenhum evento chega
    await manha(m, '2027-02-18', {
      antesDaConciliacao: async () => {
        m.sim.pagar(pix.asaasId!, '2027-02-18');
        await assentar(m, em('2027-02-18', '07:10'));
        expect(await estado(E)).toBe('em_atraso');
      },
    });
    expect(await contaNoBanco(E)).toMatchObject({ assinaturaEstado: 'ativa', assinaturaPeriodoInicio: '2027-02-10', assinaturaPeriodoFim: '2027-03-10' });
    expect(await linha(E, pix.id)).toMatchObject({ status: 'paga' });
    await tarde(m, '2027-02-18');
    await passarDias(m, '2027-02-19', '2027-02-21');
    expect(await estado(E)).toBe('ativa');
    expect(m.entregas).toEqual([]);
    expect(m.fins.get(E.tenantId)).toEqual(['2027-02-10', '2027-03-10']);
    expect(emailsDe(m, E, 'pagamento_confirmado')).toHaveLength(1);
    conferirEntregasEEmails(m);
  });

  it('Conta F: mensal em cartão que vai a só exportar e paga de novo pelo cartão: a assinatura antiga sai antes da nova e o cartão é debitado uma vez por período', { timeout: 300_000 }, async () => {
    const F = await novaConta('F');
    const m = await mundo('2027-02-05');
    const clienteId = await ativa(m, F, { inicio: '2027-01-20', fim: '2027-02-20', forma: 'cartao' });
    // a assinatura sem cartão guardado (o cartão recusou na troca): no vencimento a cobrança vence
    const antiga = (await m.asaas.criarAssinatura({ clienteId, valorCentavos: 8990, proximoVencimento: '2027-02-20', descricao: 'NutriDeby', referencia: randomUUID() })).id;
    await dono.update(tenants).set({ asaasAssinaturaId: antiga }).where(eq(tenants.id, F.tenantId));
    await acompanhar(m, F);

    await passarDias(m, '2027-02-05', '2027-02-20');
    expect(await estado(F)).toBe('ativa');
    await passarDias(m, '2027-02-21', '2027-02-27');
    expect(await estado(F)).toBe('em_atraso');

    // 28/02 (dia 8): só exportar; o job do motor que apagaria a assinatura encontra o Asaas fora do ar
    m.falharJob = 'asaas-assinatura-cancelar';
    await manha(m, '2027-02-28');
    expect(await estado(F)).toBe('so_exportar');
    expect(m.jobs).toEqual([{ fila: 'asaas-assinatura-cancelar', dados: { tenantId: F.tenantId, assinaturaId: antiga } }]);
    expect(m.sim.assinatura(antiga)).toMatchObject({ deleted: false });
    // o espião do logger está vivo (a falha do Asaas foi registrada): a invariante "nenhuma conta falhou" não é vazia
    expect(avisos.mock.calls.some((c: unknown[]) => c[1] === 'asaas: falha')).toBe(true);

    // 10:00, ela paga pela tela no cartão: a antiga é apagada antes de a nova nascer (Decisão 27)
    const nova = await pagarPelaTela(m, F, { plano: 'consultorio', ciclo: 'mensal', forma: 'cartao', parcelas: 1 }, em('2027-02-28', '10:00'));
    const subNova = (await contaNoBanco(F)).asaasAssinaturaId!;
    expect(subNova).not.toBe(antiga);
    const ordem = m.sim.chamadas.map((c) => `${c.metodo} ${c.caminho}`);
    expect(ordem.indexOf(`DELETE /subscriptions/${antiga}`)).toBeGreaterThan(-1);
    // (o primeiro POST é o da antiga, feito acima; o último é o da tela)
    expect(ordem.indexOf(`DELETE /subscriptions/${antiga}`)).toBeLessThan(ordem.lastIndexOf('POST /subscriptions'));
    expect(ordem.filter((c) => c === 'POST /subscriptions')).toHaveLength(2);
    expect(m.sim.assinaturas().filter((a) => !a.deleted).map((a) => a.id)).toEqual([subNova]);
    // o retry do job do motor (404 = já apagada) não tira a nova da conta
    expect(m.jobs).toEqual([]);
    expect(m.jobsFeitos).toContainEqual({ fila: 'asaas-assinatura-cancelar', dados: { tenantId: F.tenantId, assinaturaId: antiga } });
    await pagarNoAsaas(m, nova.asaasId!, em('2027-02-28', '10:05'));
    expect(await contaNoBanco(F)).toMatchObject({ assinaturaEstado: 'ativa', asaasAssinaturaId: subNova, assinaturaPeriodoInicio: '2027-02-28', assinaturaPeriodoFim: '2027-03-28' });
    await tarde(m, '2027-02-28');

    // o mês seguinte: o cartão guardado é debitado uma vez, no vencimento
    await passarDias(m, '2027-03-01', '2027-03-29');
    expect(await contaNoBanco(F)).toMatchObject({ assinaturaEstado: 'ativa', assinaturaPeriodoFim: '2027-04-28' });
    const debitadas = m.sim.cobrancas().filter((c) => c.status === 'CONFIRMED').map((c) => [c.subscription, c.dueDate]);
    expect(debitadas).toEqual([
      [subNova, '2027-02-28'],
      [subNova, '2027-03-28'],
    ]);
    expect(m.sim.cobrancas().filter((c) => c.subscription === antiga).every((c) => c.deleted)).toBe(true);
    expect(m.fins.get(F.tenantId)).toEqual(['2027-02-20', '2027-03-28', '2027-04-28']);
    conferirEntregasEEmails(m);
  });

  it('Conta G: pausada em atraso paga e retomada (Decisão 22): a pausada continua pausada com o período pago e a retomada leva a ativa', { timeout: 300_000 }, async () => {
    const G = await novaConta('G');
    const m = await mundo('2027-02-04');
    await ativa(m, G, { inicio: '2027-01-15', fim: '2027-02-15', forma: 'pix' });
    await acompanhar(m, G);

    await passarDias(m, '2027-02-04', '2027-02-17');
    expect(await estado(G)).toBe('em_atraso');
    const pix = (await linhas(G))[0];

    // 18/02: a admin pausa (o ciclo congela); 20/02: ela paga o PIX vencido
    await manha(m, '2027-02-18');
    expect(await definirAssinatura(app.db, { adminUserId: ADMIN, tenantId: G.tenantId, estado: 'pausada', plano: null, agora: em('2027-02-18', '10:00') })).toEqual({ ok: true });
    expect(await contaNoBanco(G)).toMatchObject({ assinaturaEstado: 'pausada', assinaturaPausaDe: 'em_atraso', assinaturaPausaDias: 3 });
    await tarde(m, '2027-02-18');
    await passarDias(m, '2027-02-19', '2027-02-19');
    await manha(m, '2027-02-20');
    await pagarNoAsaas(m, pix.asaasId!, em('2027-02-20', '10:00'));
    expect(await contaNoBanco(G)).toMatchObject({
      assinaturaEstado: 'pausada',
      assinaturaPausaDe: 'ativa',
      assinaturaPausaDias: 0,
      assinaturaPeriodoInicio: '2027-02-20',
      assinaturaPeriodoFim: '2027-03-20',
    });
    await tarde(m, '2027-02-20');
    await passarDias(m, '2027-02-21', '2027-02-21');

    // 22/02: a admin retoma; a conta volta a ativa com o período pago, e o motor não a leva ao atraso
    await manha(m, '2027-02-22');
    expect(await retomarCiclo(app.db, { adminUserId: ADMIN, tenantId: G.tenantId, agora: em('2027-02-22', '10:00') })).toEqual({ ok: true });
    expect(await contaNoBanco(G)).toMatchObject({ assinaturaEstado: 'ativa', assinaturaPeriodoFim: '2027-03-20' });
    await tarde(m, '2027-02-22');
    await passarDias(m, '2027-02-23', '2027-03-02');
    expect(await estado(G)).toBe('ativa');
    expect(m.fins.get(G.tenantId)).toEqual(['2027-02-15', '2027-03-20']);
    expect((await linhas(G)).map((l) => l.status)).toEqual(['paga']);
    conferirEntregasEEmails(m);
  });

  it('Conta H: anual em cartão em 3x; as três parcelas confirmadas estendem o período uma vez e não sobrescrevem o asaas_id', { timeout: 300_000 }, async () => {
    const H = await novaConta('H');
    await emTeste(H, '2027-01-05');
    const m = await mundo('2027-01-20', [H]);
    await manha(m, '2027-01-20');
    const anual = await pagarPelaTela(m, H, { plano: 'consultorio', ciclo: 'anual', forma: 'cartao', parcelas: 3 }, em('2027-01-20', '10:00'));
    const parcelas = m.sim.cobrancas();
    expect(parcelas.map((c) => [c.installmentNumber, c.dueDate, c.value])).toEqual([
      [1, '2027-01-23', 299.66],
      [2, '2027-02-23', 299.66],
      [3, '2027-03-23', 299.68],
    ]);
    expect(anual).toMatchObject({ ciclo: 'anual', forma: 'cartao', parcelas: 3, valorCentavos: 89900, asaasId: parcelas[0].id, asaasParcelamentoId: parcelas[0].installment });
    await pagarNoAsaas(m, String(parcelas[0].id), em('2027-01-20', '10:05'));
    expect(m.sim.cobrancas().map((c) => c.status)).toEqual(['CONFIRMED', 'CONFIRMED', 'CONFIRMED']);
    await tarde(m, '2027-01-20');
    await passarDias(m, '2027-01-21', '2027-01-25');

    expect(await contaNoBanco(H)).toMatchObject({ assinaturaEstado: 'ativa', assinaturaCiclo: 'anual', assinaturaPeriodoInicio: '2027-01-20', assinaturaPeriodoFim: '2028-01-20' });
    expect(m.fins.get(H.tenantId)).toEqual([null, '2028-01-20']);
    const ls = await linhas(H);
    expect(ls).toHaveLength(1);
    expect(ls[0]).toMatchObject({ status: 'paga', asaasId: parcelas[0].id });
    expect(emailsDe(m, H, 'pagamento_confirmado')).toHaveLength(1);
    // os eventos das três parcelas chegaram (CONFIRMED e RECEIVED de cada, duas vezes)
    expect(new Set(m.entregas.filter((e) => e.tipo === 'PAYMENT_CONFIRMED').map((e) => e.recurso)).size).toBe(3);
    conferirEntregasEEmails(m);
  });

  it('(revisão final) Conta I: mensal em cartão pago pela tela no dia 7 do atraso (fim 20/02, pago 27/02): o período fica alinhado à assinatura e nenhum mês seguinte cai em atraso com o cartão em dia', { timeout: 600_000 }, async () => {
    const I = await novaConta('I');
    const m = await mundo('2027-02-05');
    const clienteId = await ativa(m, I, { inicio: '2027-01-20', fim: '2027-02-20', forma: 'cartao' });
    // a assinatura sem cartão guardado: no vencimento a cobrança vence e a conta entra em atraso
    const antiga = (await m.asaas.criarAssinatura({ clienteId, valorCentavos: 8990, proximoVencimento: '2027-02-20', descricao: 'NutriDeby', referencia: randomUUID() })).id;
    await dono.update(tenants).set({ asaasAssinaturaId: antiga }).where(eq(tenants.id, I.tenantId));
    await acompanhar(m, I);

    await passarDias(m, '2027-02-05', '2027-02-26');
    expect(await estado(I)).toBe('em_atraso');

    // 27/02 (dia 7 do atraso, antes do só exportar): ela paga pela tela no cartão; a assinatura nova vence hoje
    await manha(m, '2027-02-27');
    const nova = await pagarPelaTela(m, I, { plano: 'consultorio', ciclo: 'mensal', forma: 'cartao', parcelas: 1 }, em('2027-02-27', '10:00'));
    const subNova = (await contaNoBanco(I)).asaasAssinaturaId!;
    expect(nova).toMatchObject({ vencimento: '2027-02-27', asaasAssinaturaId: subNova });
    await pagarNoAsaas(m, nova.asaasId!, em('2027-02-27', '10:05'));
    // o período segue o vencimento da assinatura (27 de cada mês), não o fim antigo (20)
    expect(await contaNoBanco(I)).toMatchObject({ assinaturaEstado: 'ativa', assinaturaPeriodoInicio: '2027-02-27', assinaturaPeriodoFim: '2027-03-27' });
    await tarde(m, '2027-02-27');
    const avisosAntes = emailsDe(m, I, 'assinatura_aviso').length;

    // os dois meses seguintes: o cartão guardado é debitado no vencimento e a conta nunca sai de `ativa`
    await passarDias(m, '2027-02-28', '2027-04-28', async (d) => {
      expect(await estado(I), `em ${d}`).toBe('ativa');
    });
    expect(emailsDe(m, I, 'assinatura_aviso')).toHaveLength(avisosAntes);
    expect(await contaNoBanco(I)).toMatchObject({ assinaturaEstado: 'ativa', assinaturaPeriodoFim: '2027-05-27' });
    expect(m.sim.cobrancas().filter((c) => c.subscription === subNova && c.status === 'CONFIRMED').map((c) => c.dueDate)).toEqual(['2027-02-27', '2027-03-27', '2027-04-27']);
    expect(m.fins.get(I.tenantId)).toEqual(['2027-02-20', '2027-03-27', '2027-04-27', '2027-05-27']);
    conferirEntregasEEmails(m);
  });
});
