import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { criarSimuladorAsaas, type SimuladorAsaas } from '../../../test/asaas-simulador';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Db, Tx } from '@/db/client';
import * as schema from '@/db/schema';
import { cobrancas, tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import { rodarMotor } from '@/modules/assinatura/motor';
import { criarClienteAsaas, type ClienteAsaas } from '@/modules/cobranca/asaas/cliente';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { cancelarRenovacao, desfazerCancelamento } from './cancelamento';

// Planos e Cobrança, Entrega 3 (E3-06, Task 8): cancelar a renovação em dois passos (rev. 8), desfazer, contra o simulador do
// Asaas. O motor varre todas as contas e lê a chave global da cobrança: banco clonado só para este arquivo (test/ddl.ts).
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
  await dono.execute(sql`update cobranca_config set ligada_em = null, bloqueio_ligado = false`);
  await dono.execute(sql`update tenants set assinatura_estado = 'isenta', assinatura_pausa_de = null, assinatura_pausa_dias = null, status = 'ativa'`);
});

const APP = 'https://app.teste.dev';
const em = (dia: string) => new Date(`${dia}T15:00:00Z`);
const calado = { info: () => undefined, warn: () => undefined, error: () => undefined };

type Mundo = { sim: SimuladorAsaas; asaas: ClienteAsaas };
const mundo = (): Mundo => {
  const sim = criarSimuladorAsaas();
  sim.avancarDia('2027-02-20');
  return { sim, asaas: criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: calado }) };
};

type Conta = TenantDeTeste & { nome: string; email: string; clienteId: string };
async function conta(m: Mundo, c: { estado?: 'ativa' | 'teste'; periodoFim?: string | null; ciclo?: string | null; forma?: string; assinatura?: boolean } = {}): Promise<Conta> {
  const nome = `Consultório ${randomUUID().slice(0, 6)}`;
  const T = await novoTenant(app.db, nome);
  const [u] = await app.db.select({ email: user.email }).from(user).where(eq(user.tenantId, T.tenantId));
  const cliente = await m.asaas.criarCliente({ nome: 'Pagadora de Teste', cpfCnpj: '52998224725', email: 'pagadora@nutridebby.test', referencia: T.tenantId });
  const sub = c.assinatura ? await m.asaas.criarAssinatura({ clienteId: cliente.id, valorCentavos: 8990, proximoVencimento: '2027-03-10', descricao: 'NutriDeby', referencia: T.tenantId }) : null;
  await dono
    .update(tenants)
    .set({
      assinaturaEstado: c.estado ?? 'ativa',
      assinaturaEstadoEm: em('2027-02-10'),
      plano: 'consultorio',
      assinaturaPeriodoInicio: '2027-02-10',
      assinaturaPeriodoFim: c.periodoFim === undefined ? '2027-03-10' : c.periodoFim,
      assinaturaCiclo: c.ciclo === undefined ? 'mensal' : c.ciclo,
      assinaturaForma: c.forma ?? 'cartao',
      assinaturaCicloRef: '2027-02-10',
      asaasAmbiente: 'sandbox',
      asaasClienteId: cliente.id,
      asaasAssinaturaId: sub?.id ?? null,
    })
    .where(eq(tenants.id, T.tenantId));
  return { ...T, nome, email: u.email, clienteId: cliente.id };
}

const i = (T: Conta, dia = '2027-02-20') => ({ tenantId: T.tenantId, userId: T.nutriId, agora: em(dia) });
const vivas = (m: Mundo) => m.sim.assinaturas().filter((a) => a.deleted !== true);
const tenant = async (T: Conta) => (await dono.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0];
const linhasDe = async (T: Conta) => dono.select().from(cobrancas).where(eq(cobrancas.tenantId, T.tenantId));

async function aberta(T: Conta, m: Mundo, c: { forma?: 'pix' | 'boleto' } = {}): Promise<{ id: string; asaasId: string }> {
  const a = await m.asaas.criarCobranca({ clienteId: T.clienteId, forma: c.forma === 'boleto' ? 'BOLETO' : 'PIX', valorCentavos: 8990, vencimento: '2027-03-10', descricao: 'NutriDeby', referencia: randomUUID(), parcelas: 1 });
  const [l] = await withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) => tx.insert(cobrancas).values({ tenantId: T.tenantId, ambiente: 'sandbox', tipo: 'periodo', plano: 'consultorio', ciclo: 'mensal', forma: c.forma ?? 'pix', valorCentavos: 8990, vencimento: '2027-03-10', status: 'pendente', asaasId: a.id }).returning({ id: cobrancas.id }),
    app.db,
  );
  return { id: l.id, asaasId: a.id };
}

function caixa(falhar = false) {
  const emails: EmailMessage[] = [];
  return {
    emails,
    enfileirar: async (msg: EmailMessage, tx: Tx) => {
      expect(tx).toBeDefined();
      if (falhar) throw new Error('fila fora');
      emails.push(msg);
    },
  };
}

describe('cancelarRenovacao (E3-06)', () => {
  it('grava a marca, apaga a assinatura no simulador, cancela a cobrança aberta e avisa com o fim do período', async () => {
    const m = mundo();
    const T = await conta(m, { assinatura: true });
    const a = await aberta(T, m);
    const cx = caixa();
    expect(await cancelarRenovacao(app.db, i(T), { asaas: m.asaas, enfileirar: cx.enfileirar })).toEqual({ ok: true, ate: '2027-03-10' });
    const t = await tenant(T);
    expect(t.assinaturaRenovacaoCanceladaEm?.getTime()).toBe(em('2027-02-20').getTime());
    expect(t.asaasAssinaturaId).toBeNull();
    expect(vivas(m)).toHaveLength(0);
    expect((await linhasDe(T)).map((l) => l.status)).toEqual(['cancelada']);
    expect(m.sim.cobranca(a.asaasId)?.deleted).toBe(true);
    expect(cx.emails).toEqual([{ tipo: 'renovacao_cancelada', para: T.email, consultorio: T.nome, ate: '10/03/2027' }]);
  });

  it('(rev. 8) com o passo 2 falhando a marca fica e a linha continua aberta; a 2ª chamada completa; repetir de novo não refaz nem avisa', async () => {
    const m = mundo();
    const T = await conta(m, { assinatura: true });
    await aberta(T, m);
    await expect(cancelarRenovacao(app.db, i(T), { asaas: m.asaas, enfileirar: caixa(true).enfileirar })).rejects.toThrow('fila fora');
    expect((await tenant(T)).assinaturaRenovacaoCanceladaEm).not.toBeNull();
    expect((await linhasDe(T)).map((l) => l.status)).toEqual(['pendente']);
    expect(vivas(m)).toHaveLength(1);
    const cx = caixa();
    expect(await cancelarRenovacao(app.db, i(T, '2027-02-21'), { asaas: m.asaas, enfileirar: cx.enfileirar })).toEqual({ ok: true, ate: '2027-03-10' });
    expect((await linhasDe(T)).map((l) => l.status)).toEqual(['cancelada']);
    expect(vivas(m)).toHaveLength(0);
    // a marca é a da 1ª chamada
    expect((await tenant(T)).assinaturaRenovacaoCanceladaEm?.getTime()).toBe(em('2027-02-20').getTime());
    expect(cx.emails).toHaveLength(1);
    const cx3 = caixa();
    expect(await cancelarRenovacao(app.db, i(T, '2027-02-22'), { asaas: m.asaas, enfileirar: cx3.enfileirar })).toEqual({ ok: true, ate: '2027-03-10' });
    expect(cx3.emails).toEqual([]);
  });

  it('a `periodo` aberta de outro consultório não é tocada', async () => {
    const m = mundo();
    const T = await conta(m);
    const O = await conta(m);
    await aberta(T, m);
    await aberta(O, m);
    await cancelarRenovacao(app.db, i(T), { asaas: m.asaas, enfileirar: caixa().enfileirar });
    expect((await linhasDe(O)).map((l) => l.status)).toEqual(['pendente']);
    expect((await tenant(O)).assinaturaRenovacaoCanceladaEm).toBeNull();
  });

  it('com o Asaas fora do ar a marca e a linha ficam feitas, a assinatura fica gravada (a conciliação a apaga depois)', async () => {
    const m = mundo();
    const T = await conta(m, { assinatura: true });
    await aberta(T, m);
    m.sim.falharProxima('indisponivel'); // a cobrança aberta
    m.sim.falharProxima('indisponivel'); // a assinatura
    const r = await cancelarRenovacao(app.db, i(T), { asaas: m.asaas, enfileirar: caixa().enfileirar });
    expect(r).toEqual({ ok: true, ate: '2027-03-10' });
    const t = await tenant(T);
    expect(t.assinaturaRenovacaoCanceladaEm).not.toBeNull();
    expect(t.asaasAssinaturaId).not.toBeNull();
    expect((await linhasDe(T)).map((l) => l.status)).toEqual(['cancelada']);
  });

  it('sem cliente do Asaas (asaas nulo) só marca e cancela a linha', async () => {
    const m = mundo();
    const T = await conta(m);
    await aberta(T, m);
    expect(await cancelarRenovacao(app.db, i(T), { asaas: null, enfileirar: caixa().enfileirar })).toEqual({ ok: true, ate: '2027-03-10' });
    expect((await linhasDe(T)).map((l) => l.status)).toEqual(['cancelada']);
  });

  it('o motor no dia seguinte ao fim do período leva a so_exportar, e o Asaas não recebe cobrança nova', async () => {
    const m = mundo();
    const T = await conta(m, { assinatura: true });
    await cancelarRenovacao(app.db, i(T), { asaas: m.asaas, enfileirar: caixa().enfileirar });
    await dono.execute(sql`update cobranca_config set ligada_em = ${em('2027-01-01').toISOString()}, bloqueio_ligado = true`);
    const antes = m.sim.chamadas.length;
    await rodarMotor(app.db, em('2027-03-10'), { enfileirar: async () => undefined, appUrl: APP });
    expect((await tenant(T)).assinaturaEstado).toBe('ativa');
    await rodarMotor(app.db, em('2027-03-11'), { enfileirar: async () => undefined, appUrl: APP });
    expect((await tenant(T)).assinaturaEstado).toBe('so_exportar');
    expect(m.sim.chamadas.slice(antes).filter((c) => c.metodo === 'POST')).toEqual([]);
    expect(m.sim.cobrancas().filter((c) => c.deleted !== true)).toEqual([]);
  });

  it('em `teste`, sem período, sem ciclo/forma de cobrança ou pela recepção: erro, e nada muda', async () => {
    const m = mundo();
    const teste = await conta(m, { estado: 'teste', periodoFim: null });
    expect(await cancelarRenovacao(app.db, i(teste), { asaas: m.asaas })).toEqual({ erro: M.cancelarSoNaAtiva });
    expect((await tenant(teste)).assinaturaRenovacaoCanceladaEm).toBeNull();
    const semPeriodo = await conta(m, { periodoFim: null });
    expect(await cancelarRenovacao(app.db, i(semPeriodo), { asaas: m.asaas })).toEqual({ erro: M.cancelarSoNaAtiva });
    const T = await conta(m);
    const [recepcao] = [randomUUID()];
    await app.db.insert(user).values({ id: recepcao, name: 'Recepção', email: `rec-${recepcao}@teste.dev`, appRole: 'recepcao', tenantId: T.tenantId });
    expect(await cancelarRenovacao(app.db, { ...i(T), userId: recepcao }, { asaas: m.asaas })).toEqual({ erro: M.soANutricionista });
    expect(await cancelarRenovacao(app.db, { ...i(T), userId: randomUUID() }, { asaas: m.asaas })).toEqual({ erro: M.soANutricionista });
    expect((await tenant(T)).assinaturaRenovacaoCanceladaEm).toBeNull();
  });
});

describe('desfazerCancelamento (E3-06, Decisão 17)', () => {
  it('antes do fim recria a assinatura do cartão com o vencimento no fim do período e limpa a marca', async () => {
    const m = mundo();
    const T = await conta(m, { assinatura: true });
    await cancelarRenovacao(app.db, i(T), { asaas: m.asaas, enfileirar: caixa().enfileirar });
    expect(vivas(m)).toHaveLength(0);
    expect(await desfazerCancelamento(app.db, i(T, '2027-03-05'), { asaas: m.asaas })).toEqual({ ok: true });
    const t = await tenant(T);
    expect(t.assinaturaRenovacaoCanceladaEm).toBeNull();
    const subs = vivas(m);
    expect(subs).toHaveLength(1);
    expect(t.asaasAssinaturaId).toBe(subs[0].id);
    const criacao = m.sim.chamadas.filter((c) => c.metodo === 'POST' && c.caminho.endsWith('/subscriptions')).at(-1);
    expect(criacao?.corpo).toMatchObject({ nextDueDate: '2027-03-10', value: 89.9, billingType: 'CREDIT_CARD', cycle: 'MONTHLY' });
  });

  it('no último dia do período ainda vale; no dia seguinte, erro e a marca fica', async () => {
    const m = mundo();
    const T = await conta(m, { forma: 'pix' });
    await cancelarRenovacao(app.db, i(T), { asaas: m.asaas, enfileirar: caixa().enfileirar });
    expect(await desfazerCancelamento(app.db, i(T, '2027-03-11'), { asaas: m.asaas })).toEqual({ erro: M.desfazerForaDoPrazo });
    expect((await tenant(T)).assinaturaRenovacaoCanceladaEm).not.toBeNull();
    expect(await desfazerCancelamento(app.db, i(T, '2027-03-10'), { asaas: m.asaas })).toEqual({ ok: true });
    expect((await tenant(T)).assinaturaRenovacaoCanceladaEm).toBeNull();
    expect(vivas(m)).toHaveLength(0); // PIX: a renovação (Task 6) cobra
  });

  it('sem a marca, erro; a falha do Asaas na recriação deixa a marca e responde para tentar de novo', async () => {
    const m = mundo();
    const T = await conta(m, { assinatura: true });
    expect(await desfazerCancelamento(app.db, i(T), { asaas: m.asaas })).toEqual({ erro: M.semCancelamento });
    await cancelarRenovacao(app.db, i(T), { asaas: m.asaas, enfileirar: caixa().enfileirar });
    m.sim.falharProxima('indisponivel');
    expect(await desfazerCancelamento(app.db, i(T, '2027-02-21'), { asaas: m.asaas })).toEqual({ erro: M.tenteDeNovo });
    expect((await tenant(T)).assinaturaRenovacaoCanceladaEm).not.toBeNull();
    expect(await desfazerCancelamento(app.db, i(T, '2027-02-21'), { asaas: m.asaas })).toEqual({ ok: true });
  });

  it('a recepção não desfaz', async () => {
    const m = mundo();
    const T = await conta(m);
    await cancelarRenovacao(app.db, i(T), { asaas: m.asaas, enfileirar: caixa().enfileirar });
    const recepcao = randomUUID();
    await app.db.insert(user).values({ id: recepcao, name: 'Recepção', email: `rec-${recepcao}@teste.dev`, appRole: 'recepcao', tenantId: T.tenantId });
    expect(await desfazerCancelamento(app.db, { ...i(T), userId: recepcao }, { asaas: m.asaas })).toEqual({ erro: M.soANutricionista });
  });
});

