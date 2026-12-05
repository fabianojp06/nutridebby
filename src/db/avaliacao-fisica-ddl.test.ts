import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { bancoProprioParaDdl } from '../../test/ddl';
import { makeDb } from '../../test/db';
import { novoPaciente, novoTenant } from '../../test/pacientes';
import { urlDoBanco } from '../../test/postgres-teste';
import { withTenant } from '@/db/tenant';

/**
 * Plano 21 (AF-D47, AF-D57): os dois casos de `avaliacao-fisica-schema.test.ts` que fazem DDL em `anthropometry`
 * (SUS-100: DDL em tabela real só no banco próprio de `test/ddl.ts`). Os dados saem do clone: o app e o owner falam com
 * o mesmo banco clonado.
 */
const owner = bancoProprioParaDdl();
let app: ReturnType<typeof makeDb>;
beforeAll(() => {
  const nome = new URL(owner.pool.options.connectionString!).pathname.slice(1);
  app = makeDb(urlDoBanco(inject('appDatabaseUrl'), nome));
});
afterAll(async () => {
  await app?.pool.end();
});

type Row = Record<string, unknown>;
const erro = (e: unknown) => {
  const x = e as { code?: string; constraint?: string; message?: string; cause?: { code?: string; constraint?: string; message?: string } };
  return { code: x.code ?? x.cause?.code, constraint: x.constraint ?? x.cause?.constraint, message: x.cause?.message ?? x.message ?? '' };
};
const checkViolado = (nome: string) => (e: unknown) => {
  const { code, constraint } = erro(e);
  return code === '23514' && constraint === nome;
};
const doGatilho = (trecho?: RegExp) => (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && !/row-level security|permission denied/.test(message) && (!trecho || trecho.test(message));
};

async function cenario() {
  const T = await novoTenant(app.db);
  return { ...T, p: (await novoPaciente(app.db, T.ctx)).id };
}

/** Transação do owner, desfeita no fim: o DDL só vale dentro dela. */
async function comoOwnerDesfeito(fn: (q: (texto: string, params?: unknown[]) => Promise<Row[]>) => Promise<void>) {
  const c = await owner.pool.connect();
  try {
    await c.query('begin');
    await fn(async (texto, params) => (await c.query(texto, params)).rows as Row[]);
  } finally {
    await c.query('rollback').catch(() => undefined);
    c.release();
  }
}

describe('Plano 21 — anthropometry: DDL em banco próprio (SUS-100)', () => {
  it('gestante com método nulo: anthropometry_gestante_metodo recusa sozinho (sem NULL no OR, AF-D47)', async () => {
    const C = await cenario();
    await comoOwnerDesfeito(async (q) => {
      const ins = `insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm, metodo_composicao, fase, idade_gestacional_dias, peso_pre_gestacional_kg)
                   values ($1, $2, '2026-11-01', 70, 170, null, 'gestante', 140, 62)`;
      // com fase e método juntos, o fase_e_metodo recusa antes (ordem alfabética dos CHECKs)
      await expect(q(ins, [C.tenantId, C.p])).rejects.toSatisfy(checkViolado('anthropometry_fase_e_metodo'));
    });
    await comoOwnerDesfeito(async (q) => {
      await q('alter table anthropometry drop constraint anthropometry_fase_e_metodo');
      await expect(
        q(
          `insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm, fase, idade_gestacional_dias, peso_pre_gestacional_kg)
           values ($1, $2, '2026-11-01', 70, 170, 'gestante', 140, 62)`,
          [C.tenantId, C.p],
        ),
      ).rejects.toSatisfy(checkViolado('anthropometry_gestante_metodo'));
    });
  });

  it('detecção por diferença: uma coluna fora de COLUNAS_DA_VERSAO (criada depois) também exige a versão', async () => {
    const C = await cenario();
    const [a] = (await withTenant(C.ctx, (tx) => tx.execute(sql`insert into anthropometry (tenant_id, patient_id, data, peso_kg, altura_cm, metodo_composicao, fase) values (${C.tenantId}, ${C.p}, '2026-11-01', 70, 170, 'nenhum', 'adulto') returning *`), app.db)).rows as Row[];
    await comoOwnerDesfeito(async (q) => {
      await q('alter table anthropometry add column coluna_futura integer');
      await q(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [C.tenantId, C.nutriId]);
      await expect(q('update anthropometry set coluna_futura = 1 where id = $1', [a.id])).rejects.toSatisfy(doGatilho(/versão/));
    });
    expect(Object.keys((await owner.pool.query('select * from anthropometry where id = $1', [a.id])).rows[0])).not.toContain('coluna_futura');
  });
});
