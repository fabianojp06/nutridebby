import { afterAll, describe, expect, inject, it } from 'vitest';
import { Pool } from 'pg';
import { STATEMENT_TIMEOUT_APP } from '../../test/postgres-teste';

// Proteção da suíte (07/12/2026): uma consulta presa no papel da aplicação tem de FALHAR com 57014 em vez de pendurar o
// teste e o afterAll (pool.end() espera a conexão em uso). O teto vem do ALTER ROLE do test/global-setup.ts.
const app = new Pool({ connectionString: inject('appDatabaseUrl'), max: 2 });
const dono = new Pool({ connectionString: inject('ownerDatabaseUrl'), max: 2 });

afterAll(async () => {
  await app.end();
  await dono.end();
});

describe('statement_timeout do Postgres de teste', () => {
  it('o papel da aplicação (nutri_app) nasce com o teto central do global-setup', async () => {
    const { rows } = await app.query<{ statement_timeout: string }>('SHOW statement_timeout');
    // O Postgres devolve 60s como "1min"; comparamos em milissegundos pelo catálogo.
    const ms = await app.query<{ ms: string }>(`SELECT (extract(epoch FROM current_setting('statement_timeout')::interval) * 1000)::bigint AS ms`);
    expect(rows[0]!.statement_timeout).not.toBe('0');
    const esperado = Number.parseInt(STATEMENT_TIMEOUT_APP, 10) * 1000;
    expect(Number(ms.rows[0]!.ms)).toBe(esperado);
    expect(esperado).toBeGreaterThanOrEqual(60_000);

    const cfg = await dono.query<{ cfg: string[] }>(
      `SELECT s.setconfig AS cfg FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole WHERE r.rolname = 'nutri_app' AND s.setdatabase = 0`,
    );
    expect(cfg.rows[0]!.cfg).toContain(`statement_timeout=${STATEMENT_TIMEOUT_APP}`);
  });

  it('consulta que passa do teto da sessão estoura com 57014 (canceling statement due to statement timeout)', async () => {
    const c = await app.connect();
    try {
      // Valor menor só para o teste não esperar o teto inteiro; o mecanismo é o mesmo do teto central.
      await c.query(`SET statement_timeout = '300ms'`);
      const t0 = Date.now();
      await expect(c.query(`SELECT pg_sleep(30)`)).rejects.toMatchObject({
        code: '57014',
        message: expect.stringContaining('canceling statement due to statement timeout'),
      });
      expect(Date.now() - t0).toBeLessThan(10_000);
      // A conexão segue utilizável depois do cancelamento (o pool não fica preso).
      expect((await c.query('SELECT 1 AS ok')).rows[0]).toEqual({ ok: 1 });
    } finally {
      c.release();
    }
  });

  it('SET LOCAL dentro de transação também cancela, e a transação aborta (25P02 adiante)', async () => {
    const c = await app.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SET LOCAL statement_timeout = '300ms'`);
      await expect(c.query(`SELECT pg_sleep(30)`)).rejects.toMatchObject({ code: '57014' });
      await expect(c.query('SELECT 1')).rejects.toMatchObject({ code: '25P02' });
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
  });

  it('o papel dono (migrations, seed, fixtures) NÃO tem o teto', async () => {
    const { rows } = await dono.query<{ statement_timeout: string }>('SHOW statement_timeout');
    expect(rows[0]!.statement_timeout).toBe('0');
    const cfg = await dono.query(
      `SELECT 1 FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole WHERE r.rolname = current_user AND EXISTS (SELECT 1 FROM unnest(s.setconfig) c WHERE c LIKE 'statement_timeout=%')`,
    );
    expect(cfg.rowCount).toBe(0);
  });
});
