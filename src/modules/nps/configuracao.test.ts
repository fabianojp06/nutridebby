import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { ctxPaciente, novoPaciente, novoTenant } from '../../../test/pacientes';
import { withTenant } from '@/db/tenant';
import { definirPesquisaNps } from './configuracao';

/**
 * PD-135 (RN-NPS-01): "Enviar pesquisa de satisfação (NPS)" — nasce desligado; ligar grava o relógio do banco (e salvar de novo
 * não muda a data); desligar volta a nulo; só a nutricionista muda (a recepção e o paciente são recusados no banco).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});
const ativadoEm = async (tenantId: string) => {
  const { rows } = await owner.db.execute<{ v: string | null }>(sql`select nps_ativado_em::text as v from tenants where id = ${tenantId}`);
  return rows[0].v;
};

describe('definirPesquisaNps (RN-NPS-01)', () => {
  it('nasce desligada; ligar grava a data do banco, ligar de novo mantém, desligar anula e religar grava uma nova', async () => {
    const T = await novoTenant(app.db);
    expect(await ativadoEm(T.tenantId)).toBeNull();
    await definirPesquisaNps(T.ctx, true, { db: app.db });
    const primeira = await ativadoEm(T.tenantId);
    expect(primeira).not.toBeNull();
    await definirPesquisaNps(T.ctx, true, { db: app.db });
    expect(await ativadoEm(T.tenantId)).toBe(primeira);
    await definirPesquisaNps(T.ctx, false, { db: app.db });
    expect(await ativadoEm(T.tenantId)).toBeNull();
    await definirPesquisaNps(T.ctx, true, { db: app.db });
    expect(await ativadoEm(T.tenantId)).not.toBe(primeira);
  });

  it('só a nutricionista: o módulo recusa outro papel; no banco, a recepção e o paciente não mudam a chave (42501)', async () => {
    const T = await novoTenant(app.db);
    const rec = { tenantId: T.tenantId, role: 'recepcao' as const, actorUserId: randomUUID() };
    await expect(definirPesquisaNps(rec, true, { db: app.db })).rejects.toThrow(/só a nutricionista/);
    const upd = sql`update tenants set nps_ativado_em = now() where id = ${T.tenantId}`;
    const codigo = (e: unknown) => (((e as { cause?: unknown }).cause ?? e) as { code?: string }).code;
    await expect(withTenant(rec, (tx) => tx.execute(upd), app.db)).rejects.toSatisfy((e: unknown) => codigo(e) === '42501');
    const p = await novoPaciente(app.db, T.ctx);
    await expect(withTenant(ctxPaciente(T.tenantId, p.id), (tx) => tx.execute(upd), app.db)).rejects.toSatisfy((e: unknown) => codigo(e) === '42501');
    expect(await ativadoEm(T.tenantId)).toBeNull();
  });
});
