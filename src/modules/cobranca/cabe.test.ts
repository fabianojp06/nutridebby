import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { equipeMembros, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { ajustesParaOPlano, pacientesAtivosDoConsultorio } from './cabe';

// Entrega 3 (E3-03, §12.8): o que o consultório precisa ajustar para caber num plano.
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

async function recepcaoAtiva(tenantId: string, nutriId: string, desativada = false) {
  const id = randomUUID();
  await app.db.insert(user).values({ id, name: 'Recepção', email: `rec-${id.slice(0, 8)}@teste.dev`, appRole: 'recepcao', tenantId });
  const ctx = { tenantId, role: 'nutri' as const, actorUserId: nutriId };
  await withTenant(ctx, (tx) => tx.insert(equipeMembros).values({ tenantId, userId: id, papel: 'recepcao', convidadaPor: nutriId }), app.db);
  if (desativada) {
    await withTenant(ctx, async (tx) => {
      const { eq } = await import('drizzle-orm');
      await tx.update(equipeMembros).set({ desativadaEm: new Date(), desativadaPor: nutriId }).where(eq(equipeMembros.userId, id));
    }, app.db);
  }
}

describe('ajustesParaOPlano', () => {
  it('31 ativos: falta arquivar 1 para o Essencial e nada para o Consultório; o arquivado não conta', async () => {
    const T = await novoTenant(app.db);
    for (let i = 0; i < 31; i++) await novoPaciente(app.db, T.ctx);
    await novoPaciente(app.db, T.ctx, { status: 'arquivado' });
    const essencial = await withTenant(T.ctx, (tx) => ajustesParaOPlano(tx, T.tenantId, 'essencial'), app.db);
    const consultorio = await withTenant(T.ctx, (tx) => ajustesParaOPlano(tx, T.tenantId, 'consultorio'), app.db);
    expect(essencial).toEqual({ pacientesAMais: 1, recepcaoAtiva: 0 });
    expect(consultorio).toEqual({ pacientesAMais: 0, recepcaoAtiva: 0 });
  });

  it('30 ativos cabem no Essencial', async () => {
    const T = await novoTenant(app.db);
    for (let i = 0; i < 30; i++) await novoPaciente(app.db, T.ctx);
    expect(await withTenant(T.ctx, (tx) => ajustesParaOPlano(tx, T.tenantId, 'essencial'), app.db)).toEqual({ pacientesAMais: 0, recepcaoAtiva: 0 });
  });

  it('uma recepção ativa: 1 para o Consultório, 0 para o Completo; a desativada não conta', async () => {
    const T = await novoTenant(app.db);
    await recepcaoAtiva(T.tenantId, T.nutriId);
    await recepcaoAtiva(T.tenantId, T.nutriId, true);
    expect(await withTenant(T.ctx, (tx) => ajustesParaOPlano(tx, T.tenantId, 'consultorio'), app.db)).toEqual({ pacientesAMais: 0, recepcaoAtiva: 1 });
    expect(await withTenant(T.ctx, (tx) => ajustesParaOPlano(tx, T.tenantId, 'essencial'), app.db)).toEqual({ pacientesAMais: 0, recepcaoAtiva: 1 });
    expect(await withTenant(T.ctx, (tx) => ajustesParaOPlano(tx, T.tenantId, 'completo'), app.db)).toEqual({ pacientesAMais: 0, recepcaoAtiva: 0 });
  });
});

describe('pacientesAtivosDoConsultorio', () => {
  it('só os ativos do próprio consultório, só id e nome, em ordem de nome', async () => {
    const T = await novoTenant(app.db);
    const outro = await novoTenant(app.db);
    const b = await novoPaciente(app.db, T.ctx, { nome: 'Bruna Lima' });
    const a = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
    await novoPaciente(app.db, T.ctx, { nome: 'Carla Arquivada', status: 'arquivado' });
    await novoPaciente(app.db, outro.ctx, { nome: 'Daniela Outra' });
    expect(await pacientesAtivosDoConsultorio(T.ctx, app.db)).toEqual([
      { id: a.id, nome: 'Ana Souza' },
      { id: b.id, nome: 'Bruna Lima' },
    ]);
  });
});
