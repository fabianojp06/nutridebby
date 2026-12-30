import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { criarSimuladorAsaas, type SimuladorAsaas } from '../../../test/asaas-simulador';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Db } from '@/db/client';
import * as schema from '@/db/schema';
import { asaasEventos, cobrancas, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import type { JobDaCobranca } from './aplicar';
import { criarClienteAsaas, type ClienteAsaas } from './asaas/cliente';
import { rodarConciliacao } from './conciliacao';

// Planos e Cobrança, Entrega 3 (E3-04, Task 6): a conciliação de hora em hora, contra o simulador do Asaas e com o relógio
// passado como parâmetro. Varre TODAS as contas e `asaas_eventos`: um banco clonado só para este arquivo (test/ddl.ts).
const banco = bancoProprioParaDdl();
let app: { pool: Pool; db: Db };
let dono: Db;
beforeAll(() => {
  app = makeDb(banco.appUrl);
  dono = drizzle({ client: banco.pool, schema }) as unknown as Db;
});
afterAll(async () => {
  await app.pool.end();
});
afterEach(async () => {
  await dono.execute(
    sql`update tenants set assinatura_estado = 'isenta', assinatura_pausa_de = null, assinatura_pausa_dias = null, assinatura_ciclo = null, assinatura_forma = null, assinatura_renovacao_cancelada_em = null, asaas_ambiente = null, asaas_cliente_id = null, asaas_assinatura_id = null`,
  );
  await dono.execute(sql`delete from asaas_eventos`);
});

const HOJE = '2027-03-01';
const AGORA = new Date(`${HOJE}T15:30:00Z`); // 12:30 de Brasília
const minutosAntes = (n: number) => new Date(AGORA.getTime() - n * 60_000);
const calado = { info: () => undefined, warn: () => undefined, error: () => undefined };

type Mundo = { sim: SimuladorAsaas; asaas: ClienteAsaas; enviados: EmailMessage[]; jobs: JobDaCobranca[]; eventos: string[] };
function mundo(hoje = HOJE): Mundo {
  const sim = criarSimuladorAsaas();
  sim.avancarDia(hoje);
  return { sim, asaas: criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: calado }), enviados: [], jobs: [], eventos: [] };
}

type Conta = TenantDeTeste & { clienteId: string };
async function conta(
  m: Mundo,
  c: { estado?: EstadoAssinatura; plano?: string | null; periodoFim?: string | null; forma?: string; assinaturaId?: string | null; canceladaEm?: Date | null; pausaDe?: string } = {},
): Promise<Conta> {
  const T = await novoTenant(app.db, `Consultório ${randomUUID().slice(0, 6)}`);
  const clienteId = (await m.asaas.criarCliente({ nome: 'Pagadora', cpfCnpj: '52998224725', email: 'p@nutridebby.test', referencia: T.tenantId })).id;
  const estado = c.estado ?? 'ativa';
  await dono
    .update(tenants)
    .set({
      assinaturaEstado: estado,
      assinaturaEstadoEm: new Date('2027-01-01T15:00:00Z'),
      plano: c.plano === undefined ? 'consultorio' : c.plano,
      assinaturaPeriodoFim: c.periodoFim === undefined ? '2027-03-10' : c.periodoFim,
      assinaturaPeriodoInicio: '2027-02-10',
      assinaturaCicloRef: '2027-01-01',
      assinaturaCiclo: 'mensal',
      assinaturaForma: c.forma ?? 'pix',
      assinaturaRenovacaoCanceladaEm: c.canceladaEm ?? null,
      assinaturaPausaDe: estado === 'pausada' ? (c.pausaDe ?? 'ativa') : null,
      assinaturaPausaDias: estado === 'pausada' ? 0 : null,
      asaasAmbiente: 'sandbox',
      asaasClienteId: clienteId,
      asaasAssinaturaId: c.assinaturaId ?? null,
    })
    .where(eq(tenants.id, T.tenantId));
  return { ...T, clienteId };
}

const rodar = (m: Mundo, agora = AGORA) =>
  rodarConciliacao(app.db, agora, {
    asaas: m.asaas,
    ambiente: 'sandbox',
    appUrl: 'https://app.teste.dev',
    enfileirar: async (msg: EmailMessage) => {
      m.enviados.push(msg);
    },
    enfileirarJob: async (j: JobDaCobranca) => {
      m.jobs.push(j);
    },
    reenfileirarEvento: async (eventoId: string) => {
      m.eventos.push(eventoId);
    },
  });

type NovaLinha = Partial<typeof cobrancas.$inferInsert> & { status: string };
async function linha(T: TenantDeTeste, l: NovaLinha) {
  const [r] = await withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) =>
      tx
        .insert(cobrancas)
        .values({ tenantId: T.tenantId, ambiente: 'sandbox', tipo: 'periodo', plano: 'consultorio', ciclo: 'mensal', forma: 'pix', valorCentavos: 8990, vencimento: '2027-03-10', ...l })
        .returning(),
    app.db,
  );
  return r;
}
const linhas = (T: TenantDeTeste) =>
  withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) => tx.select().from(cobrancas).where(eq(cobrancas.tenantId, T.tenantId)).orderBy(asc(cobrancas.createdAt), asc(cobrancas.id)),
    app.db,
  );
const contaNoBanco = async (T: TenantDeTeste) => (await dono.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0];
const pixNoSimulador = (m: Mundo, T: Conta, referencia: string, vencimento = '2027-03-10') =>
  m.asaas.criarCobranca({ clienteId: T.clienteId, forma: 'PIX', valorCentavos: 8990, vencimento, descricao: 'NutriDeby', referencia, parcelas: 1 });

describe('rodarConciliacao (E3-04)', () => {
  it('um pagamento feito no simulador sem webhook é aplicado na rodada seguinte (o período estende uma vez)', async () => {
    const m = mundo();
    const T = await conta(m);
    const id = randomUUID();
    const c = await pixNoSimulador(m, T, id);
    await linha(T, { id, status: 'pendente', asaasId: c.id });
    m.sim.pagar(c.id);
    const r = await rodar(m);
    expect(r).toMatchObject({ aplicadas: 1 });
    expect(r.conferidas).toBeGreaterThanOrEqual(1);
    expect((await linhas(T))[0]).toMatchObject({ status: 'paga' });
    expect((await contaNoBanco(T)).assinaturaPeriodoFim).toBe('2027-04-10');
    expect(m.enviados.filter((e) => e.tipo === 'pagamento_confirmado')).toHaveLength(1);
    // a rodada seguinte não relê a paga nem estende de novo
    expect(await rodar(m)).toMatchObject({ aplicadas: 0 });
    expect((await contaNoBanco(T)).assinaturaPeriodoFim).toBe('2027-04-10');
  });

  it('a `criando` órfã (o Asaas criou, o prazo esgotou) é recuperada pela referência; a perdida há 35 min vira `falhou`; a de 20 min sem nada espera', async () => {
    const m = mundo();
    const A = await conta(m);
    const B = await conta(m);
    const C = await conta(m);
    const orfa = await linha(A, { status: 'criando', createdAt: minutosAntes(15) });
    const c = await pixNoSimulador(m, A, orfa.id);
    await linha(B, { status: 'criando', createdAt: minutosAntes(35) });
    await linha(C, { status: 'criando', createdAt: minutosAntes(20) });
    const r = await rodar(m);
    expect(r.recuperadas).toBe(1);
    expect((await linhas(A))[0]).toMatchObject({ status: 'pendente', asaasId: c.id, linkFatura: c.linkFatura });
    expect((await linhas(B))[0]).toMatchObject({ status: 'falhou' });
    expect((await linhas(C))[0]).toMatchObject({ status: 'criando' });
  });

  it('a `criando` recente (menos de 10 min) nem é procurada', async () => {
    const m = mundo();
    const A = await conta(m);
    await linha(A, { status: 'criando', createdAt: minutosAntes(5) });
    m.sim.chamadas.length = 0;
    await rodar(m);
    expect(m.sim.chamadas.filter((ch) => ch.caminho === '/payments' && ch.metodo === 'GET')).toEqual([]);
    expect((await linhas(A))[0]).toMatchObject({ status: 'criando' });
  });

  it('(rev. 1) a cobrança da assinatura criada pelo simulador (avancarDia) e paga sem webhook nem linha é aplicada pela leitura de /subscriptions/{id}/payments', async () => {
    const m = mundo('2027-01-20');
    const T = await conta(m, { forma: 'cartao', periodoFim: '2027-02-10' });
    // a 1ª fatura da assinatura (a da tela, referência = a linha), já paga e aplicada
    const primeira = await linha(T, { status: 'criando', forma: 'cartao', vencimento: '2027-02-10' });
    const sub = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 8990, proximoVencimento: '2027-02-10', descricao: 'NutriDeby', referencia: primeira.id });
    const pay1 = m.sim.cobrancas().find((p) => p.subscription === sub.id)!;
    await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) => tx.update(cobrancas).set({ status: 'paga', asaasId: String(pay1.id), asaasAssinaturaId: sub.id, pagoEm: new Date('2027-01-20T15:00:00Z') }).where(eq(cobrancas.id, primeira.id)),
      app.db,
    );
    m.sim.pagar(String(pay1.id), '2027-01-20');
    await dono.update(tenants).set({ asaasAssinaturaId: sub.id, assinaturaPeriodoFim: '2027-03-10' }).where(eq(tenants.id, T.tenantId));
    // o mês seguinte: o simulador cria a cobrança (40 dias antes) e debita o cartão guardado no vencimento
    m.sim.avancarDia('2027-03-10');
    const pay2 = m.sim.cobrancas().find((p) => p.subscription === sub.id && p.dueDate === '2027-03-10')!;
    expect(pay2).toMatchObject({ status: 'CONFIRMED', externalReference: primeira.id });

    const r = await rodar(m, new Date('2027-03-10T15:30:00Z'));
    expect(r.aplicadas).toBeGreaterThanOrEqual(1);
    const ls = await linhas(T);
    expect(ls.find((l) => l.asaasId === pay2.id)).toMatchObject({ status: 'paga', forma: 'cartao', duplicidade: false });
    expect(ls.find((l) => l.id === primeira.id)).toMatchObject({ asaasId: pay1.id, status: 'paga' });
    expect((await contaNoBanco(T)).assinaturaPeriodoFim).toBe('2027-04-10');
  });

  it('(rev. 1) evento com processado_em nulo há 2 horas é reenfileirado; o de 30 minutos e o processado, não', async () => {
    const m = mundo();
    await app.db.insert(asaasEventos).values([
      { id: 'evt_parado', evento: 'PAYMENT_RECEIVED', recursoId: 'pay_x', recebidoEm: minutosAntes(120) },
      { id: 'evt_recente', evento: 'PAYMENT_RECEIVED', recursoId: 'pay_y', recebidoEm: minutosAntes(30) },
      { id: 'evt_feito', evento: 'PAYMENT_RECEIVED', recursoId: 'pay_z', recebidoEm: minutosAntes(120), processadoEm: minutosAntes(110), resultado: 'aplicado' },
    ]);
    await rodar(m);
    expect(m.eventos).toEqual(['evt_parado']);
  });

  it('(Decisão 25) o evento de 91 dias some e o de 89 fica', async () => {
    const m = mundo();
    const dias = (n: number) => new Date(AGORA.getTime() - n * 86_400_000);
    await app.db.insert(asaasEventos).values([
      { id: 'evt_91', evento: 'PAYMENT_RECEIVED', recebidoEm: dias(91), processadoEm: dias(91), resultado: 'aplicado' },
      { id: 'evt_89', evento: 'PAYMENT_RECEIVED', recebidoEm: dias(89), processadoEm: dias(89), resultado: 'aplicado' },
    ]);
    const r = await rodar(m);
    expect(r.eventosApagados).toBe(1);
    expect((await dono.select({ id: asaasEventos.id }).from(asaasEventos)).map((e) => e.id)).toEqual(['evt_89']);
  });

  it('(rev. 2) a assinatura de quem cancelou a renovação, e das contas isenta, pausada e só exportar, é apagada no Asaas e o id sai da conta; a da ativa em dia fica', async () => {
    const m = mundo();
    const assinatura = async (T: Conta) => {
      const s = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 8990, proximoVencimento: '2027-03-10', descricao: 'NutriDeby', referencia: randomUUID() });
      await dono.update(tenants).set({ asaasAssinaturaId: s.id }).where(eq(tenants.id, T.tenantId));
      return s.id;
    };
    const cancelou = await conta(m, { forma: 'cartao', canceladaEm: new Date('2027-02-20T15:00:00Z') });
    const isenta = await conta(m, { estado: 'isenta', forma: 'cartao' });
    const pausada = await conta(m, { estado: 'pausada', forma: 'cartao' });
    const soExportar = await conta(m, { estado: 'so_exportar', forma: 'cartao' });
    const emDia = await conta(m, { forma: 'cartao' });
    const ids = { cancelou: await assinatura(cancelou), isenta: await assinatura(isenta), pausada: await assinatura(pausada), soExportar: await assinatura(soExportar), emDia: await assinatura(emDia) };

    const r = await rodar(m);
    expect(r.canceladas).toBeGreaterThanOrEqual(4);
    for (const [T, id] of [[cancelou, ids.cancelou], [isenta, ids.isenta], [pausada, ids.pausada], [soExportar, ids.soExportar]] as const) {
      expect(m.sim.assinatura(id)).toMatchObject({ deleted: true });
      expect((await contaNoBanco(T)).asaasAssinaturaId).toBeNull();
    }
    expect(m.sim.assinatura(ids.emDia)).toMatchObject({ deleted: false });
    expect((await contaNoBanco(emDia)).asaasAssinaturaId).toBe(ids.emDia);
  });

  /**
   * Revisão final (crítico 1): o mensal no cartão pedido pela tela fora de `ativa`/`em_atraso` — a linha da tela
   * (`solicitado_por`) ligada à 1ª fatura da assinatura, como `iniciarPagamento` a deixa.
   */
  async function pedidoNoCartao(m: Mundo, T: Conta, p: { vencimento?: string; criadoEm?: Date; status?: 'pendente' | 'vencida' } = {}) {
    const vencimento = p.vencimento ?? HOJE;
    const l = await linha(T, { status: 'criando', forma: 'cartao', vencimento, solicitadoPor: T.nutriId, createdAt: p.criadoEm ?? minutosAntes(5) });
    const sub = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 8990, proximoVencimento: vencimento, descricao: 'NutriDeby', referencia: l.id });
    const pay = m.sim.cobrancas().find((c) => c.subscription === sub.id)!;
    if (p.status === 'vencida') m.sim.vencer(String(pay.id));
    await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) => tx.update(cobrancas).set({ status: p.status ?? 'pendente', asaasId: String(pay.id), asaasAssinaturaId: sub.id }).where(eq(cobrancas.id, l.id)),
      app.db,
    );
    await dono.update(tenants).set({ asaasAssinaturaId: sub.id }).where(eq(tenants.id, T.tenantId));
    return { linhaId: l.id, assinaturaId: sub.id, pagamentoId: String(pay.id) };
  }

  it('(revisão final) o mensal no cartão pedido pela tela em teste, só exportar ou encerrada 5 minutos antes continua: a assinatura, a fatura e a linha', async () => {
    const m = mundo();
    const casos = [];
    for (const estado of ['teste', 'so_exportar', 'encerrada'] as const) {
      const T = await conta(m, { estado, forma: 'cartao', periodoFim: estado === 'teste' ? null : '2027-02-10' });
      casos.push({ estado, T, ...(await pedidoNoCartao(m, T)) });
    }
    await rodar(m);
    for (const c of casos) {
      expect(m.sim.assinatura(c.assinaturaId), c.estado).toMatchObject({ deleted: false });
      expect(m.sim.cobranca(c.pagamentoId), c.estado).toMatchObject({ deleted: false });
      expect((await contaNoBanco(c.T)).asaasAssinaturaId, c.estado).toBe(c.assinaturaId);
      expect((await linhas(c.T)).find((l) => l.id === c.linhaId), c.estado).toMatchObject({ status: 'pendente' });
    }
  });

  it('(revisão final) o mensal no cartão pedido em teste e pago sem o webhook: o passo 2 aplica e a assinatura fica (o estado é relido)', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', forma: 'cartao', periodoFim: null });
    const p = await pedidoNoCartao(m, T);
    m.sim.pagar(p.pagamentoId);
    await rodar(m);
    expect(await contaNoBanco(T)).toMatchObject({ assinaturaEstado: 'ativa', asaasAssinaturaId: p.assinaturaId });
    expect(m.sim.assinatura(p.assinaturaId)).toMatchObject({ deleted: false });
    expect((await linhas(T)).find((l) => l.id === p.linhaId)).toMatchObject({ status: 'paga' });
  });

  it('(revisão final) o pedido vencido há mais de 3 dias úteis não segura mais: a assinatura de quem ficou em só exportar sem pagar é apagada', async () => {
    const m = mundo();
    // 22/02 (segunda) + 3 dias úteis = 25/02; em 01/03 já passou
    const T = await conta(m, { estado: 'so_exportar', forma: 'cartao' });
    const p = await pedidoNoCartao(m, T, { vencimento: '2027-02-22', criadoEm: minutosAntes(60 * 24 * 8), status: 'vencida' });
    // 25/02 + 3 dias úteis = 02/03: ainda segura em 01/03
    const U = await conta(m, { estado: 'so_exportar', forma: 'cartao' });
    const q = await pedidoNoCartao(m, U, { vencimento: '2027-02-25', criadoEm: minutosAntes(60 * 24 * 5), status: 'vencida' });
    await rodar(m);
    expect(m.sim.assinatura(p.assinaturaId)).toMatchObject({ deleted: true });
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBeNull();
    expect(m.sim.assinatura(q.assinaturaId)).toMatchObject({ deleted: false });
    expect((await contaNoBanco(U)).asaasAssinaturaId).toBe(q.assinaturaId);
  });

  it('(rev. 8) a `periodo` aberta de conta com a renovação cancelada é cancelada no Asaas e no banco; a pedida depois do cancelamento fica', async () => {
    const m = mundo();
    const T = await conta(m, { canceladaEm: minutosAntes(60 * 24) });
    const id = randomUUID();
    const c = await pixNoSimulador(m, T, id);
    await linha(T, { id, status: 'pendente', asaasId: c.id, createdAt: minutosAntes(60 * 48) });
    const U = await conta(m, { estado: 'so_exportar', canceladaEm: minutosAntes(60 * 48) });
    const id2 = randomUUID();
    const c2 = await pixNoSimulador(m, U, id2, '2027-03-04');
    await linha(U, { id: id2, status: 'pendente', asaasId: c2.id, createdAt: minutosAntes(60), solicitadoPor: U.nutriId, vencimento: '2027-03-04' });

    const r = await rodar(m);
    expect(r.canceladas).toBeGreaterThanOrEqual(1);
    expect((await linhas(T))[0]).toMatchObject({ status: 'cancelada' });
    expect(m.sim.cobranca(c.id)).toMatchObject({ deleted: true });
    expect((await linhas(U))[0]).toMatchObject({ status: 'pendente' });
    expect(m.sim.cobranca(c2.id)).toMatchObject({ deleted: false });
  });

  it('a `diferenca` aberta é cancelada depois do vencimento + 3 dias úteis; a do prazo fica', async () => {
    const m = mundo();
    const T = await conta(m);
    const U = await conta(m);
    // 22/02/2027 (segunda) + 3 dias úteis = 25/02; em 01/03 já passou
    const id = randomUUID();
    const c = await m.asaas.criarCobranca({ clienteId: T.clienteId, forma: 'PIX', valorCentavos: 2000, vencimento: '2027-02-22', descricao: 'diferença', referencia: id, parcelas: 1 });
    m.sim.vencer(c.id);
    await linha(T, { id, tipo: 'diferenca', status: 'vencida', asaasId: c.id, valorCentavos: 2000, vencimento: '2027-02-22' });
    // 25/02 + 3 dias úteis = 02/03: ainda no prazo em 01/03
    const id2 = randomUUID();
    const c2 = await m.asaas.criarCobranca({ clienteId: U.clienteId, forma: 'PIX', valorCentavos: 2000, vencimento: '2027-02-25', descricao: 'diferença', referencia: id2, parcelas: 1 });
    m.sim.vencer(c2.id);
    await linha(U, { id: id2, tipo: 'diferenca', status: 'vencida', asaasId: c2.id, valorCentavos: 2000, vencimento: '2027-02-25' });

    await rodar(m);
    expect((await linhas(T))[0]).toMatchObject({ status: 'cancelada' });
    expect(m.sim.cobranca(c.id)).toMatchObject({ deleted: true });
    expect((await linhas(U))[0]).toMatchObject({ status: 'vencida' });
    expect(m.sim.cobranca(c2.id)).toMatchObject({ deleted: false });
  });

  it('reenfileira o asaas-nota da paga sem nota há mais de 1 hora; a recém-paga e a que já tem nota, não', async () => {
    const m = mundo();
    const T = await conta(m);
    const velha = await linha(T, { status: 'paga', asaasId: `pay_n1_${randomUUID().slice(0, 6)}`, pagoEm: minutosAntes(120), vencimento: '2027-02-10' });
    await linha(T, { status: 'paga', asaasId: `pay_n2_${randomUUID().slice(0, 6)}`, pagoEm: minutosAntes(30), vencimento: '2027-02-11' });
    await linha(T, { status: 'paga', asaasId: `pay_n3_${randomUUID().slice(0, 6)}`, pagoEm: minutosAntes(120), vencimento: '2027-02-12', notaStatus: 'agendada' });
    await rodar(m);
    expect(m.jobs.filter((j) => j.fila === 'asaas-nota')).toEqual([{ fila: 'asaas-nota', dados: { tenantId: T.tenantId, cobrancaId: velha.id } }]);
  });

  it('uma conta que falha não para as outras', async () => {
    const m = mundo();
    const A = await conta(m);
    const B = await conta(m);
    const [primeira, segunda] = [A, B].sort((x, y) => x.tenantId.localeCompare(y.tenantId));
    const ida = randomUUID();
    const ca = await pixNoSimulador(m, primeira, ida);
    await linha(primeira, { id: ida, status: 'pendente', asaasId: ca.id });
    const idb = randomUUID();
    const cb = await pixNoSimulador(m, segunda, idb);
    await linha(segunda, { id: idb, status: 'pendente', asaasId: cb.id });
    m.sim.pagar(ca.id);
    m.sim.pagar(cb.id);
    m.sim.falharProxima('indisponivel');
    await rodar(m);
    expect((await linhas(primeira))[0]).toMatchObject({ status: 'pendente' });
    expect((await linhas(segunda))[0]).toMatchObject({ status: 'paga' });
  });
});
