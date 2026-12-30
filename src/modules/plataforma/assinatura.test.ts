import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { adminActions, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { definirAssinatura } from './assinatura';

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

const admin = () => randomUUID();
const leitura = async (tenantId: string) => (await app.db.select().from(tenants).where(eq(tenants.id, tenantId)))[0];
const acoes = async (tenantId: string) => (await app.db.select().from(adminActions).where(eq(adminActions.alvoTenantId, tenantId))).filter((a) => a.acao === 'definir_assinatura');

async function com30Ativos(tenantId: string, ctx: Parameters<typeof withTenant>[0]) {
  const marca = randomUUID().slice(0, 8);
  await withTenant(
    ctx,
    (tx) =>
      tx.execute(sql`insert into patients (tenant_id, nome, data_nascimento, sexo, email)
        select ${tenantId}, 'Paciente ' || g, '1990-01-01', 'F', 'a' || g || '-' || ${marca} || '@ex.com' from generate_series(1, 30) g`),
    app.db,
  );
}

describe('definirAssinatura (E1-07)', () => {
  it('marca ativa/essencial e grava a ação com o alvo', async () => {
    const T = await novoTenant(app.db);
    const a = admin();
    expect(await definirAssinatura(app.db, { adminUserId: a, tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' })).toEqual({ ok: true });
    const t = await leitura(T.tenantId);
    expect(t.assinaturaEstado).toBe('ativa');
    expect(t.plano).toBe('essencial');
    const [acao] = await acoes(T.tenantId);
    expect(acao).toMatchObject({ acao: 'definir_assinatura', origem: 'admin', adminUserId: a, alvoTenantId: T.tenantId });
  });

  it('ativa sem plano devolve o erro e não grava', async () => {
    const T = await novoTenant(app.db);
    const r = await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: null });
    expect(r).toEqual({ erro: 'Escolha o plano da conta ativa.' });
    expect((await leitura(T.tenantId)).assinaturaEstado).toBe('isenta');
    expect(await acoes(T.tenantId)).toHaveLength(0);
  });

  it('pausada sem plano é aceita', async () => {
    const T = await novoTenant(app.db);
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null })).toEqual({ ok: true });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaEstado, t.plano]).toEqual(['pausada', null]);
  });

  it('trocar só o plano mantém assinatura_estado_em; trocar o estado muda', async () => {
    const T = await novoTenant(app.db);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' });
    const antes = (await leitura(T.tenantId)).assinaturaEstadoEm;
    await new Promise((r) => setTimeout(r, 20));
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'consultorio' });
    const meio = await leitura(T.tenantId);
    expect(meio.plano).toBe('consultorio');
    expect(meio.assinaturaEstadoEm.getTime()).toBe(antes.getTime());
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: 'consultorio' });
    expect((await leitura(T.tenantId)).assinaturaEstadoEm.getTime()).toBeGreaterThan(antes.getTime());
  });

  it('isenta com plano escolhido grava plano nulo', async () => {
    const T = await novoTenant(app.db);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'completo' });
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'isenta', plano: 'completo' });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaEstado, t.plano]).toEqual(['isenta', null]);
  });

  it('conta inexistente devolve erro e não grava ação', async () => {
    const id = randomUUID();
    const r = await definirAssinatura(app.db, { adminUserId: admin(), tenantId: id, estado: 'isenta', plano: null });
    expect('erro' in r).toBe(true);
    expect(await acoes(id)).toHaveLength(0);
  });

  it('o limite passa a valer na hora: 31º paciente recusado no Essencial', async () => {
    const T = await novoTenant(app.db);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' });
    await com30Ativos(T.tenantId, T.ctx);
    await expect(novoPaciente(app.db, T.ctx, { nome: 'Trigésimo primeiro' })).rejects.toThrow();
  });

  it('tenant isenta continua cadastrando além de 30 (nada muda para as contas atuais)', async () => {
    const T = await novoTenant(app.db);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'isenta', plano: null });
    await com30Ativos(T.tenantId, T.ctx);
    await expect(novoPaciente(app.db, T.ctx, { nome: 'Trigésimo primeiro' })).resolves.toBeDefined();
  });
});
