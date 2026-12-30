import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { autoImplementMethods } from 'next/dist/server/route-modules/app-route/helpers/auto-implement-methods';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { closeDb } from '@/db/client';
import { asaasEventos } from '@/db/schema';
import { stopBoss } from '@/jobs/boss';

// O token do teste (nunca um de verdade): o resto do ambiente é o do Vitest
const TOKEN = 'token-do-webhook-do-asaas-da-rota-0123456789abcdef';
vi.mock('@/env', async (orig) => {
  const real = await orig<typeof import('@/env')>();
  return { ...real, getEnv: () => ({ ...real.getEnv(), ASAAS_WEBHOOK_TOKEN: TOKEN }) };
});

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});

describe('POST /api/webhooks/asaas', () => {
  it('o POST real com o ASAAS_WEBHOOK_TOKEN do ambiente devolve 200 e grava o evento; sem o token, 401', async () => {
    const rota = await import('./route');
    expect(rota.dynamic).toBe('force-dynamic');
    const id = `evt_${randomUUID()}`;
    const corpo = JSON.stringify({ id, event: 'PAYMENT_RECEIVED', payment: { id: 'pay_rota1', customer: 'cus_rota1' } });
    const req = (token?: string) =>
      new Request('https://app.teste.dev/api/webhooks/asaas', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'asaas-access-token': token } : {}) }, body: corpo });
    expect((await rota.POST(req())).status).toBe(401);
    const r = await rota.POST(req(TOKEN));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    expect(await app.db.select({ id: asaasEventos.id }).from(asaasEventos).where(eq(asaasEventos.id, id))).toEqual([{ id }]);
  });

  it('sem GET: o Next responde 405 (a rota só exporta POST)', async () => {
    const rota = await import('./route');
    expect(Object.keys(rota).filter((k) => /^[A-Z]+$/.test(k))).toEqual(['POST']);
    const metodos = autoImplementMethods(rota as unknown as Parameters<typeof autoImplementMethods>[0]);
    const get = metodos.GET as unknown as (req: Request, ctx: unknown) => Promise<Response>;
    expect((await get(new Request('https://app.teste.dev/api/webhooks/asaas'), {})).status).toBe(405);
  });
});
