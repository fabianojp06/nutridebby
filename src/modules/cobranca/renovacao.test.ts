import { randomUUID } from 'node:crypto';
import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { criarSimuladorAsaas, type SimuladorAsaas } from '../../../test/asaas-simulador';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Db, Tx } from '@/db/client';
import * as schema from '@/db/schema';
import { cobrancas, tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import { arquivarPaciente } from '@/modules/pacientes/lgpd';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import type { JobDaCobranca } from './aplicar';
import { criarClienteAsaas, type ClienteAsaas } from './asaas/cliente';
import { rodarRenovacoes } from './renovacao';

// Planos e Cobrança, Entrega 3 (E3-04, Task 6): a renovação 10 dias antes, contra o simulador do Asaas e com o relógio
// passado como parâmetro. A renovação varre TODAS as contas: um banco clonado só para este arquivo (test/ddl.ts).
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
// cada teste começa sem nenhuma conta elegível (as dos testes anteriores voltam a isenta, sem cliente do Asaas)
afterEach(async () => {
  await dono.execute(
    sql`update tenants set assinatura_estado = 'isenta', assinatura_ciclo = null, assinatura_forma = null, asaas_ambiente = null, asaas_cliente_id = null, asaas_assinatura_id = null`,
  );
});

const APP = 'https://app.teste.dev';
const as7 = (dia: string) => new Date(`${dia}T10:00:00Z`); // 07:00 de Brasília
const calado = { info: () => undefined, warn: () => undefined, error: () => undefined };

type Mundo = { sim: SimuladorAsaas; asaas: ClienteAsaas; enviados: EmailMessage[]; jobs: JobDaCobranca[] };
function mundo(hoje: string): Mundo {
  const sim = criarSimuladorAsaas();
  sim.avancarDia(hoje);
  return { sim, asaas: criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: calado }), enviados: [], jobs: [] };
}

type Conta = TenantDeTeste & { email: string; clienteId: string; nome: string };
async function conta(
  m: Mundo,
  c: {
    estado?: EstadoAssinatura;
    plano?: string;
    periodoFim?: string;
    ciclo?: string | null;
    forma?: string | null;
    planoProximo?: string | null;
    cicloProximo?: string | null;
    formaProxima?: string | null;
    assinaturaId?: string | null;
    canceladaEm?: Date | null;
  },
): Promise<Conta> {
  const nome = `Consultório ${randomUUID().slice(0, 6)}`;
  const T = await novoTenant(app.db, nome);
  const [u] = await app.db.select({ email: user.email }).from(user).where(eq(user.id, T.nutriId));
  const clienteId = (await m.asaas.criarCliente({ nome: 'Pagadora', cpfCnpj: '52998224725', email: 'p@nutridebby.test', referencia: T.tenantId })).id;
  await dono
    .update(tenants)
    .set({
      assinaturaEstado: c.estado ?? 'ativa',
      assinaturaEstadoEm: new Date('2027-01-01T15:00:00Z'),
      plano: c.plano ?? 'consultorio',
      assinaturaPeriodoFim: c.periodoFim ?? '2027-03-10',
      assinaturaPeriodoInicio: '2027-02-10',
      assinaturaCicloRef: '2027-01-01',
      assinaturaCiclo: c.ciclo === undefined ? 'mensal' : c.ciclo,
      assinaturaForma: c.forma === undefined ? 'pix' : c.forma,
      assinaturaPlanoProximo: c.planoProximo ?? null,
      assinaturaCicloProximo: c.cicloProximo ?? null,
      assinaturaFormaProxima: c.formaProxima ?? null,
      assinaturaRenovacaoCanceladaEm: c.canceladaEm ?? null,
      asaasAmbiente: 'sandbox',
      asaasClienteId: clienteId,
      asaasAssinaturaId: c.assinaturaId ?? null,
    })
    .where(eq(tenants.id, T.tenantId));
  m.sim.chamadas.length = 0;
  return { ...T, email: u.email, clienteId, nome };
}

const rodar = (m: Mundo, dia: string) =>
  rodarRenovacoes(app.db, as7(dia), {
    asaas: m.asaas,
    ambiente: 'sandbox',
    appUrl: APP,
    enfileirar: async (msg: EmailMessage, tx: Tx) => {
      expect(tx).toBeDefined();
      m.enviados.push(msg);
    },
    enfileirarJob: async (j: JobDaCobranca) => {
      m.jobs.push(j);
    },
  });

const linhas = (T: TenantDeTeste) =>
  withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) => tx.select().from(cobrancas).where(eq(cobrancas.tenantId, T.tenantId)).orderBy(asc(cobrancas.createdAt), asc(cobrancas.id)),
    app.db,
  );
const contaNoBanco = async (T: TenantDeTeste) => (await dono.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0];
const chamadas = (m: Mundo, metodo: string, prefixo: string) => m.sim.chamadas.filter((c) => c.metodo === metodo && c.caminho.startsWith(prefixo));
const emails = (m: Mundo, tipo: EmailMessage['tipo']) => m.enviados.filter((e) => e.tipo === tipo);
async function pacientes(T: TenantDeTeste, n: number) {
  const ps = [];
  for (let i = 0; i < n; i++) ps.push(await novoPaciente(app.db, T.ctx));
  return ps;
}

describe('rodarRenovacoes (E3-04)', () => {
  it('renovação PIX: nada em 27/02; em 28/02 uma cobrança vencendo no fim do período e um cobranca_gerada; a segunda execução do dia não cria outra', async () => {
    const m = mundo('2027-02-27');
    const T = await conta(m, { periodoFim: '2027-03-10' });

    expect(await rodar(m, '2027-02-27')).toEqual({ criadas: 0, atualizadas: 0, trocasRecusadas: 0, falhas: [] });
    expect(await linhas(T)).toEqual([]);
    expect(m.sim.chamadas).toEqual([]);

    expect(await rodar(m, '2027-02-28')).toMatchObject({ criadas: 1, falhas: [] });
    const [l] = await linhas(T);
    expect(l).toMatchObject({ tipo: 'periodo', status: 'pendente', plano: 'consultorio', ciclo: 'mensal', forma: 'pix', parcelas: 1, valorCentavos: 8990, vencimento: '2027-03-10', solicitadoPor: null });
    const [criacao] = chamadas(m, 'POST', '/payments');
    expect(criacao.corpo).toMatchObject({ customer: T.clienteId, billingType: 'PIX', value: 89.9, dueDate: '2027-03-10', externalReference: l.id });
    expect(l.asaasId).toBe(m.sim.cobrancas()[0].id);
    expect(emails(m, 'cobranca_gerada')).toEqual([
      { tipo: 'cobranca_gerada', para: T.email, consultorio: T.nome, valor: 'R$ 89,90', vencimento: '10/03/2027', forma: 'pix', link: `${APP}/conta/pagamento` },
    ]);

    expect(await rodar(m, '2027-02-28')).toMatchObject({ criadas: 0 });
    expect(await linhas(T)).toHaveLength(1);
    expect(chamadas(m, 'POST', '/payments')).toHaveLength(1);
    expect(emails(m, 'cobranca_gerada')).toHaveLength(1);
  });

  it('(integração, Decisão 11) com a diferença da subida em aberto, a renovação espera: nenhuma periodo no plano antigo; paga ou cancelada a diferença, ela sai', async () => {
    const m = mundo('2027-02-28');
    const T = await conta(m, { periodoFim: '2027-03-10' });
    const [dif] = await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) =>
        tx
          .insert(cobrancas)
          .values({ tenantId: T.tenantId, ambiente: 'sandbox', tipo: 'diferenca', plano: 'completo', ciclo: 'mensal', forma: 'pix', parcelas: 1, valorCentavos: 1000, vencimento: '2027-03-03', status: 'pendente', asaasId: `pay_dif_${randomUUID().slice(0, 8)}`, solicitadoPor: null })
          .returning({ id: cobrancas.id }),
      app.db,
    );

    expect(await rodar(m, '2027-02-28')).toMatchObject({ criadas: 0, falhas: [] });
    expect((await linhas(T)).map((l) => l.tipo)).toEqual(['diferenca']);
    expect(chamadas(m, 'POST', '/payments')).toEqual([]);
    expect(emails(m, 'cobranca_gerada')).toEqual([]);

    await withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => tx.update(cobrancas).set({ status: 'cancelada' }).where(eq(cobrancas.id, dif.id)), app.db);
    expect(await rodar(m, '2027-03-01')).toMatchObject({ criadas: 1, falhas: [] });
    expect((await linhas(T)).map((l) => [l.tipo, l.status])).toEqual([
      ['diferenca', 'cancelada'],
      ['periodo', 'pendente'],
    ]);
  });

  it('o job parado de 28/02 a 05/03: cria em 05/03 com vencimento 10/03; fim em 06/03 visto em 05/03 vence em hoje + 3', async () => {
    const m = mundo('2027-03-05');
    const A = await conta(m, { periodoFim: '2027-03-10', forma: 'boleto' });
    const B = await conta(m, { periodoFim: '2027-03-06' });
    expect(await rodar(m, '2027-03-05')).toMatchObject({ criadas: 2 });
    expect((await linhas(A))[0]).toMatchObject({ forma: 'boleto', vencimento: '2027-03-10', status: 'pendente' });
    expect((await linhas(B))[0]).toMatchObject({ forma: 'pix', vencimento: '2027-03-08', status: 'pendente' });
  });

  it('renovação cancelada, ativa sem ciclo (Decisão 21), em atraso já com a cobrança aberta e consultório suspenso: nada é criado', async () => {
    const m = mundo('2027-02-28');
    const A = await conta(m, { canceladaEm: new Date('2027-02-20T15:00:00Z') });
    const B = await conta(m, { ciclo: null, forma: null });
    const C = await conta(m, {});
    await dono.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, C.tenantId));
    expect(await rodar(m, '2027-02-28')).toEqual({ criadas: 0, atualizadas: 0, trocasRecusadas: 0, falhas: [] });
    for (const T of [A, B, C]) expect(await linhas(T)).toEqual([]);
    expect(chamadas(m, 'POST', '/payments')).toEqual([]);
    await dono.update(tenants).set({ status: 'ativa' }).where(eq(tenants.id, C.tenantId));
  });

  it('anual em cartão: as parcelas da última paga (3) vão na nova', async () => {
    const m = mundo('2027-02-28');
    const T = await conta(m, { ciclo: 'anual', forma: 'cartao' });
    await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) =>
        tx.insert(cobrancas).values({
          tenantId: T.tenantId,
          ambiente: 'sandbox',
          tipo: 'periodo',
          plano: 'consultorio',
          ciclo: 'anual',
          forma: 'cartao',
          parcelas: 3,
          valorCentavos: 89900,
          vencimento: '2026-03-13',
          status: 'paga',
          pagoEm: new Date('2026-03-10T15:00:00Z'),
          asaasId: `pay_antigo_${randomUUID().slice(0, 8)}`,
        }),
      app.db,
    );
    expect(await rodar(m, '2027-02-28')).toMatchObject({ criadas: 1 });
    const nova = (await linhas(T)).find((l) => l.status === 'pendente');
    expect(nova).toMatchObject({ ciclo: 'anual', forma: 'cartao', parcelas: 3, valorCentavos: 89900, vencimento: '2027-03-10' });
    expect(chamadas(m, 'POST', '/payments')[0].corpo).toMatchObject({ billingType: 'CREDIT_CARD', installmentCount: 3, totalValue: 899, dueDate: '2027-03-10' });
    expect(nova!.asaasParcelamentoId).toMatch(/^ins_/);
  });

  it('descer: Essencial agendado com 30 ativos sai a 4990; com 31 sai a 8990, o troca_nao_aplicada vai com o prazo e o agendamento só é limpo no vencimento', async () => {
    const m = mundo('2027-02-28');
    const A = await conta(m, { planoProximo: 'essencial' });
    const B = await conta(m, { planoProximo: 'essencial' });
    await pacientes(A, 30);
    await pacientes(B, 31);

    expect(await rodar(m, '2027-02-28')).toMatchObject({ criadas: 2, trocasRecusadas: 1 });
    expect((await linhas(A))[0]).toMatchObject({ plano: 'essencial', valorCentavos: 4990, status: 'pendente' });
    expect((await linhas(B))[0]).toMatchObject({ plano: 'consultorio', valorCentavos: 8990, status: 'pendente' });
    expect(emails(m, 'troca_nao_aplicada')).toEqual([
      { tipo: 'troca_nao_aplicada', para: B.email, consultorio: B.nome, plano: 'Essencial', motivo: 'O consultório tem 31 pacientes ativos, e o plano Essencial permite 30.', ate: '10/03/2027' },
    ]);
    expect((await contaNoBanco(B)).assinaturaPlanoProximo).toBe('essencial');

    await rodar(m, '2027-03-05');
    expect((await contaNoBanco(B)).assinaturaPlanoProximo).toBe('essencial');
    expect(emails(m, 'troca_nao_aplicada')).toHaveLength(1);
    expect(await linhas(B)).toHaveLength(1);

    await rodar(m, '2027-03-10'); // o vencimento, ainda sem caber: vale o plano atual
    expect((await contaNoBanco(B)).assinaturaPlanoProximo).toBeNull();
    expect((await linhas(B))[0]).toMatchObject({ plano: 'consultorio', valorCentavos: 8990, status: 'pendente' });
    expect(emails(m, 'troca_nao_aplicada')).toHaveLength(1);
    // a conta que coube segue com o Essencial agendado (o pagamento o aplica)
    expect((await contaNoBanco(A)).assinaturaPlanoProximo).toBe('essencial');
  });

  it('(rev. 12) descer que passa a caber: arquivado um paciente dois dias depois, a cobrança aberta é trocada por uma de 4990 e nenhum segundo aviso sai', async () => {
    const m = mundo('2027-02-28');
    const T = await conta(m, { planoProximo: 'essencial' });
    const ps = await pacientes(T, 31);
    await rodar(m, '2027-02-28');
    const [velha] = await linhas(T);
    expect(velha).toMatchObject({ plano: 'consultorio', valorCentavos: 8990 });
    expect(emails(m, 'troca_nao_aplicada')).toHaveLength(1);

    await arquivarPaciente(T.ctx, ps[0].id, app.db);
    m.sim.avancarDia('2027-03-02');
    expect(await rodar(m, '2027-03-02')).toMatchObject({ atualizadas: 1, trocasRecusadas: 0 });
    const ls = await linhas(T);
    expect(ls.find((l) => l.id === velha.id)).toMatchObject({ status: 'cancelada' });
    expect(m.sim.cobranca(velha.asaasId!)).toMatchObject({ deleted: true });
    const nova = ls.find((l) => l.id !== velha.id);
    expect(nova).toMatchObject({ plano: 'essencial', valorCentavos: 4990, status: 'pendente', vencimento: '2027-03-10' });
    expect(emails(m, 'troca_nao_aplicada')).toHaveLength(1);
    // a nova cobrança vai à nutricionista (a antiga deixou de valer)
    expect(emails(m, 'cobranca_gerada').map((e) => (e as { valor: string }).valor)).toEqual(['R$ 89,90', 'R$ 49,90']);

    // no dia seguinte, nada muda
    await rodar(m, '2027-03-03');
    expect(await linhas(T)).toHaveLength(2);
  });

  it('mensal em cartão com troca: um PUT com o valor novo e nenhuma cobrança criada pelo sistema', async () => {
    const m = mundo('2027-02-01');
    const T0 = await conta(m, { forma: 'cartao', planoProximo: 'essencial' });
    const sub = await m.asaas.criarAssinatura({ clienteId: T0.clienteId, valorCentavos: 8990, proximoVencimento: '2027-03-10', descricao: 'NutriDeby', referencia: randomUUID() });
    await dono.update(tenants).set({ asaasAssinaturaId: sub.id }).where(eq(tenants.id, T0.tenantId));
    m.sim.avancarDia('2027-02-28');
    m.sim.chamadas.length = 0;

    expect(await rodar(m, '2027-02-28')).toMatchObject({ criadas: 0, atualizadas: 1 });
    const puts = chamadas(m, 'PUT', `/subscriptions/${sub.id}`);
    expect(puts).toHaveLength(1);
    expect(puts[0].corpo).toMatchObject({ value: 49.9, updatePendingPayments: true });
    expect(chamadas(m, 'POST', '/payments')).toEqual([]);
    expect(chamadas(m, 'POST', '/subscriptions')).toEqual([]);
    // a cobrança da assinatura que vence no fim do período já sai pelo valor novo
    expect(m.sim.cobrancas().find((c) => c.dueDate === '2027-03-10')).toMatchObject({ value: 49.9 });

    // a segunda execução não repete o PUT
    await rodar(m, '2027-02-28');
    expect(chamadas(m, 'PUT', `/subscriptions/${sub.id}`)).toHaveLength(1);
  });

  it('mensal em cartão com o Essencial que não cabe: um troca_nao_aplicada só, sem PUT; no vencimento o agendamento é limpo', async () => {
    const m = mundo('2027-02-01');
    const T = await conta(m, { forma: 'cartao', planoProximo: 'essencial' });
    await pacientes(T, 31);
    const sub = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 8990, proximoVencimento: '2027-03-10', descricao: 'NutriDeby', referencia: randomUUID() });
    await dono.update(tenants).set({ asaasAssinaturaId: sub.id }).where(eq(tenants.id, T.tenantId));
    m.sim.avancarDia('2027-02-28');
    m.sim.chamadas.length = 0;

    expect(await rodar(m, '2027-02-28')).toMatchObject({ trocasRecusadas: 1, atualizadas: 0 });
    await rodar(m, '2027-03-01');
    expect(emails(m, 'troca_nao_aplicada')).toHaveLength(1);
    expect(chamadas(m, 'PUT', '/subscriptions')).toEqual([]);
    // a cobrança da assinatura do período ganhou a linha, com o plano atual
    const doPeriodo = (await linhas(T)).find((l) => l.vencimento === '2027-03-10');
    expect(doPeriodo).toMatchObject({ plano: 'consultorio', valorCentavos: 8990, asaasAssinaturaId: sub.id });
    await rodar(m, '2027-03-10');
    expect((await contaNoBanco(T)).assinaturaPlanoProximo).toBeNull();
  });

  it('(rev. 2) retomada da pausa no cartão: mensal em cartão sem assinatura, 10 dias antes do fim → criarAssinatura com proximoVencimento = fim, uma vez', async () => {
    const m = mundo('2027-02-28');
    const T = await conta(m, { forma: 'cartao' });
    expect(await rodar(m, '2027-02-28')).toMatchObject({ criadas: 1 });
    const criacoes = chamadas(m, 'POST', '/subscriptions');
    expect(criacoes).toHaveLength(1);
    expect(criacoes[0].corpo).toMatchObject({ customer: T.clienteId, billingType: 'CREDIT_CARD', cycle: 'MONTHLY', value: 89.9, nextDueDate: '2027-03-10' });
    const sub = m.sim.assinaturas()[0];
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBe(sub.id);
    const [l] = await linhas(T);
    expect(l).toMatchObject({ status: 'pendente', forma: 'cartao', ciclo: 'mensal', vencimento: '2027-03-10', asaasAssinaturaId: sub.id });
    expect(criacoes[0].corpo).toMatchObject({ externalReference: l.id });
    expect(emails(m, 'cobranca_gerada')).toHaveLength(1);

    await rodar(m, '2027-02-28');
    await rodar(m, '2027-03-01');
    expect(chamadas(m, 'POST', '/subscriptions')).toHaveLength(1);
    expect(m.sim.assinaturas().filter((a) => !a.deleted)).toHaveLength(1);
  });

  it('mensal em cartão que passa ao PIX na renovação: a assinatura é apagada antes, e a cobrança sai no PIX', async () => {
    const m = mundo('2027-02-01');
    const T = await conta(m, { forma: 'cartao', formaProxima: 'pix' });
    const sub = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 8990, proximoVencimento: '2027-03-10', descricao: 'NutriDeby', referencia: randomUUID() });
    await dono.update(tenants).set({ asaasAssinaturaId: sub.id }).where(eq(tenants.id, T.tenantId));
    m.sim.avancarDia('2027-02-28');
    m.sim.chamadas.length = 0;
    expect(await rodar(m, '2027-02-28')).toMatchObject({ criadas: 1, falhas: [] });
    expect(chamadas(m, 'DELETE', `/subscriptions/${sub.id}`)).toHaveLength(1);
    expect((await contaNoBanco(T)).asaasAssinaturaId).toBeNull();
    const pix = (await linhas(T)).find((l) => l.forma === 'pix');
    expect(pix).toMatchObject({ status: 'pendente', vencimento: '2027-03-10', valorCentavos: 8990 });
    const ordem = m.sim.chamadas.map((c) => `${c.metodo} ${c.caminho.split('/')[1]}`);
    expect(ordem.indexOf('DELETE subscriptions')).toBeLessThan(ordem.indexOf('POST payments'));
  });

  it('erro numa conta: a conta vai a `falhas` e o laço segue', async () => {
    const m = mundo('2027-02-28');
    const A = await conta(m, {});
    const B = await conta(m, {});
    m.sim.falharProxima('indisponivel');
    const r = await rodar(m, '2027-02-28');
    const [primeira, segunda] = [A, B].sort((x, y) => x.tenantId.localeCompare(y.tenantId));
    expect(r.falhas).toEqual([{ tenantId: primeira.tenantId, nome: primeira.nome }]);
    expect(r.criadas).toBe(1);
    expect((await linhas(primeira))[0]).toMatchObject({ status: 'falhou' });
    expect((await linhas(segunda))[0]).toMatchObject({ status: 'pendente' });
    // no dia seguinte, a que falhou é criada
    await rodar(m, '2027-03-01');
    expect((await linhas(primeira)).map((l) => l.status).sort()).toEqual(['falhou', 'pendente']);
  });
});
