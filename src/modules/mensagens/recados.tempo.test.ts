import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { consultorioDoChat, naSessao, pacientesComContaEmMassa } from '../../../test/mensagens';
import { closeDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { enviarRecado } from './recados';

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

// Teste de tempo: no CI roda à parte, depois da suíte e sozinho (pnpm test:tempo, test/arquivos-de-tempo.ts)
describe('Plano 25, T10 — enviarRecado (RNF-442) — tempo', () => {
  it('500 destinatários numa transação em menos de 5 s (cópias e avisos em lote, dispararEnvio uma vez)', { timeout: 120_000 }, async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    await pacientesComContaEmMassa(owner.pool, T, 500);
    const t0 = performance.now();
    const r = await enviarRecado(T.ctx, { texto: 'O consultório fecha na sexta, dia 20.', filtro: { tipo: 'todos' } }, app.db);
    const ms = performance.now() - t0;
    expect(r).toMatchObject({ destinatarios: 500 });
    expect(ms).toBeLessThan(5000);
    expect(await naSessao(app.db, T.ctx, sql`select count(*)::int as n from chat_mensagens where recado_id is not null`)).toEqual([{ n: 500 }]);
    expect(await naSessao(app.db, T.ctx, sql`select count(*)::int as n from notifications where tipo = 'recado'`)).toEqual([{ n: 500 }]);
  });
});
