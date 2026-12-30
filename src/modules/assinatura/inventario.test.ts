import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { cobrancasDoPaciente } from '../../../test/financeiro';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { storedFiles } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { inventarioDoConsultorio } from './inventario';

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const AGORA = new Date('2026-10-01T12:00:00Z');

/** Um arquivo do consultório (logo), gravado direto pelo dono do banco: o inventário só lê a contagem e os bytes. */
async function arquivo(tenantId: string, bytes: number) {
  await owner.db.insert(storedFiles).values({ tenantId, tipo: 'logo', caminho: `teste/${randomUUID()}`, bytes, mime: 'image/png' });
}

async function consultorioCheio(T: TenantDeTeste) {
  const p = await novoPaciente(app.db, T.ctx, { nome: 'Paciente Secreta Inventário' });
  await novoPaciente(app.db, T.ctx, { nome: 'Outra Paciente' });
  await cobrancasDoPaciente(app.db, T, p.id, AGORA); // 1 consulta e 3 lançamentos
  await arquivo(T.tenantId, 1_048_576);
  await arquivo(T.tenantId, 1_048_576);
}

const inventario = (tenantId: string) => withTenant({ tenantId, role: 'worker' }, (tx) => inventarioDoConsultorio(tx), app.db);

describe('inventarioDoConsultorio (E2-07)', () => {
  it('conta pacientes, consultas, arquivos (com os bytes) e lançamentos do consultório', async () => {
    const A = await novoTenant(app.db, 'Consultório do Inventário');
    await consultorioCheio(A);
    expect(await inventario(A.tenantId)).toEqual({ pacientes: 2, consultas: 1, arquivos: 2, bytes: 2_097_152, lancamentos: 3 });
  });

  it('conta só o próprio consultório', async () => {
    const A = await novoTenant(app.db, 'Consultório A');
    const B = await novoTenant(app.db, 'Consultório B');
    await consultorioCheio(B);
    await arquivo(A.tenantId, 500);
    expect(await inventario(A.tenantId)).toEqual({ pacientes: 0, consultas: 0, arquivos: 1, bytes: 500, lancamentos: 0 });
  });

  it('consultório vazio: tudo zero (a soma dos bytes não volta nula)', async () => {
    const A = await novoTenant(app.db, 'Consultório Vazio');
    expect(await inventario(A.tenantId)).toEqual({ pacientes: 0, consultas: 0, arquivos: 0, bytes: 0, lancamentos: 0 });
  });

  it('só números: nenhum nome de paciente no resultado', async () => {
    const A = await novoTenant(app.db, 'Consultório C');
    await consultorioCheio(A);
    const r = await inventario(A.tenantId);
    expect(JSON.stringify(r)).not.toContain('Secreta');
    for (const v of Object.values(r)) expect(typeof v).toBe('number');
  });
});
