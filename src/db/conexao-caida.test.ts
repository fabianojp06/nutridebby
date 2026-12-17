import { setTimeout as esperar } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { Client, type Pool } from 'pg';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { getBoss, stopBoss } from '@/jobs/boss';
import { closeDb, getDb, getPool } from './client';

/**
 * Banco reiniciando (deploy do Postgres, queda, `docker restart`): o Postgres derruba cada conexão com o FATAL 57P01,
 * o mesmo que o `pg_terminate_backend` manda. Sem ouvinte de `error` no pool e nos clientes, o `pg` emite o erro sem
 * ninguém escutando e o Node derruba o processo do app inteiro (achado de 16/12/2026). O Vitest falha o arquivo com
 * "Unhandled Error" se isso acontecer; os `expect` conferem que o pool se recupera sozinho.
 */
const admin = new Client({ connectionString: inject('appDatabaseUrl') });
let adminConectado = false;

async function derrubar(pids: number[]): Promise<void> {
  if (!adminConectado) {
    await admin.connect();
    adminConectado = true;
  }
  await admin.query('select pg_terminate_backend(pid) from unnest($1::int[]) as pid', [pids]);
  await esperar(300); // o FATAL e o fim do socket chegam aos clientes
}

/** Os pids das conexões ociosas do pool, abrindo `n` delas ao mesmo tempo. */
async function pidsOciosos(pool: Pool, n: number): Promise<number[]> {
  const linhas = await Promise.all(
    Array.from({ length: n }, () => pool.query<{ pid: number }>('select pg_backend_pid() as pid, pg_sleep(0.05)')),
  );
  return linhas.map((r) => r.rows[0]!.pid);
}

afterAll(async () => {
  await stopBoss();
  await closeDb();
  if (adminConectado) await admin.end();
});

describe('conexão com o banco que cai: o app não pode cair junto', () => {
  it('pool do app: conexões ociosas derrubadas não matam o processo, e a próxima consulta abre outra', async () => {
    const pool = getPool();
    await derrubar(await pidsOciosos(pool, 3));
    const r = await getDb().execute(sql`select 1 as um`);
    expect(r.rows[0]).toEqual({ um: 1 });
  });

  it('pool do app: conexão em uso numa transação cai; a transação falha e o processo segue', async () => {
    const falha = await getDb()
      .transaction(async (tx) => {
        const r = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        await derrubar([r.rows[0]!.pid]);
        await tx.execute(sql`select 1`);
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(falha).toBeInstanceOf(Error);
    const r = await getDb().execute(sql`select 1 as um`);
    expect(r.rows[0]).toEqual({ um: 1 });
  });

  it('pool do pg-boss do app (produtor): conexões ociosas derrubadas não matam o processo', async () => {
    const boss = await getBoss();
    const pool = (globalThis as unknown as { __ndBossPool: Pool }).__ndBossPool;
    await derrubar(await pidsOciosos(pool, 2));
    await expect(boss.getQueues()).resolves.toBeInstanceOf(Array);
  });
});
