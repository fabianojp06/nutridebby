import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { criarSimuladorAsaas } from '../../../test/asaas-simulador';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import { closeDb, type Db } from '@/db/client';
import { asaasEventos, cobrancas, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getBoss, stopBoss } from '@/jobs/boss';
import { criarClienteAsaas } from './asaas/cliente';
import { processarEventoAsaas, tenantDoClienteAsaas } from './eventos-job';

// Planos e Cobrança, Entrega 3 (Task 4): o job do evento do webhook. Banco compartilhado (nada aqui varre todas as contas) e
// o pg-boss de verdade: o `asaas-nota` e os e-mails vão para a fila na transação da aplicação.
const app = makeDb(inject('appDatabaseUrl'));
// o pg-boss sobe antes (cria o schema `pgboss` e as filas): as contagens de job leem `pgboss.job`
beforeAll(async () => {
  await getBoss();
});
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});

const silencioso = { info: () => undefined, warn: () => undefined, error: () => undefined };

/** O simulador com um registro da ordem: cada chamada ao Asaas e cada transação aberta no banco, e se a chamada foi dentro dela. */
function mundoComOrdem() {
  const sim = criarSimuladorAsaas();
  const ordem: string[] = [];
  let dentro = 0;
  const fetchImpl: typeof fetch = async (entrada, init) => {
    ordem.push(dentro > 0 ? 'asaas dentro da transação' : 'asaas');
    return sim.fetch(entrada, init);
  };
  const db = new Proxy(app.db, {
    get(alvo, prop, receptor) {
      if (prop !== 'transaction') return Reflect.get(alvo, prop, receptor);
      return (fn: (tx: unknown) => Promise<unknown>, ...resto: unknown[]) => {
        ordem.push('transação');
        return (alvo.transaction as (f: (tx: unknown) => Promise<unknown>, ...r: unknown[]) => Promise<unknown>)(async (tx) => {
          dentro++;
          try {
            return await fn(tx);
          } finally {
            dentro--;
          }
        }, ...resto);
      };
    },
  }) as Db;
  return { sim, ordem, db, asaas: criarClienteAsaas(sim.config, { fetchImpl, logger: silencioso }) };
}

const evento = async (tipo: string, recursoId: string | null, clienteId: string | null) => {
  const id = `evt_${randomUUID()}`;
  await app.db.insert(asaasEventos).values({ id, evento: tipo, recursoId, clienteId });
  return id;
};
const marca = async (id: string) => (await app.db.select().from(asaasEventos).where(eq(asaasEventos.id, id)))[0];
const jobsDaNota = async (cobrancaId: string) =>
  Number((await app.db.execute<{ n: number }>(sql`select count(*)::int as n from pgboss.job where name = 'asaas-nota' and data->>'cobrancaId' = ${cobrancaId}`)).rows[0].n);

async function contaComCobranca(m: ReturnType<typeof mundoComOrdem>) {
  const T = await novoTenant(app.db, `Consultório ${randomUUID().slice(0, 6)}`);
  const cliente = await m.asaas.criarCliente({ nome: 'Pagadora de Teste', cpfCnpj: '52998224725', email: 'pagadora@nutridebby.test', referencia: T.tenantId });
  await app.db.update(tenants).set({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date('2027-01-25T15:00:00Z'), asaasAmbiente: 'sandbox', asaasClienteId: cliente.id }).where(eq(tenants.id, T.tenantId));
  const a = await m.asaas.criarCobranca({ clienteId: cliente.id, forma: 'PIX', valorCentavos: 4990, vencimento: '2027-02-13', descricao: 'NutriDeby', referencia: randomUUID(), parcelas: 1 });
  const [l] = await withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) =>
      tx
        .insert(cobrancas)
        .values({ tenantId: T.tenantId, ambiente: 'sandbox', tipo: 'periodo', plano: 'essencial', ciclo: 'mensal', forma: 'pix', valorCentavos: 4990, vencimento: '2027-02-13', status: 'pendente', asaasId: a.id })
        .returning({ id: cobrancas.id }),
    app.db,
  );
  return { T, clienteId: cliente.id, asaasId: a.id, cobrancaId: l.id };
}

const agora = new Date('2027-02-10T15:00:00Z');

describe('tenantDoClienteAsaas', () => {
  it('acha o consultório pelo cliente do ambiente; o mesmo id no outro ambiente, não', async () => {
    const T = await novoTenant(app.db);
    const cliente = `cus_${randomUUID().slice(0, 12)}`;
    await app.db.update(tenants).set({ asaasAmbiente: 'sandbox', asaasClienteId: cliente }).where(eq(tenants.id, T.tenantId));
    expect(await tenantDoClienteAsaas(app.db, 'sandbox', cliente)).toBe(T.tenantId);
    expect(await tenantDoClienteAsaas(app.db, 'producao', cliente)).toBeNull();
    expect(await tenantDoClienteAsaas(app.db, 'sandbox', 'cus_ninguem')).toBeNull();
  });
});

describe('processarEventoAsaas', () => {
  it('cliente desconhecido → sem_consultorio, marcado como processado', async () => {
    const m = mundoComOrdem();
    const estranho = await m.asaas.criarCliente({ nome: 'Ninguém', cpfCnpj: '52998224725', email: 'ninguem@nutridebby.test', referencia: 'x' });
    const a = await m.asaas.criarCobranca({ clienteId: estranho.id, forma: 'PIX', valorCentavos: 4990, vencimento: '2027-02-13', descricao: 'x', referencia: randomUUID(), parcelas: 1 });
    const id = await evento('PAYMENT_CREATED', a.id, estranho.id);
    expect(await processarEventoAsaas({ eventoId: id }, { db: m.db, asaas: m.asaas, ambiente: 'sandbox', agora })).toBe('sem_consultorio');
    expect(await marca(id)).toMatchObject({ resultado: 'sem_consultorio' });
    expect((await marca(id)).processadoEm?.getTime()).toBe(agora.getTime());
  });

  it('o job lê o Asaas antes de abrir a transação (e nunca dentro dela); o asaas-nota só é enfileirado quando a cobrança é paga', async () => {
    const m = mundoComOrdem();
    const c = await contaComCobranca(m);

    // criada (a linha já está pendente): nada muda, nada de nota
    const criada = await evento('PAYMENT_CREATED', c.asaasId, c.clienteId);
    m.ordem.length = 0;
    expect(await processarEventoAsaas({ eventoId: criada }, { db: m.db, asaas: m.asaas, ambiente: 'sandbox', agora })).toBe('ignorado');
    expect(m.ordem).toEqual(['asaas', 'transação']);
    expect(await jobsDaNota(c.cobrancaId)).toBe(0);

    m.sim.pagar(c.asaasId, '2027-02-10');
    const recebida = await evento('PAYMENT_RECEIVED', c.asaasId, c.clienteId);
    m.ordem.length = 0;
    expect(await processarEventoAsaas({ eventoId: recebida }, { db: m.db, asaas: m.asaas, ambiente: 'sandbox', agora })).toBe('aplicado');
    expect(m.ordem).toEqual(['asaas', 'transação']);
    expect(await jobsDaNota(c.cobrancaId)).toBe(1);
    const [t] = await app.db.select({ estado: tenants.assinaturaEstado }).from(tenants).where(eq(tenants.id, c.T.tenantId));
    expect(t.estado).toBe('ativa');
    expect(await marca(recebida)).toMatchObject({ resultado: 'aplicado' });

    // repetido: nem lê o Asaas
    m.ordem.length = 0;
    expect(await processarEventoAsaas({ eventoId: recebida }, { db: m.db, asaas: m.asaas, ambiente: 'sandbox', agora })).toBe('ja_processado');
    expect(m.ordem).toEqual([]);
    expect(await jobsDaNota(c.cobrancaId)).toBe(1);
  });

  it('evento que não é de cobrança (SUBSCRIPTION_*) → ignorado, sem ler a cobrança; o da nota (INVOICE_*) de cliente desconhecido → sem_consultorio, sem chamar o Asaas', async () => {
    const m = mundoComOrdem();
    for (const [tipo, esperado] of [['SUBSCRIPTION_CREATED', 'ignorado'], ['INVOICE_AUTHORIZED', 'sem_consultorio']] as const) {
      const id = await evento(tipo, 'qualquer_1', 'cus_qualquer');
      m.ordem.length = 0;
      expect(await processarEventoAsaas({ eventoId: id }, { db: m.db, asaas: m.asaas, ambiente: 'sandbox', agora })).toBe(esperado);
      expect(m.ordem).toEqual([]);
      expect(await marca(id)).toMatchObject({ resultado: esperado });
    }
  });

  it('o Asaas fora do ar: o erro sobe (o pg-boss tenta de novo) e o evento continua não processado', async () => {
    const m = mundoComOrdem();
    const c = await contaComCobranca(m);
    const id = await evento('PAYMENT_RECEIVED', c.asaasId, c.clienteId);
    m.sim.falharProxima('indisponivel');
    await expect(processarEventoAsaas({ eventoId: id }, { db: m.db, asaas: m.asaas, ambiente: 'sandbox', agora })).rejects.toThrow();
    expect(await marca(id)).toMatchObject({ processadoEm: null, resultado: null });
  });
});
