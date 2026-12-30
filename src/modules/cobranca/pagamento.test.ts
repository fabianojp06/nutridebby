import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { criarSimuladorAsaas, type SimuladorAsaas } from '../../../test/asaas-simulador';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { cobrancas, tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { arquivarPaciente } from '@/modules/pacientes/lgpd';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import { gravarClienteAsaas, limparAgendamento } from '@/modules/plataforma/assinatura-asaas';
import { criarClienteAsaas, type ClienteAsaas } from './asaas/cliente';
import type { AmbienteAsaas } from './asaas/config';
import { cobrancaAberta, iniciarPagamento, pagamentoLiberado, pixDaCobranca, type PedidoDePagamento } from './pagamento';
import { MSG_COBRANCA as M } from './textos';

// Planos e Cobrança, Entrega 3 (E3-03, Task 5): o pedido de pagamento da tela, contra o simulador do Asaas (o CI não tem
// internet nem chave). Decisões 1, 5, 6, 10, 21, 26, 27 e 28; (rev. 1, 2, 7, 10, 14 e 16).
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const HOJE = '2027-03-10';
const AGORA = new Date(`${HOJE}T15:00:00Z`); // 12:00 em Brasília
const CPF = '52998224725';
const CPF_FORMATADO = '529.982.247-25';
const calado = { info: () => undefined, warn: () => undefined, error: () => undefined };

type Mundo = { sim: SimuladorAsaas; asaas: ClienteAsaas; ambiente: AmbienteAsaas };
function mundo(ambiente: AmbienteAsaas = 'sandbox'): Mundo {
  const sim = criarSimuladorAsaas({ ambiente });
  sim.avancarDia(HOJE);
  return { sim, asaas: criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: calado }), ambiente };
}

type Conta = TenantDeTeste & { email: string; clienteId: string | null };
async function conta(
  m: Mundo,
  c: {
    estado: EstadoAssinatura;
    plano?: string | null;
    periodoFim?: string | null;
    ciclo?: string | null;
    forma?: string | null;
    comCliente?: boolean;
    assinaturaId?: string | null;
    dadosEliminados?: boolean;
  },
): Promise<Conta> {
  const T = await novoTenant(app.db, `Consultório ${randomUUID().slice(0, 6)}`);
  const [u] = await app.db.select({ email: user.email }).from(user).where(eq(user.id, T.nutriId));
  const clienteId = c.comCliente ? (await m.asaas.criarCliente({ nome: 'Pagadora', cpfCnpj: CPF, email: 'p@nutridebby.test', referencia: T.tenantId })).id : null;
  await app.db
    .update(tenants)
    .set({
      assinaturaEstado: c.estado,
      assinaturaEstadoEm: new Date('2027-03-01T15:00:00Z'),
      plano: c.plano ?? null,
      assinaturaPeriodoFim: c.periodoFim ?? null,
      assinaturaPeriodoInicio: c.periodoFim ? '2027-02-05' : null,
      assinaturaCiclo: c.ciclo ?? null,
      assinaturaForma: c.forma ?? null,
      assinaturaCicloRef: c.periodoFim ?? '2027-03-01',
      asaasAmbiente: clienteId ? m.ambiente : null,
      asaasClienteId: clienteId,
      asaasAssinaturaId: c.assinaturaId ?? null,
      dadosEliminadosEm: c.dadosEliminados ? new Date('2027-03-02T15:00:00Z') : null,
    })
    .where(eq(tenants.id, T.tenantId));
  m.sim.chamadas.length = 0;
  return { ...T, email: u.email, clienteId };
}

const deps = (m: Mundo, extra: { emProducao?: boolean } = {}) => ({ db: app.db, asaas: m.asaas, ambiente: m.ambiente, agora: AGORA, emProducao: extra.emProducao ?? false });
const pedido = (p: Partial<PedidoDePagamento> = {}): PedidoDePagamento => ({ plano: 'consultorio', ciclo: 'mensal', forma: 'pix', parcelas: 1, ...p });
const linhas = (T: TenantDeTeste) =>
  withTenant(T.ctx, (tx) => tx.select().from(cobrancas).where(eq(cobrancas.tenantId, T.tenantId)).orderBy(asc(cobrancas.createdAt), asc(cobrancas.id)), app.db);
const contaNoBanco = async (T: TenantDeTeste) => (await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0];
const chamadas = (m: Mundo, metodo: string, prefixo: string) => m.sim.chamadas.filter((c) => c.metodo === metodo && c.caminho.startsWith(prefixo));

/** A renovação aberta, gravada pelo worker como a renovação (Task 6) a grava, com a cobrança criada no simulador. */
async function renovacaoAberta(m: Mundo, T: Conta, r: { plano: string; ciclo: 'mensal' | 'anual'; forma: 'pix' | 'boleto'; valor: number; vencimento: string; status: 'pendente' | 'vencida' }) {
  const c = await m.asaas.criarCobranca({ clienteId: T.clienteId!, forma: r.forma === 'pix' ? 'PIX' : 'BOLETO', valorCentavos: r.valor, vencimento: r.vencimento, descricao: 'renovação', referencia: randomUUID(), parcelas: 1 });
  if (r.status === 'vencida') m.sim.vencer(c.id);
  const [l] = await withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) =>
      tx
        .insert(cobrancas)
        .values({ tenantId: T.tenantId, ambiente: m.ambiente, tipo: 'periodo', plano: r.plano, ciclo: r.ciclo, forma: r.forma, valorCentavos: r.valor, vencimento: r.vencimento, status: r.status, asaasId: c.id, linkFatura: c.linkFatura })
        .returning(),
    app.db,
  );
  m.sim.chamadas.length = 0;
  return { linha: l, asaasId: c.id };
}

describe('iniciarPagamento: o primeiro pagamento', () => {
  it('PIX no teste: cria o cliente uma vez (o segundo pedido reaproveita) e uma cobrança pendente com vencimento hoje + 3', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste' });
    const r = await iniciarPagamento(T.ctx, pedido({ documento: CPF_FORMATADO, nomeNaNota: 'Débora Nutri ME' }), deps(m));
    expect(r).toMatchObject({ ok: true });
    const [l] = await linhas(T);
    expect(l).toMatchObject({ status: 'pendente', tipo: 'periodo', plano: 'consultorio', ciclo: 'mensal', forma: 'pix', parcelas: 1, valorCentavos: 8990, vencimento: '2027-03-13', ambiente: 'sandbox', solicitadoPor: T.nutriId });
    expect(l.asaasId).toMatch(/^pay_/);
    expect(l.linkFatura).toContain(l.asaasId!);
    expect('ok' in r && r.cobrancaId).toBe(l.id);
    const [criacao] = chamadas(m, 'POST', '/customers');
    expect(criacao.corpo).toMatchObject({ name: 'Débora Nutri ME', cpfCnpj: CPF, email: T.email, externalReference: T.tenantId, notificationDisabled: true });
    const pagamento = chamadas(m, 'POST', '/payments')[0].corpo as Record<string, unknown>;
    expect(pagamento).toMatchObject({ billingType: 'PIX', value: 89.9, dueDate: '2027-03-13', externalReference: l.id });
    expect(await contaNoBanco(T)).toMatchObject({ asaasAmbiente: 'sandbox', asaasClienteId: m.sim.clientes()[0].id });

    // o segundo pedido (boleto) não pede o documento de novo e reaproveita o cliente
    const r2 = await iniciarPagamento(T.ctx, pedido({ forma: 'boleto' }), deps(m));
    expect(r2).toMatchObject({ ok: true });
    expect(m.sim.clientes()).toHaveLength(1);
    expect(chamadas(m, 'POST', '/customers')).toHaveLength(1);
  });

  it('sem nome para a nota, o cliente leva o nome do consultório', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'so_exportar' });
    expect(await iniciarPagamento(T.ctx, pedido({ documento: '11.222.333/0001-81' }), deps(m))).toMatchObject({ ok: true });
    expect(chamadas(m, 'POST', '/customers')[0].corpo).toMatchObject({ name: T.tenant.nomeExibicao, cpfCnpj: '11222333000181' });
  });

  it('anual em cartão em 3x: installmentCount 3 e totalValue 899, uma linha só com o parcelamento', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    expect(await iniciarPagamento(T.ctx, pedido({ ciclo: 'anual', forma: 'cartao', parcelas: 3 }), deps(m))).toMatchObject({ ok: true });
    const corpo = chamadas(m, 'POST', '/payments')[0].corpo as Record<string, unknown>;
    expect(corpo).toMatchObject({ billingType: 'CREDIT_CARD', installmentCount: 3, totalValue: 899, dueDate: '2027-03-13' });
    const ls = await linhas(T);
    expect(ls).toHaveLength(1);
    expect(ls[0]).toMatchObject({ status: 'pendente', forma: 'cartao', ciclo: 'anual', parcelas: 3, valorCentavos: 89900 });
    expect(ls[0].asaasParcelamentoId).toMatch(/^ins_/);
    expect(chamadas(m, 'POST', '/subscriptions')).toHaveLength(0);
  });

  it.each([
    ['2 parcelas no PIX', pedido({ parcelas: 2 })],
    ['2 parcelas no mensal em cartão', pedido({ forma: 'cartao', parcelas: 2 })],
    ['4 parcelas no anual em cartão', pedido({ ciclo: 'anual', forma: 'cartao', parcelas: 4 })],
    ['0 parcela', pedido({ ciclo: 'anual', forma: 'cartao', parcelas: 0 })],
    ['parcela fracionada', pedido({ ciclo: 'anual', forma: 'cartao', parcelas: 1.5 })],
  ])('%s: erro e nada no Asaas', async (_caso, p) => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    expect(await iniciarPagamento(T.ctx, p, deps(m))).toEqual({ erro: M.parcelasInvalidas });
    expect(m.sim.chamadas).toHaveLength(0);
    expect(await linhas(T)).toHaveLength(0);
  });

  it('plano, ciclo ou forma fora da lista: erro e nada no Asaas', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    for (const p of [pedido({ plano: 'ouro' as never }), pedido({ ciclo: 'semanal' as never }), pedido({ forma: 'cheque' as never })]) {
      expect(await iniciarPagamento(T.ctx, p, deps(m))).toEqual({ erro: M.escolhaInvalida });
    }
    expect(m.sim.chamadas).toHaveLength(0);
  });

  it('Essencial com 31 ativos: o erro com pacientesAMais 1 e nada no Asaas; com 30, passa', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    const pacientes = [];
    for (let i = 0; i < 31; i++) pacientes.push(await novoPaciente(app.db, T.ctx));
    expect(await iniciarPagamento(T.ctx, pedido({ plano: 'essencial' }), deps(m))).toEqual({ erro: 'O plano Essencial permite 30 pacientes ativos. Arquive 1 para escolher este plano.', pacientesAMais: 1 });
    expect(m.sim.chamadas).toHaveLength(0);
    await arquivarPaciente(T.ctx, pacientes[0].id, app.db);
    expect(await iniciarPagamento(T.ctx, pedido({ plano: 'essencial' }), deps(m))).toMatchObject({ ok: true });
  });

  it('prazo esgotado: a linha fica criando, a resposta é "confirmando", e um segundo pedido não cria outra', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    m.sim.falharProxima('tempo_esgotado', { processar: true });
    expect(await iniciarPagamento(T.ctx, pedido(), deps(m))).toEqual({ erro: M.confirmando });
    const [l] = await linhas(T);
    expect(l).toMatchObject({ status: 'criando', asaasId: null });
    // o Asaas criou: a conciliação (Task 6) a acha pela referência
    expect(m.sim.cobrancas().filter((c) => c.externalReference === l.id)).toHaveLength(1);
    const antes = m.sim.chamadas.length;
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'boleto' }), deps(m))).toEqual({ erro: M.confirmando });
    expect(await linhas(T)).toHaveLength(1);
    expect(chamadas(m, 'POST', '/payments').length).toBe(1);
    expect(m.sim.chamadas.length).toBe(antes);
  });

  it('recusado: a linha vai a falhou, a resposta é "recusada", e o pedido seguinte cria outra', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    m.sim.falharProxima('recusado');
    expect(await iniciarPagamento(T.ctx, pedido(), deps(m))).toEqual({ erro: M.recusada });
    expect((await linhas(T))[0]).toMatchObject({ status: 'falhou', asaasId: null });
    expect(await iniciarPagamento(T.ctx, pedido(), deps(m))).toMatchObject({ ok: true });
    expect((await linhas(T)).map((l) => l.status)).toEqual(['falhou', 'pendente']);
  });

  it('Asaas fora do ar: a linha vai a falhou e a resposta é "tente de novo"', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    m.sim.falharProxima('indisponivel');
    expect(await iniciarPagamento(T.ctx, pedido(), deps(m))).toEqual({ erro: M.tenteDeNovo });
    expect((await linhas(T))[0]).toMatchObject({ status: 'falhou' });
  });

  it('pedir PIX com um boleto aberto cancela o boleto no Asaas e cria o PIX', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    await iniciarPagamento(T.ctx, pedido({ forma: 'boleto' }), deps(m));
    const [boleto] = await linhas(T);
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'pix' }), deps(m))).toMatchObject({ ok: true });
    expect(m.sim.cobranca(boleto.asaasId!)?.deleted).toBe(true);
    const ls = await linhas(T);
    expect(ls.map((l) => [l.forma, l.status])).toEqual([
      ['boleto', 'cancelada'],
      ['pix', 'pendente'],
    ]);
    const ordem = m.sim.chamadas.map((c) => `${c.metodo} ${c.caminho}`);
    expect(ordem.indexOf(`DELETE /payments/${boleto.asaasId}`)).toBeLessThan(ordem.lastIndexOf('POST /payments'));
  });

  it('a recepção é recusada, sem nada no Asaas', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    expect(await iniciarPagamento({ ...T.ctx, role: 'recepcao' }, pedido(), deps(m))).toEqual({ erro: M.soANutricionista });
    expect(m.sim.chamadas).toHaveLength(0);
  });

  it.each([['52998224724'], ['123'], [''], [undefined]])('documento %s sem cliente no ambiente: "Confira o CPF ou CNPJ."', async (documento) => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste' });
    expect(await iniciarPagamento(T.ctx, pedido({ documento }), deps(m))).toEqual({ erro: M.documentoInvalido });
    expect(m.sim.chamadas).toHaveLength(0);
    expect(await linhas(T)).toHaveLength(0);
  });

  it('o documento não aparece em nenhuma linha do banco (cobrancas, tenants, audit_log)', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste' });
    expect(await iniciarPagamento(T.ctx, pedido({ documento: CPF_FORMATADO }), deps(m))).toMatchObject({ ok: true });
    for (const tabela of ['cobrancas', 'tenants', 'audit_log']) {
      const r = await owner.db.execute(sql`select count(*)::int as n from ${sql.identifier(tabela)} t where t::text like ${`%${CPF}%`} or t::text like ${`%${CPF_FORMATADO}%`}`);
      expect((r.rows[0] as { n: number }).n, tabela).toBe(0);
    }
  });

  it.each([
    ['isenta', { estado: 'isenta' as const }],
    ['pausada', { estado: 'pausada' as const }],
    ['ativa com período e sem renovação aberta', { estado: 'ativa' as const, plano: 'consultorio', periodoFim: '2027-04-05', ciclo: 'mensal', forma: 'pix' }],
    ['encerrada com os dados eliminados', { estado: 'encerrada' as const, dadosEliminados: true }],
  ])('%s: não há cobrança a gerar', async (_caso, c) => {
    const m = mundo();
    const T = await conta(m, { ...c, comCliente: true });
    expect(await iniciarPagamento(T.ctx, pedido(), deps(m))).toEqual({ erro: M.naoPodePagarAgora });
    expect(m.sim.chamadas).toHaveLength(0);
  });

  it.each([
    ['ativa sem período (Decisão 21)', { estado: 'ativa' as const, plano: 'completo' }],
    ['encerrada ainda com os dados', { estado: 'encerrada' as const }],
    ['só exportar', { estado: 'so_exportar' as const }],
  ])('%s: pode pagar', async (_caso, c) => {
    const m = mundo();
    const T = await conta(m, { ...c, comCliente: true });
    expect(await iniciarPagamento(T.ctx, pedido(), deps(m))).toMatchObject({ ok: true });
  });
});

describe('iniciarPagamento: trocar a forma da renovação (rev. 7, Decisão 10)', () => {
  it('em atraso com a renovação PIX vencida: pedir boleto cancela o PIX e cria o boleto com o plano e o ciclo da renovação', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'em_atraso', plano: 'completo', ciclo: 'anual', forma: 'pix', periodoFim: '2027-03-05', comCliente: true });
    const ren = await renovacaoAberta(m, T, { plano: 'completo', ciclo: 'anual', forma: 'pix', valor: 139900, vencimento: '2027-03-05', status: 'vencida' });
    // o plano e o ciclo pedidos são ignorados: valem os da renovação
    expect(await iniciarPagamento(T.ctx, pedido({ plano: 'essencial', ciclo: 'mensal', forma: 'boleto' }), deps(m))).toMatchObject({ ok: true });
    expect(m.sim.cobranca(ren.asaasId)?.deleted).toBe(true);
    const ls = await linhas(T);
    expect(ls.map((l) => l.status)).toEqual(['cancelada', 'pendente']);
    expect(ls[1]).toMatchObject({ plano: 'completo', ciclo: 'anual', forma: 'boleto', valorCentavos: 139900, vencimento: '2027-03-13' });
  });

  it('em atraso: o anual em cartão aceita as parcelas da renovação', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'em_atraso', plano: 'consultorio', ciclo: 'anual', forma: 'pix', periodoFim: '2027-03-05', comCliente: true });
    await renovacaoAberta(m, T, { plano: 'consultorio', ciclo: 'anual', forma: 'pix', valor: 89900, vencimento: '2027-03-05', status: 'vencida' });
    expect(await iniciarPagamento(T.ctx, pedido({ ciclo: 'mensal', forma: 'cartao', parcelas: 2 }), deps(m))).toMatchObject({ ok: true });
    expect((await linhas(T))[1]).toMatchObject({ ciclo: 'anual', forma: 'cartao', parcelas: 2, valorCentavos: 89900 });
  });

  it('ativa com a renovação aberta também troca, com o vencimento no fim do período', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'ativa', plano: 'consultorio', ciclo: 'mensal', forma: 'boleto', periodoFim: '2027-03-18', comCliente: true });
    const ren = await renovacaoAberta(m, T, { plano: 'consultorio', ciclo: 'mensal', forma: 'boleto', valor: 8990, vencimento: '2027-03-18', status: 'pendente' });
    expect(await iniciarPagamento(T.ctx, pedido({ plano: 'completo', forma: 'pix' }), deps(m))).toMatchObject({ ok: true });
    expect(m.sim.cobranca(ren.asaasId)?.deleted).toBe(true);
    expect((await linhas(T))[1]).toMatchObject({ plano: 'consultorio', ciclo: 'mensal', forma: 'pix', valorCentavos: 8990, vencimento: '2027-03-18', status: 'pendente' });
  });
});

describe('iniciarPagamento: cartão mensal e a assinatura do Asaas (rev. 1, 2 e 16)', () => {
  it('grava a cobrança de vencimento hoje, mesmo com o simulador devolvendo também a do mês seguinte', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao' }), deps(m))).toMatchObject({ ok: true });
    const [sub] = m.sim.assinaturas();
    expect(sub).toMatchObject({ nextDueDate: '2027-05-10', value: 89.9 });
    const daAssinatura = m.sim.cobrancas().filter((c) => c.subscription === sub.id);
    expect(daAssinatura.map((c) => c.dueDate)).toEqual(['2027-03-10', '2027-04-10']);
    const [l] = await linhas(T);
    expect(l).toMatchObject({ status: 'pendente', forma: 'cartao', vencimento: HOJE, asaasId: daAssinatura[0].id, asaasAssinaturaId: sub.id });
    expect(chamadas(m, 'POST', '/subscriptions')[0].corpo).toMatchObject({ nextDueDate: HOJE, externalReference: l.id, billingType: 'CREDIT_CARD', cycle: 'MONTHLY' });
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBe(sub.id);
  });

  it('com uma assinatura antiga gravada, apaga a antiga antes de criar a nova: uma só fica viva', async () => {
    const m = mundo();
    const T0 = await conta(m, { estado: 'teste', comCliente: true });
    const antiga = await m.asaas.criarAssinatura({ clienteId: T0.clienteId!, valorCentavos: 4990, proximoVencimento: '2027-03-01', descricao: 'antiga', referencia: randomUUID() });
    await app.db.update(tenants).set({ asaasAssinaturaId: antiga.id }).where(eq(tenants.id, T0.tenantId));
    m.sim.chamadas.length = 0;
    expect(await iniciarPagamento(T0.ctx, pedido({ forma: 'cartao' }), deps(m))).toMatchObject({ ok: true });
    expect(m.sim.assinatura(antiga.id)?.deleted).toBe(true);
    const vivas = m.sim.assinaturas().filter((a) => !a.deleted);
    expect(vivas).toHaveLength(1);
    expect((await contaNoBanco(T0)).asaasAssinaturaId).toBe(vivas[0].id);
    const ordem = m.sim.chamadas.map((c) => `${c.metodo} ${c.caminho}`);
    expect(ordem.indexOf(`DELETE /subscriptions/${antiga.id}`)).toBeLessThan(ordem.indexOf('POST /subscriptions'));
  });

  it('também com PIX: a assinatura antiga é apagada (o cartão não é cobrado junto)', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'so_exportar', comCliente: true });
    const antiga = await m.asaas.criarAssinatura({ clienteId: T.clienteId!, valorCentavos: 4990, proximoVencimento: '2027-03-01', descricao: 'antiga', referencia: randomUUID() });
    await app.db.update(tenants).set({ asaasAssinaturaId: antiga.id }).where(eq(tenants.id, T.tenantId));
    expect(await iniciarPagamento(T.ctx, pedido(), deps(m))).toMatchObject({ ok: true });
    expect(m.sim.assinatura(antiga.id)?.deleted).toBe(true);
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBeNull();
  });

  it('a assinatura antiga já apagada no Asaas (404) conta como feito', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true, assinaturaId: 'sub_que_nao_existe' });
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao' }), deps(m))).toMatchObject({ ok: true });
    expect(m.sim.assinaturas().filter((a) => !a.deleted)).toHaveLength(1);
  });

  it('com o DELETE da antiga falhando, nada é criado', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    const antiga = await m.asaas.criarAssinatura({ clienteId: T.clienteId!, valorCentavos: 4990, proximoVencimento: '2027-03-01', descricao: 'antiga', referencia: randomUUID() });
    await app.db.update(tenants).set({ asaasAssinaturaId: antiga.id }).where(eq(tenants.id, T.tenantId));
    m.sim.chamadas.length = 0;
    m.sim.falharProxima('indisponivel');
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao' }), deps(m))).toEqual({ erro: M.tenteDeNovo });
    expect(chamadas(m, 'POST', '/subscriptions')).toHaveLength(0);
    expect(chamadas(m, 'POST', '/payments')).toHaveLength(0);
    expect(await linhas(T)).toHaveLength(0);
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBe(antiga.id);
    expect(m.sim.assinatura(antiga.id)?.deleted).toBe(false);
  });
});

describe('iniciarPagamento: a cobrança aberta já paga no Asaas (revisão final)', () => {
  it('cartão mensal: a fatura da assinatura paga antes do webhook e o pedido de novo → recusa clara, nada apagado (a assinatura e a linha ficam para o webhook)', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao' }), deps(m))).toMatchObject({ ok: true });
    const sub = (await contaNoBanco(T)).asaasAssinaturaId!;
    const [l] = await linhas(T);
    m.sim.pagar(l.asaasId!, HOJE);
    m.sim.chamadas.length = 0;
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao' }), deps(m))).toEqual({ erro: M.pagamentoJaRecebido });
    expect(chamadas(m, 'DELETE', '/')).toHaveLength(0);
    expect(chamadas(m, 'POST', '/')).toHaveLength(0);
    expect(m.sim.assinatura(sub)?.deleted).toBe(false);
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBe(sub);
    expect((await linhas(T)).map((x) => [x.id, x.status])).toEqual([[l.id, 'pendente']]);
  });

  it('cartão mensal: a cobrança `agendada` da assinatura gravada já debitada no Asaas também segura o pedido novo', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'em_atraso', plano: 'consultorio', periodoFim: '2027-03-05', ciclo: 'mensal', forma: 'cartao', comCliente: true });
    const sub = await m.asaas.criarAssinatura({ clienteId: T.clienteId!, valorCentavos: 8990, proximoVencimento: '2027-03-05', descricao: 'renovação', referencia: randomUUID() });
    await app.db.update(tenants).set({ asaasAssinaturaId: sub.id }).where(eq(tenants.id, T.tenantId));
    const [marco] = (await m.asaas.cobrancasDaAssinatura(sub.id)).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) =>
        tx
          .insert(cobrancas)
          .values({ tenantId: T.tenantId, ambiente: m.ambiente, tipo: 'periodo', plano: 'consultorio', ciclo: 'mensal', forma: 'cartao', valorCentavos: 8990, vencimento: marco.vencimento, status: 'agendada', asaasId: marco.id, asaasAssinaturaId: sub.id }),
      app.db,
    );
    m.sim.pagar(marco.id, HOJE);
    m.sim.chamadas.length = 0;
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao' }), deps(m))).toEqual({ erro: M.pagamentoJaRecebido });
    expect(chamadas(m, 'DELETE', '/')).toHaveLength(0);
    expect(m.sim.assinatura(sub.id)?.deleted).toBe(false);
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBe(sub.id);
  });

  it('PIX pago antes do webhook e o pedido de boleto → a mesma recusa clara, e o PIX continua a linha aberta', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    expect(await iniciarPagamento(T.ctx, pedido(), deps(m))).toMatchObject({ ok: true });
    const [pix] = await linhas(T);
    m.sim.pagar(pix.asaasId!, HOJE);
    m.sim.chamadas.length = 0;
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'boleto' }), deps(m))).toEqual({ erro: M.pagamentoJaRecebido });
    expect(chamadas(m, 'DELETE', '/')).toHaveLength(0);
    expect((await linhas(T)).map((x) => [x.forma, x.status])).toEqual([['pix', 'pendente']]);
  });

  it('o Asaas fora do ar na releitura: "tente de novo" e nada apagado', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao' }), deps(m))).toMatchObject({ ok: true });
    const sub = (await contaNoBanco(T)).asaasAssinaturaId!;
    m.sim.chamadas.length = 0;
    m.sim.falharProxima('indisponivel');
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao' }), deps(m))).toEqual({ erro: M.tenteDeNovo });
    expect(chamadas(m, 'DELETE', '/')).toHaveLength(0);
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBe(sub);
  });
});

describe('ambiente do Asaas (Decisões 19 e 28; rev. 10 e 14)', () => {
  it('pagamentoLiberado: sem Asaas, falso; sandbox em produção, só os consultórios de teste; senão, verdadeiro', () => {
    const sandbox = { ambiente: 'sandbox' as const, apiKey: 'x', baseUrl: 'y' };
    const producao = { ambiente: 'producao' as const, apiKey: 'x', baseUrl: 'y' };
    expect(pagamentoLiberado('t1', { asaas: null, emProducao: false, consultoriosDeTeste: ['t1'] })).toBe(false);
    expect(pagamentoLiberado('t1', { asaas: sandbox, emProducao: true, consultoriosDeTeste: [] })).toBe(false);
    expect(pagamentoLiberado('t1', { asaas: sandbox, emProducao: true, consultoriosDeTeste: ['t2', 't1'] })).toBe(true);
    expect(pagamentoLiberado('t1', { asaas: sandbox, emProducao: false, consultoriosDeTeste: [] })).toBe(true);
    expect(pagamentoLiberado('t1', { asaas: producao, emProducao: true, consultoriosDeTeste: [] })).toBe(true);
  });

  it('sandbox em produção: o consultório fora da lista recebe "indisponível" e nada vai ao Asaas', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    expect(await iniciarPagamento(T.ctx, pedido(), deps(m, { emProducao: true }))).toEqual({ erro: M.indisponivel });
    expect(m.sim.chamadas).toHaveLength(0);
    expect(await iniciarPagamento(T.ctx, pedido(), { ...deps(m), asaas: null })).toEqual({ erro: M.indisponivel });
  });

  it('gravarClienteAsaas com outro ambiente zera a assinatura; com o mesmo, a mantém', async () => {
    const T = await novoTenant(app.db);
    await app.db.update(tenants).set({ asaasAmbiente: 'sandbox', asaasClienteId: `cus_${randomUUID()}`, asaasAssinaturaId: 'sub_sandbox' }).where(eq(tenants.id, T.tenantId));
    await gravarClienteAsaas(app.db, T.tenantId, 'sandbox', `cus_${randomUUID()}`);
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBe('sub_sandbox');
    await gravarClienteAsaas(app.db, T.tenantId, 'producao', `cus_${randomUUID()}`);
    expect(await contaNoBanco(T)).toMatchObject({ asaasAmbiente: 'producao', asaasAssinaturaId: null });
  });

  it('com o cliente de outro ambiente: pede o documento, cria o cliente neste e não apaga a assinatura do outro', async () => {
    const m = mundo('producao');
    const T = await conta(m, { estado: 'teste' });
    await app.db.update(tenants).set({ asaasAmbiente: 'sandbox', asaasClienteId: `cus_${randomUUID()}`, asaasAssinaturaId: 'sub_do_sandbox' }).where(eq(tenants.id, T.tenantId));
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao' }), deps(m))).toEqual({ erro: M.documentoInvalido });
    expect(await iniciarPagamento(T.ctx, pedido({ forma: 'cartao', documento: CPF }), deps(m))).toMatchObject({ ok: true });
    expect(chamadas(m, 'DELETE', '/subscriptions')).toHaveLength(0);
    const t = await contaNoBanco(T);
    expect(t).toMatchObject({ asaasAmbiente: 'producao', asaasClienteId: m.sim.clientes()[0].id });
    expect(t.asaasAssinaturaId).toBe(m.sim.assinaturas()[0].id);
  });

  it('limparAgendamento zera os três *_proximo', async () => {
    const T = await novoTenant(app.db);
    await app.db.update(tenants).set({ assinaturaPlanoProximo: 'essencial', assinaturaCicloProximo: 'anual', assinaturaFormaProxima: 'pix' }).where(eq(tenants.id, T.tenantId));
    await limparAgendamento(app.db, T.tenantId);
    expect(await contaNoBanco(T)).toMatchObject({ assinaturaPlanoProximo: null, assinaturaCicloProximo: null, assinaturaFormaProxima: null });
  });
});

describe('cobrancaAberta e pixDaCobranca', () => {
  it('a aberta do consultório no ambiente e o PIX dela; nada de outra cobrança, de outra forma ou de outro consultório', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', comCliente: true });
    const outro = await conta(m, { estado: 'teste', comCliente: true });
    const o = { db: app.db, asaas: m.asaas, ambiente: m.ambiente };
    expect(await cobrancaAberta(T.ctx, o)).toBeNull();
    await iniciarPagamento(T.ctx, pedido(), deps(m));
    const aberta = await cobrancaAberta(T.ctx, o);
    expect(aberta).toMatchObject({ tipo: 'periodo', forma: 'pix', valorCentavos: 8990, vencimento: '2027-03-13', status: 'pendente' });
    expect(aberta?.linkFatura).toMatch(/^https:/);
    expect(await cobrancaAberta(T.ctx, { ...o, ambiente: 'producao' })).toBeNull();
    const pix = await pixDaCobranca(T.ctx, aberta!.id, o);
    expect(pix?.copiaECola).toContain('SIMULADOR');
    expect(pix?.imagemBase64).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(await pixDaCobranca(outro.ctx, aberta!.id, o)).toBeNull();
    expect(await pixDaCobranca(T.ctx, randomUUID(), o)).toBeNull();
    expect(await pixDaCobranca(T.ctx, 'nao-e-uuid', o)).toBeNull();
    await iniciarPagamento(T.ctx, pedido({ forma: 'boleto' }), deps(m));
    const boleto = await cobrancaAberta(T.ctx, o);
    expect(boleto?.forma).toBe('boleto');
    expect(await pixDaCobranca(T.ctx, boleto!.id, o)).toBeNull();
    expect(await pixDaCobranca(T.ctx, aberta!.id, o)).toBeNull(); // a do PIX foi cancelada
    const ls = await withTenant(T.ctx, (tx) => tx.select({ id: cobrancas.id }).from(cobrancas).where(and(eq(cobrancas.tenantId, T.tenantId), eq(cobrancas.status, 'cancelada'))), app.db);
    expect(ls).toHaveLength(1);
  });
});
