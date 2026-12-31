import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { criarSimuladorAsaas, type SimuladorAsaas } from '../../../test/asaas-simulador';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Tx } from '@/db/client';
import { cobrancas, equipeMembros, tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import { aplicarSituacaoDaCobranca, type JobDaCobranca } from './aplicar';
import { criarClienteAsaas, type ClienteAsaas } from './asaas/cliente';
import { MSG_COBRANCA as M } from './textos';
import { previaDaTroca, subirDePlano } from './troca';

// Planos e Cobrança, Entrega 3 (E3-05, Task 7): a troca de plano com o proporcional (Decisões 11, 12 e 26; rev. 1, 5 e 8),
// contra o simulador do Asaas e o banco de verdade.
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

const calado = { info: () => undefined, warn: () => undefined, error: () => undefined };
const em = (dia: string) => new Date(`${dia}T15:00:00Z`); // 12:00 em Brasília

type Mundo = { sim: SimuladorAsaas; asaas: ClienteAsaas };
function mundo(hoje: string): Mundo {
  const sim = criarSimuladorAsaas();
  sim.avancarDia(hoje);
  return { sim, asaas: criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: calado }) };
}

type Conta = TenantDeTeste & { clienteId: string };
/** Consultório `ativa` com o período pago, o ciclo, a forma e o cliente do Asaas (sandbox), gravado no contexto vazio. */
async function contaAtiva(
  m: Mundo,
  c: { plano: string; ciclo: 'mensal' | 'anual'; forma: 'cartao' | 'pix' | 'boleto'; inicio: string; fim: string; assinaturaId?: string; ativos?: number },
): Promise<Conta> {
  const T = await novoTenant(app.db, `Consultório ${randomUUID().slice(0, 6)}`);
  const clienteId = (await m.asaas.criarCliente({ nome: 'Pagadora', cpfCnpj: '52998224725', email: 'p@nutridebby.test', referencia: T.tenantId })).id;
  await app.db
    .update(tenants)
    .set({
      assinaturaEstado: 'ativa',
      assinaturaEstadoEm: em(c.inicio),
      assinaturaCicloRef: c.inicio,
      plano: c.plano,
      assinaturaPeriodoInicio: c.inicio,
      assinaturaPeriodoFim: c.fim,
      assinaturaCiclo: c.ciclo,
      assinaturaForma: c.forma,
      asaasAmbiente: 'sandbox',
      asaasClienteId: clienteId,
      asaasAssinaturaId: c.assinaturaId ?? null,
    })
    .where(eq(tenants.id, T.tenantId));
  for (let i = 0; i < (c.ativos ?? 0); i++) await novoPaciente(app.db, T.ctx);
  m.sim.chamadas.length = 0;
  return { ...T, clienteId };
}

const deps = (m: Mundo, hoje: string, extra: { enfileirarJob?: (j: JobDaCobranca, tx: Tx) => Promise<unknown> } = {}) => ({
  db: app.db,
  asaas: m.asaas,
  ambiente: 'sandbox' as const,
  agora: em(hoje),
  emProducao: false,
  ...extra,
});
const linhas = (T: TenantDeTeste) =>
  withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => tx.select().from(cobrancas).where(eq(cobrancas.tenantId, T.tenantId)).orderBy(asc(cobrancas.createdAt)), app.db);
const contaNoBanco = async (T: TenantDeTeste) => (await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0];
const postsDeCobranca = (m: Mundo) => m.sim.chamadas.filter((c) => c.metodo === 'POST' && c.caminho.startsWith('/payments'));

/** Uma cobrança gravada pelo worker (a renovação da Task 6, a assinatura do cartão), já ligada ao simulador quando aberta. */
async function cobrancaDoWorker(m: Mundo, T: Conta, r: { tipo: 'periodo' | 'diferenca'; plano: string; valor: number; vencimento: string; status: 'pendente' | 'agendada'; forma?: 'pix' | 'cartao'; assinaturaId?: string }) {
  const asaasId = r.status === 'agendada' ? `pay_agendada_${randomUUID().slice(0, 8)}` : (await m.asaas.criarCobranca({ clienteId: T.clienteId, forma: 'PIX', valorCentavos: r.valor, vencimento: r.vencimento, descricao: 'NutriDeby', referencia: randomUUID(), parcelas: 1 })).id;
  await withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) =>
      tx.insert(cobrancas).values({
        tenantId: T.tenantId,
        ambiente: 'sandbox',
        tipo: r.tipo,
        plano: r.plano,
        ciclo: 'mensal',
        forma: r.forma ?? 'pix',
        valorCentavos: r.valor,
        vencimento: r.vencimento,
        status: r.status,
        asaasId,
        asaasAssinaturaId: r.assinaturaId ?? null,
      }),
    app.db,
  );
  m.sim.chamadas.length = 0;
}

describe('previaDaTroca e subirDePlano: subir com o proporcional (Decisão 12, rev. 5)', () => {
  it('Essencial → Consultório no dia 14 de um período de 28 dias (31/01 a 28/02) cria uma diferença de 2000; o pagamento troca o plano sem mudar o fim', async () => {
    const HOJE = '2027-02-14';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'essencial', ciclo: 'mensal', forma: 'pix', inicio: '2027-01-31', fim: '2027-02-28' });

    expect(await previaDaTroca(T.ctx, 'consultorio', HOJE, { db: app.db, ambiente: 'sandbox' })).toEqual({ tipo: 'subir', diferencaCentavos: 2000, semCobranca: false, diasRestantes: 14 });

    const r = await subirDePlano(T.ctx, { plano: 'consultorio', forma: 'pix', parcelas: 1 }, deps(m, HOJE));
    expect(r).toMatchObject({ ok: true });
    const [l] = await linhas(T);
    expect(l).toMatchObject({ tipo: 'diferenca', plano: 'consultorio', ciclo: 'mensal', forma: 'pix', parcelas: 1, valorCentavos: 2000, vencimento: '2027-02-17', status: 'pendente', solicitadoPor: T.nutriId });
    expect('ok' in r && r.cobrancaId).toBe(l.id);
    const [post] = postsDeCobranca(m);
    expect(post.corpo).toMatchObject({ billingType: 'PIX', value: 20, dueDate: '2027-02-17', externalReference: l.id, customer: T.clienteId });
    // nada muda antes do pagamento
    expect(await contaNoBanco(T)).toMatchObject({ plano: 'essencial', assinaturaPeriodoFim: '2027-02-28' });

    // o webhook pago (Task 4): o plano sobe e o período fica como estava
    m.sim.pagar(l.asaasId!, HOJE);
    const c = await m.asaas.lerCobranca(l.asaasId!);
    const jobs: JobDaCobranca[] = [];
    const emails: EmailMessage[] = [];
    const res = await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) =>
        aplicarSituacaoDaCobranca(tx, T.tenantId, c, em(HOJE), {
          ambiente: 'sandbox',
          enfileirar: async (e) => void emails.push(e),
          enfileirarJob: async (j) => void jobs.push(j),
          appUrl: 'https://app.teste.dev',
        }),
      app.db,
    );
    expect(res).toBe('pago');
    expect(await contaNoBanco(T)).toMatchObject({ plano: 'consultorio', assinaturaPeriodoInicio: '2027-01-31', assinaturaPeriodoFim: '2027-02-28', assinaturaEstado: 'ativa' });
    // depois de paga, a troca seguinte volta a valer (sem cobrança aberta)
    expect(await previaDaTroca(T.ctx, 'completo', HOJE, { db: app.db, ambiente: 'sandbox' })).toMatchObject({ tipo: 'subir' });
  });

  it('anual: subir com 182 de 366 dias (período com 29/02/2028) cobra 19890', async () => {
    const HOJE = '2027-12-02';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'essencial', ciclo: 'anual', forma: 'boleto', inicio: '2027-06-01', fim: '2028-06-01' });
    expect(await previaDaTroca(T.ctx, 'consultorio', HOJE, { db: app.db, ambiente: 'sandbox' })).toEqual({ tipo: 'subir', diferencaCentavos: 19890, semCobranca: false, diasRestantes: 182 });
    expect(await subirDePlano(T.ctx, { plano: 'consultorio', forma: 'boleto', parcelas: 1 }, deps(m, HOJE))).toMatchObject({ ok: true });
    const [l] = await linhas(T);
    expect(l).toMatchObject({ tipo: 'diferenca', ciclo: 'anual', forma: 'boleto', valorCentavos: 19890, status: 'pendente' });
  });

  it('no cartão, a diferença sai em até 3x; parcelas fora do cartão, ou abaixo do mínimo por parcela, são recusadas', async () => {
    const HOJE = '2027-12-02';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'essencial', ciclo: 'anual', forma: 'pix', inicio: '2027-06-01', fim: '2028-06-01' });
    expect(await subirDePlano(T.ctx, { plano: 'consultorio', forma: 'pix', parcelas: 2 }, deps(m, HOJE))).toEqual({ erro: M.parcelasInvalidas });
    expect(await subirDePlano(T.ctx, { plano: 'consultorio', forma: 'cartao', parcelas: 4 }, deps(m, HOJE))).toEqual({ erro: M.parcelasInvalidas });
    expect(postsDeCobranca(m)).toHaveLength(0);
    expect(await subirDePlano(T.ctx, { plano: 'consultorio', forma: 'cartao', parcelas: 3 }, deps(m, HOJE))).toMatchObject({ ok: true });
    const [l] = await linhas(T);
    expect(l).toMatchObject({ forma: 'cartao', parcelas: 3, valorCentavos: 19890 });
    expect(postsDeCobranca(m)[0].corpo).toMatchObject({ billingType: 'CREDIT_CARD', installmentCount: 3, totalValue: 198.9 });

    // 3x de uma diferença de 900 dariam parcelas de 300, abaixo do mínimo do Asaas
    const H2 = '2027-03-21';
    const m2 = mundo(H2);
    const U = await contaAtiva(m2, { plano: 'essencial', ciclo: 'mensal', forma: 'cartao', inicio: '2027-03-01', fim: '2027-04-01' });
    const p = await previaDaTroca(U.ctx, 'consultorio', H2, { db: app.db, ambiente: 'sandbox' });
    expect(p).toMatchObject({ tipo: 'subir', diferencaCentavos: 1419 });
    expect(await subirDePlano(U.ctx, { plano: 'consultorio', forma: 'cartao', parcelas: 3 }, deps(m2, H2))).toEqual({ erro: M.parcelasInvalidas });
    expect(postsDeCobranca(m2)).toHaveLength(0);
  });

  it('diferença de 300 (abaixo do mínimo): sobe na hora, sem cobrança nem chamada ao Asaas', async () => {
    const HOJE = '2027-05-09';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'essencial', ciclo: 'mensal', forma: 'pix', inicio: '2027-04-10', fim: '2027-05-10' });
    expect(await previaDaTroca(T.ctx, 'completo', HOJE, { db: app.db, ambiente: 'sandbox' })).toEqual({ tipo: 'subir', diferencaCentavos: 300, semCobranca: true, diasRestantes: 1 });
    expect(await subirDePlano(T.ctx, { plano: 'completo', forma: 'pix', parcelas: 1 }, deps(m, HOJE))).toEqual({ ok: true, cobrancaId: null });
    expect(await linhas(T)).toHaveLength(0);
    expect(m.sim.chamadas).toHaveLength(0);
    expect(await contaNoBanco(T)).toMatchObject({ plano: 'completo', assinaturaPeriodoFim: '2027-05-10', assinaturaPeriodoInicio: '2027-04-10' });
  });

  it('sem cobrança no mensal do cartão: o valor da assinatura do Asaas é atualizado pelo job, na mesma transação', async () => {
    const HOJE = '2027-05-09';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'essencial', ciclo: 'mensal', forma: 'cartao', inicio: '2027-04-10', fim: '2027-05-10', assinaturaId: 'sub_sim_troca' });
    const jobs: JobDaCobranca[] = [];
    const r = await subirDePlano(T.ctx, { plano: 'completo', forma: 'cartao', parcelas: 1 }, deps(m, HOJE, { enfileirarJob: async (j, tx) => { expect(tx).toBeDefined(); jobs.push(j); } }));
    expect(r).toEqual({ ok: true, cobrancaId: null });
    expect(jobs).toEqual([{ fila: 'asaas-assinatura-valor', dados: { tenantId: T.tenantId } }]);
    expect((await contaNoBanco(T)).plano).toBe('completo');
  });

  it('(rev. 1) mensal em cartão com a próxima da assinatura `agendada` (fora dos 10 dias): sobe normalmente', async () => {
    const HOJE = '2027-03-10';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'consultorio', ciclo: 'mensal', forma: 'cartao', inicio: '2027-03-01', fim: '2027-04-01', assinaturaId: 'sub_sim_agendada' });
    await cobrancaDoWorker(m, T, { tipo: 'periodo', plano: 'consultorio', valor: 8990, vencimento: '2027-04-01', status: 'agendada', forma: 'cartao', assinaturaId: 'sub_sim_agendada' });
    const p = await previaDaTroca(T.ctx, 'completo', HOJE, { db: app.db, ambiente: 'sandbox' });
    expect(p).toEqual({ tipo: 'subir', diferencaCentavos: 3548, semCobranca: false, diasRestantes: 22 });
    expect(await subirDePlano(T.ctx, { plano: 'completo', forma: 'cartao', parcelas: 1 }, deps(m, HOJE))).toMatchObject({ ok: true });
    const ls = await linhas(T);
    expect(ls.map((l) => [l.tipo, l.status])).toEqual([
      ['periodo', 'agendada'],
      ['diferenca', 'pendente'],
    ]);
  });
});

describe('Decisão 11: nenhuma troca com cobrança aberta', () => {
  it('com uma `periodo` aberta: erro com o valor e o vencimento, e nada é criado', async () => {
    const HOJE = '2027-02-20';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'essencial', ciclo: 'mensal', forma: 'pix', inicio: '2027-01-31', fim: '2027-02-28' });
    await cobrancaDoWorker(m, T, { tipo: 'periodo', plano: 'essencial', valor: 4990, vencimento: '2027-02-28', status: 'pendente' });
    const erro = 'Há uma cobrança em aberto de R$ 49,90, com vencimento em 28/02/2027. A troca de plano fica disponível depois que ela for paga.';
    expect(await previaDaTroca(T.ctx, 'consultorio', HOJE, { db: app.db, ambiente: 'sandbox' })).toEqual({ erro });
    expect(await previaDaTroca(T.ctx, 'essencial', HOJE, { db: app.db, ambiente: 'sandbox' })).toEqual({ erro: M.trocaMesmoPlano });
    expect(await subirDePlano(T.ctx, { plano: 'consultorio', forma: 'pix', parcelas: 1 }, deps(m, HOJE))).toEqual({ erro });
    expect(await linhas(T)).toHaveLength(1);
    expect(postsDeCobranca(m)).toHaveLength(0);
    expect((await contaNoBanco(T)).plano).toBe('essencial');
  });

  it('com uma `diferenca` aberta: erro; dois pedidos ao mesmo tempo criam uma só (índice `cobrancas_uma_aberta`)', async () => {
    const HOJE = '2027-02-14';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'essencial', ciclo: 'mensal', forma: 'pix', inicio: '2027-01-31', fim: '2027-02-28' });
    const rs = await Promise.all([
      subirDePlano(T.ctx, { plano: 'consultorio', forma: 'pix', parcelas: 1 }, deps(m, HOJE)),
      subirDePlano(T.ctx, { plano: 'completo', forma: 'boleto', parcelas: 1 }, deps(m, HOJE)),
    ]);
    expect(rs.filter((r) => 'ok' in r)).toHaveLength(1);
    expect(rs.filter((r) => 'erro' in r)).toHaveLength(1);
    const ls = await linhas(T);
    expect(ls.filter((l) => l.tipo === 'diferenca' && l.status !== 'falhou')).toHaveLength(1);
    expect(postsDeCobranca(m)).toHaveLength(1);
    // e a seguinte, com a diferença aberta, é recusada antes do Asaas
    const r3 = await subirDePlano(T.ctx, { plano: 'completo', forma: 'pix', parcelas: 1 }, deps(m, HOJE));
    expect('erro' in r3 && r3.erro).toMatch(/^Há uma cobrança em aberto de R\$ /);
    expect(postsDeCobranca(m)).toHaveLength(1);
  });
});

describe('a troca só vale para a nutricionista, em ativa com período', () => {
  it('a recepção não troca; teste, em atraso e ativa sem período, também não', async () => {
    const HOJE = '2027-02-14';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'essencial', ciclo: 'mensal', forma: 'pix', inicio: '2027-01-31', fim: '2027-02-28' });
    const recepcao = { tenantId: T.tenantId, role: 'recepcao' as const, actorUserId: randomUUID() };
    expect(await previaDaTroca(recepcao, 'consultorio', HOJE, { db: app.db, ambiente: 'sandbox' })).toEqual({ erro: M.soANutricionista });
    expect(await subirDePlano(recepcao, { plano: 'consultorio', forma: 'pix', parcelas: 1 }, deps(m, HOJE))).toEqual({ erro: M.soANutricionista });

    for (const set of [{ assinaturaEstado: 'teste' }, { assinaturaEstado: 'em_atraso' }, { assinaturaEstado: 'ativa', assinaturaPeriodoFim: null, assinaturaCiclo: null }] as const) {
      await app.db.update(tenants).set(set).where(eq(tenants.id, T.tenantId));
      expect(await previaDaTroca(T.ctx, 'consultorio', HOJE, { db: app.db, ambiente: 'sandbox' })).toEqual({ erro: M.trocaSoNaAtiva });
      expect(await subirDePlano(T.ctx, { plano: 'consultorio', forma: 'pix', parcelas: 1 }, deps(m, HOJE))).toEqual({ erro: M.trocaSoNaAtiva });
    }
    expect(await linhas(T)).toHaveLength(0);
    expect(m.sim.chamadas).toHaveLength(0);
  });

  it('descer pela prévia: na renovação, com o que ajustar contado na sessão `nutri`; subirDePlano recusa a descida', async () => {
    const HOJE = '2027-02-14';
    const m = mundo(HOJE);
    const T = await contaAtiva(m, { plano: 'completo', ciclo: 'mensal', forma: 'pix', inicio: '2027-01-31', fim: '2027-02-28', ativos: 31 });
    const rid = randomUUID();
    await app.db.insert(user).values({ id: rid, name: 'Recepção', email: `rec-${rid.slice(0, 8)}@teste.dev`, appRole: 'recepcao', tenantId: T.tenantId });
    await withTenant(T.ctx, (tx) => tx.insert(equipeMembros).values({ tenantId: T.tenantId, userId: rid, papel: 'recepcao', convidadaPor: T.nutriId }), app.db);
    expect(await previaDaTroca(T.ctx, 'essencial', HOJE, { db: app.db, ambiente: 'sandbox' })).toEqual({ tipo: 'descer', ajustes: { pacientesAMais: 1, recepcaoAtiva: 1 }, naRenovacaoEm: '2027-02-28' });
    expect(await previaDaTroca(T.ctx, 'consultorio', HOJE, { db: app.db, ambiente: 'sandbox' })).toEqual({ tipo: 'descer', ajustes: { pacientesAMais: 0, recepcaoAtiva: 1 }, naRenovacaoEm: '2027-02-28' });
    const r = await subirDePlano(T.ctx, { plano: 'consultorio', forma: 'pix', parcelas: 1 }, deps(m, HOJE));
    expect('erro' in r).toBe(true);
    expect(m.sim.chamadas).toHaveLength(0);
  });
});
