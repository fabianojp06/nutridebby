import * as crypto from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { closeDb } from '@/db/client';
import { asaasEventos } from '@/db/schema';
import { getBoss, stopBoss } from '@/jobs/boss';
import { logger } from '@/lib/logger';
import { receberWebhookAsaas, tokenConfere } from './webhook';

// O espião do `timingSafeEqual` (a comparação em tempo constante, também no tamanho): a implementação real por baixo
vi.mock('node:crypto', async (orig) => {
  const real = await orig<typeof import('node:crypto')>();
  return { ...real, default: real, timingSafeEqual: vi.fn(real.timingSafeEqual) };
});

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

const TOKEN = 'token-do-webhook-do-asaas-so-do-teste-0123456789';
const URL_DO_WEBHOOK = 'https://app.teste.dev/api/webhooks/asaas';

const pedido = (corpo: string, token?: string | null) =>
  new Request(URL_DO_WEBHOOK, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'asaas-access-token': token } : {}) }, body: corpo });

const evento = (tipo = 'PAYMENT_CONFIRMED', extra: Record<string, unknown> = {}) => {
  const id = `evt_${randomUUID()}`;
  const pagamento = `pay_${randomUUID().slice(0, 12)}`;
  const cliente = `cus_${randomUUID().slice(0, 12)}`;
  const corpo = { id, event: tipo, dateCreated: '2027-02-10 12:00:00', payment: { object: 'payment', id: pagamento, customer: cliente, value: 49.9, status: 'CONFIRMED' }, ...extra };
  return { id, pagamento, cliente, corpo: JSON.stringify(corpo) };
};

const linhasDoEvento = (id: string) => app.db.select().from(asaasEventos).where(eq(asaasEventos.id, id));
const jobsDoEvento = async (id: string) =>
  Number((await app.db.execute<{ n: number }>(sql`select count(*)::int as n from pgboss.job where name = 'asaas-evento' and data->>'eventoId' = ${id}`)).rows[0].n);

describe('tokenConfere', () => {
  it('compara os SHA-256 com timingSafeEqual nos dois tamanhos (o mesmo tamanho e outro tamanho), sem sair cedo', () => {
    const espiao = vi.mocked(crypto.timingSafeEqual);
    espiao.mockClear();
    expect(tokenConfere(TOKEN, TOKEN)).toBe(true);
    expect(tokenConfere(`${TOKEN.slice(0, -1)}x`, TOKEN)).toBe(false); // mesmo tamanho
    expect(tokenConfere('curto', TOKEN)).toBe(false); // outro tamanho
    expect(tokenConfere('', TOKEN)).toBe(false);
    expect(espiao).toHaveBeenCalledTimes(4);
    // sempre dois resumos de 32 bytes: o tamanho do token não muda o tempo da comparação
    for (const [a, b] of espiao.mock.calls) expect([(a as Buffer).length, (b as Buffer).length]).toEqual([32, 32]);
  });
});

describe('receberWebhookAsaas', () => {
  const o = { token: TOKEN, db: app.db };

  it('sem token configurado: 404 sem ler nada', async () => {
    const e = evento();
    expect((await receberWebhookAsaas(pedido(e.corpo, TOKEN), { ...o, token: undefined })).status).toBe(404);
    expect(await linhasDoEvento(e.id)).toHaveLength(0);
  });

  it('sem o cabeçalho, ou com o token errado (do mesmo tamanho e de outro tamanho): 401 { erro } sem gravar nem enfileirar', async () => {
    const e = evento();
    for (const t of [null, `${TOKEN.slice(0, -1)}x`, 'outro-token']) {
      const r = await receberWebhookAsaas(pedido(e.corpo, t), o);
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ erro: 'Não autorizado.' });
    }
    expect(await linhasDoEvento(e.id)).toHaveLength(0);
    expect(await jobsDoEvento(e.id)).toBe(0);
  });

  it('corpo de 65 KB: 413; `{`: 400; sem `id` ou sem `event` string: 400', async () => {
    const grande = JSON.stringify({ id: `evt_${randomUUID()}`, event: 'PAYMENT_CONFIRMED', lixo: 'x'.repeat(65 * 1024) });
    expect((await receberWebhookAsaas(pedido(grande, TOKEN), o)).status).toBe(413);
    expect((await receberWebhookAsaas(pedido('{', TOKEN), o)).status).toBe(400);
    expect((await receberWebhookAsaas(pedido(JSON.stringify({ event: 'PAYMENT_CONFIRMED' }), TOKEN), o)).status).toBe(400);
    expect((await receberWebhookAsaas(pedido(JSON.stringify({ id: 'evt_1', event: 7 }), TOKEN), o)).status).toBe(400);
    expect((await receberWebhookAsaas(pedido(JSON.stringify([1, 2]), TOKEN), o)).status).toBe(400);
  });

  it('o certo: 200 { ok: true }, uma linha em asaas_eventos (só ids e o tipo) e um job; o mesmo corpo de novo: 200, nenhuma linha nova e nenhum job', async () => {
    const e = evento();
    const r = await receberWebhookAsaas(pedido(e.corpo, TOKEN), o);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    const linhas = await linhasDoEvento(e.id);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ id: e.id, evento: 'PAYMENT_CONFIRMED', recursoId: e.pagamento, clienteId: e.cliente, processadoEm: null, resultado: null });
    expect(await jobsDoEvento(e.id)).toBe(1);

    const repetido = await receberWebhookAsaas(pedido(e.corpo, TOKEN), o);
    expect(repetido.status).toBe(200);
    expect(await repetido.json()).toEqual({ ok: true });
    expect(await linhasDoEvento(e.id)).toHaveLength(1);
    expect(await jobsDoEvento(e.id)).toBe(1);
  });

  it('evento desconhecido (SUBSCRIPTION_CREATED): 200 e a linha gravada', async () => {
    const id = `evt_${randomUUID()}`;
    const corpo = JSON.stringify({ id, event: 'SUBSCRIPTION_CREATED', subscription: { id: 'sub_x1', customer: 'cus_x1' } });
    expect((await receberWebhookAsaas(pedido(corpo, TOKEN), o)).status).toBe(200);
    expect(await linhasDoEvento(id)).toEqual([expect.objectContaining({ evento: 'SUBSCRIPTION_CREATED', recursoId: 'sub_x1', clienteId: 'cus_x1' })]);
  });

  it('o enfileiramento acontece na transação da linha: se falhar, nada fica, e a repetição do Asaas passa', async () => {
    const e = evento();
    await expect(receberWebhookAsaas(pedido(e.corpo, TOKEN), { ...o, enfileirar: async () => Promise.reject(new Error('fila fora do ar')) })).rejects.toThrow('fila fora do ar');
    expect(await linhasDoEvento(e.id)).toHaveLength(0);
    const fila: string[] = [];
    expect((await receberWebhookAsaas(pedido(e.corpo, TOKEN), { ...o, enfileirar: async (id) => void fila.push(id) })).status).toBe(200);
    expect(fila).toEqual([e.id]);
  });

  it('o log não leva o token nem o corpo (só o motivo)', async () => {
    const warn = vi.spyOn(logger, 'warn');
    const info = vi.spyOn(logger, 'info');
    const e = evento();
    await receberWebhookAsaas(pedido(e.corpo, 'token-errado-com-segredo'), o);
    await receberWebhookAsaas(pedido(e.corpo), o);
    await receberWebhookAsaas(pedido('{', TOKEN), o);
    await receberWebhookAsaas(pedido(e.corpo, TOKEN), o);
    const tudo = JSON.stringify([...warn.mock.calls, ...info.mock.calls]);
    for (const segredo of [TOKEN, 'token-errado-com-segredo', e.pagamento, e.cliente, e.id, '49.9']) expect(tudo).not.toContain(segredo);
    expect(warn.mock.calls.length).toBeGreaterThan(0);
    warn.mockRestore();
    info.mockRestore();
  });
});
