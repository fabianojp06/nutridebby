import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../test/db';
import { novoPaciente, novoTenant } from '../../test/pacientes';
import { consents, equipeMembros, user } from '@/db/schema';
import { SIGILO_EQUIPE_TERMO } from '@/modules/plataforma/textos-versionados';
import { withTenant, type TenantContext } from './tenant';

// Planos e Cobrança, Entrega 1 (Task 1): plano e assinatura em `tenants` (0169/0170) — só a admin e o worker mudam; o
// Essencial (plano efetivo) recusa o 31º paciente ativo no banco, por qualquer sessão que cadastre ou reative paciente
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

const causa = (e: unknown) => ((e as { cause?: unknown }).cause ?? e) as { code?: string; message?: string; constraint?: string };
const LIMITE = 'limite de pacientes ativos do plano';
const DA_ADMIN = 'só a admin muda o plano e a assinatura do consultório';
const negadoPor = (code: string, trecho: string) => (e: unknown) => causa(e).code === code && String(causa(e).message).includes(trecho);

async function assinatura(tenantId: string, estado: string, plano: string | null) {
  await app.db.execute(sql`update tenants set assinatura_estado = ${estado}, plano = ${plano} where id = ${tenantId}`);
}

/** `n` pacientes com a situação dada, num INSERT só, na sessão da nutricionista. */
async function pacientes(ctx: TenantContext, n: number, status: 'ativo' | 'arquivado' = 'ativo') {
  const marca = randomUUID().slice(0, 8);
  await withTenant(
    ctx,
    (tx) =>
      tx.execute(sql`insert into patients (tenant_id, nome, data_nascimento, sexo, email, status)
        select ${ctx.tenantId}, 'Paciente ' || g, '1990-01-01', 'F', 'p' || g || '-' || ${marca} || '@ex.com', ${status}
          from generate_series(1, ${n}) g`),
    app.db,
  );
}

/** Pacientes ativos do consultório, contados no `worker` (o contexto vazio não vê `patients` pela RLS). */
const ativos = async (tenantId: string) =>
  withTenant({ tenantId, role: 'worker' }, async (tx) =>
    Number(((await tx.execute(sql`select count(*)::int as n from patients where tenant_id = ${tenantId} and status = 'ativo'`)).rows[0] as { n: number }).n), app.db);

async function essencialCom(n: number) {
  const A = await novoTenant(app.db);
  await assinatura(A.tenantId, 'ativa', 'essencial');
  if (n) await pacientes(A.ctx, n);
  return A;
}

/** Conta `recepcao` ativa do consultório, com o termo aceito, sem login (só o contexto da sessão). */
async function recepcao(tenantId: string, nutriId: string): Promise<TenantContext> {
  const id = randomUUID();
  await app.db.insert(user).values({ id, name: 'Rita Recepção', email: `rec-${id.slice(0, 8)}@teste.dev`, appRole: 'recepcao', tenantId });
  await withTenant({ tenantId, role: 'nutri', actorUserId: nutriId }, (tx) => tx.insert(equipeMembros).values({ tenantId, userId: id, papel: 'recepcao', financeiro: false, convidadaPor: nutriId }), app.db);
  await app.db.insert(consents).values({ userId: id, tenantId, termoVersao: SIGILO_EQUIPE_TERMO, ip: null });
  return { tenantId, role: 'recepcao', actorUserId: id };
}

describe('plano e assinatura em tenants', () => {
  it('consultório novo nasce isenta e sem plano', async () => {
    const A = await novoTenant(app.db);
    const r = (await app.db.execute(sql`select plano, assinatura_estado, assinatura_estado_em from tenants where id = ${A.tenantId}`)).rows[0] as Record<string, unknown>;
    expect(r.plano).toBeNull();
    expect(r.assinatura_estado).toBe('isenta');
    expect(r.assinatura_estado_em).not.toBeNull();
  });

  it('CHECKs: conta ativa exige plano; plano e estado só os conhecidos', async () => {
    const A = await novoTenant(app.db);
    const viola = (nome: string) => (e: unknown) => causa(e).code === '23514' && causa(e).constraint === nome;
    await expect(assinatura(A.tenantId, 'ativa', null)).rejects.toSatisfy(viola('tenants_assinatura_plano_coerente'));
    await expect(assinatura(A.tenantId, 'em_atraso', null)).rejects.toSatisfy(viola('tenants_assinatura_plano_coerente'));
    await expect(assinatura(A.tenantId, 'ativa', 'ouro')).rejects.toSatisfy(viola('tenants_plano_valido'));
    await expect(assinatura(A.tenantId, 'vencida', null)).rejects.toSatisfy(viola('tenants_assinatura_estado_valido'));
    await assinatura(A.tenantId, 'pausada', null);
  });

  it('app_plano_efetivo: isenta e teste dão completo; ativa e em atraso, o plano; pausada, o plano ou completo; o resto, nenhum', async () => {
    const PLANOS = [null, 'essencial', 'consultorio', 'completo'] as const;
    const esperado = (estado: string, plano: string | null): string | null => {
      if (estado === 'isenta' || estado === 'teste') return 'completo';
      if (estado === 'ativa' || estado === 'em_atraso') return plano;
      if (estado === 'pausada') return plano ?? 'completo';
      return null;
    };
    for (const estado of ['teste', 'ativa', 'em_atraso', 'so_exportar', 'encerrada', 'isenta', 'pausada']) {
      for (const plano of PLANOS) {
        if ((estado === 'ativa' || estado === 'em_atraso') && plano === null) continue; // o CHECK impede
        const r = (await app.db.execute(sql`select app_plano_efetivo(${estado}, ${plano}) as p`)).rows[0] as { p: string | null };
        expect(r.p, `${estado}/${plano}`).toBe(esperado(estado, plano));
      }
    }
  });

  it('a nutricionista não muda plano nem assinatura; o resto do consultório continua livre para ela', async () => {
    const A = await novoTenant(app.db);
    const nutri = (s: ReturnType<typeof sql>) => withTenant(A.ctx, (tx) => tx.execute(s), app.db);
    await expect(nutri(sql`update tenants set plano = 'completo' where id = ${A.tenantId}`)).rejects.toSatisfy(negadoPor('42501', DA_ADMIN));
    await expect(nutri(sql`update tenants set assinatura_estado = 'pausada' where id = ${A.tenantId}`)).rejects.toSatisfy(negadoPor('42501', DA_ADMIN));
    await expect(nutri(sql`update tenants set assinatura_estado_em = now() - interval '1 day' where id = ${A.tenantId}`)).rejects.toSatisfy(negadoPor('42501', DA_ADMIN));
    await nutri(sql`update tenants set antecedencia_min_h = 5 where id = ${A.tenantId}`);
    await nutri(sql`update tenants set plano = plano where id = ${A.tenantId}`); // UPDATE sem mudança passa
  });

  // E2-01 (0172): o worker só com o marcador local do motor (o caso sem marcador está em assinatura-banco.test.ts)
  it('o worker (com o marcador do motor) e o contexto vazio mudam a assinatura', async () => {
    const A = await novoTenant(app.db);
    await withTenant(
      { tenantId: A.tenantId, role: 'worker' },
      async (tx) => {
        await tx.execute(sql`select set_config('app.assinatura_motor', 'on', true)`);
        await tx.execute(sql`update tenants set assinatura_estado = 'pausada' where id = ${A.tenantId}`);
      },
      app.db,
    );
    await assinatura(A.tenantId, 'ativa', 'consultorio');
    const r = (await app.db.execute(sql`select plano, assinatura_estado from tenants where id = ${A.tenantId}`)).rows[0];
    expect(r).toEqual({ plano: 'consultorio', assinatura_estado: 'ativa' });
  });

  it('admin_actions aceita definir_assinatura só com o consultório-alvo', async () => {
    const A = await novoTenant(app.db);
    await expect(app.db.execute(sql`insert into admin_actions (acao, origem) values ('definir_assinatura', 'cli')`)).rejects.toSatisfy((e) => causa(e).code === '23514');
    await app.db.execute(sql`insert into admin_actions (acao, alvo_tenant_id, origem) values ('definir_assinatura', ${A.tenantId}, 'cli')`);
  });
});

describe('limite de 30 pacientes ativos do Essencial', () => {
  it('o 31º cadastro é recusado; arquivados não contam; isento não tem limite', async () => {
    const A = await essencialCom(30);
    await expect(novoPaciente(app.db, A.ctx)).rejects.toSatisfy(negadoPor('P0001', LIMITE));
    expect(await ativos(A.tenantId)).toBe(30);

    const B = await essencialCom(29);
    await pacientes(B.ctx, 5, 'arquivado');
    await novoPaciente(app.db, B.ctx);
    expect(await ativos(B.tenantId)).toBe(30);

    const C = await novoTenant(app.db);
    await pacientes(C.ctx, 31);
    expect(await ativos(C.tenantId)).toBe(31);
  });

  it('o INSERT em lote para no 31º', async () => {
    const A = await essencialCom(0);
    await expect(pacientes(A.ctx, 31)).rejects.toSatisfy(negadoPor('P0001', LIMITE));
    expect(await ativos(A.tenantId)).toBe(0);
  });

  it('reativar um arquivado no limite é recusado; mudar outra coluna de um ativo passa', async () => {
    const A = await essencialCom(30);
    const arq = await novoPaciente(app.db, A.ctx, { status: 'arquivado' });
    await expect(withTenant(A.ctx, (tx) => tx.execute(sql`update patients set status = 'ativo' where id = ${arq.id}`), app.db)).rejects.toSatisfy(negadoPor('P0001', LIMITE));
    await withTenant(A.ctx, (tx) => tx.execute(sql`update patients set nome = 'Ana Lima' where tenant_id = ${A.tenantId} and status = 'ativo'`), app.db);
  });

  it('vale nas sessões pública (agendamento online) e da recepção', async () => {
    const A = await essencialCom(30);
    const publico: TenantContext = { tenantId: A.tenantId, role: 'publico', ip: '203.0.113.9' };
    await expect(novoPaciente(app.db, publico)).rejects.toSatisfy(negadoPor('P0001', LIMITE));
    const rec = await recepcao(A.tenantId, A.nutriId);
    await expect(novoPaciente(app.db, rec)).rejects.toSatisfy(negadoPor('P0001', LIMITE));
    expect(await ativos(A.tenantId)).toBe(30);
  });

  it('dois cadastros ao mesmo tempo no 30º: só um passa', async () => {
    const A = await essencialCom(29);
    const r = await Promise.allSettled([novoPaciente(app.db, A.ctx), novoPaciente(app.db, A.ctx)]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const recusado = r.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect(negadoPor('P0001', LIMITE)(recusado.reason)).toBe(true);
    expect(await ativos(A.tenantId)).toBe(30);
  });
});
