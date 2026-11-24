import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { withConta, withTenant, type TenantContext } from '@/db/tenant';

/**
 * Plano 29 (spec §9.1, §9.2): `tarefas` e `notas` no banco — RLS (staff_only, patient_rls com paciente nulo), CHECKs, FK,
 * auditoria, REVOKE e os gatilhos tarefas_regras e notas_regras (ordem tenant → papel → regras, TN-D39). Tudo por SQL cru,
 * sem o módulo (T2 em diante): é o que o banco garante sozinho.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

type Row = Record<string, unknown>;
const em = async (ctx: TenantContext, q: SQL): Promise<Row[]> => (await withTenant(ctx, (tx) => tx.execute(q), app.db)).rows as Row[];
const worker = (T: TenantDeTeste): TenantContext => ({ tenantId: T.tenantId, role: 'worker' });
const publico = (T: TenantDeTeste): TenantContext => ({ tenantId: T.tenantId, role: 'publico' });
const paciente = (T: TenantDeTeste, p: string, conta: string = randomUUID()): TenantContext => ({ tenantId: T.tenantId, role: 'paciente', patientId: p, actorUserId: conta });

const erro = (e: unknown) => {
  const x = e as { code?: string; cause?: { code?: string; message?: string }; message?: string };
  return { code: x.code ?? x.cause?.code, message: x.cause?.message ?? x.message ?? '' };
};
/** Recusa da RLS da própria tabela (WITH CHECK), nunca de outro motivo. */
const rlsDe = (tabela: string) => (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && /row-level security/.test(message) && message.includes(`for table "${tabela}"`);
};
const permissaoNegada = (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && /permission denied/.test(message);
};
const comCodigo = (codigo: string) => (e: unknown) => erro(e).code === codigo;

const novaTarefa = (T: TenantDeTeste, o: { paciente?: string | null; titulo?: string; detalhes?: string | null; criadaPor?: string } = {}) =>
  sql`insert into tarefas (tenant_id, patient_id, titulo, detalhes, criada_por)
      values (${T.tenantId}, ${o.paciente ?? null}, ${o.titulo ?? 'Ligar para o laboratório'}, ${o.detalhes ?? null}, ${o.criadaPor ?? T.nutriId})
      returning *`;
const novaNota = (T: TenantDeTeste, o: { titulo?: string; texto?: string } = {}) =>
  sql`insert into notas (tenant_id, titulo, texto, criada_por, atualizada_por)
      values (${T.tenantId}, ${o.titulo ?? 'Fornecedores'}, ${o.texto ?? 'Telefone do laboratório'}, ${T.nutriId}, ${T.nutriId})
      returning *`;

describe('Plano 29 — tarefas e notas no banco (spec §9.1, §9.2)', () => {
  it('nutri cria e lê; paciente com conta (inclusive o titular da tarefa), publico e conta não leem nenhuma linha (staff_only, publico_negado)', async () => {
    const T = await novoTenant(app.db);
    const { paciente: titular, userId } = await pacienteComConta(app.db, T);
    await em(T.ctx, novaTarefa(T, { paciente: titular.id }));
    await em(T.ctx, novaTarefa(T));
    await em(T.ctx, novaNota(T));
    expect(await em(T.ctx, sql`select 1 from tarefas`)).toHaveLength(2);
    expect(await em(T.ctx, sql`select 1 from notas`)).toHaveLength(1);
    expect(await em(worker(T), sql`select 1 from tarefas`)).toHaveLength(2);
    for (const t of ['tarefas', 'notas']) {
      expect(await em(paciente(T, titular.id, userId), sql`select 1 from ${sql.identifier(t)}`), t).toEqual([]);
      expect(await em(publico(T), sql`select 1 from ${sql.identifier(t)}`), t).toEqual([]);
      expect((await withConta(userId, (tx) => tx.execute(sql`select 1 from ${sql.identifier(t)}`), app.db)).rows, t).toEqual([]);
    }
  });

  it('a tarefa sem paciente é invisível a toda sessão de paciente, também sem staff_only (PM-T3: patient_isolation com patient_id nulo)', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    await em(T.ctx, novaTarefa(T));
    // a política patient_isolation sozinha: `null = app_current_patient()` não é verdadeiro
    const { rows } = await owner.pool.query(
      `select count(*)::int as n from pg_policies where tablename = 'tarefas' and policyname = 'patient_isolation' and permissive = 'RESTRICTIVE'`,
    );
    expect(rows[0].n).toBe(1);
    expect(await em(paciente(T, p), sql`select 1 from tarefas where patient_id is null`)).toEqual([]);
  });

  it('paciente, publico e conta não gravam (RLS da própria tabela)', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    await expect(em(paciente(T, p), novaTarefa(T, { paciente: p }))).rejects.toSatisfy(rlsDe('tarefas'));
    await expect(em(paciente(T, p), novaTarefa(T))).rejects.toSatisfy(rlsDe('tarefas'));
    await expect(em(publico(T), novaTarefa(T))).rejects.toSatisfy(rlsDe('tarefas'));
    await expect(withConta(randomUUID(), (tx) => tx.execute(novaTarefa(T)), app.db)).rejects.toSatisfy(rlsDe('tarefas'));
    await expect(em(paciente(T, p), novaNota(T))).rejects.toSatisfy(rlsDe('notas'));
    await expect(em(publico(T), novaNota(T))).rejects.toSatisfy(rlsDe('notas'));
    await expect(withConta(randomUUID(), (tx) => tx.execute(novaNota(T)), app.db)).rejects.toSatisfy(rlsDe('notas'));
  });

  it('CHECKs de tamanho e de conclusão → 23514', async () => {
    const T = await novoTenant(app.db);
    await expect(em(T.ctx, novaTarefa(T, { titulo: '' }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, novaTarefa(T, { titulo: 'x'.repeat(201) }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, novaTarefa(T, { titulo: 'x'.repeat(200) }))).resolves.toHaveLength(1);
    await expect(em(T.ctx, novaTarefa(T, { detalhes: 'x'.repeat(2001) }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, novaTarefa(T, { detalhes: 'x'.repeat(2000) }))).resolves.toHaveLength(1);
    // os dois juntos ou nulos (pelo dono: sem o gatilho no caminho)
    await expect(
      owner.pool.query(`insert into tarefas (tenant_id, titulo, criada_por, concluida_em) values ($1, 'x', $2, now())`, [T.tenantId, T.nutriId]),
    ).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, novaNota(T, { titulo: '' }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, novaNota(T, { titulo: 'x'.repeat(121) }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, novaNota(T, { texto: '' }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, novaNota(T, { texto: 'x'.repeat(10001) }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, novaNota(T, { titulo: 'x'.repeat(120), texto: 'x'.repeat(10000) }))).resolves.toHaveLength(1);
  });

  it('FK composta: paciente de outro consultório → 23503 (pelo dono, que não passa pela RLS nem pelas regras da sessão)', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const deB = (await novoPaciente(app.db, B.ctx)).id;
    await expect(
      owner.pool.query(`insert into tarefas (tenant_id, patient_id, titulo, criada_por) values ($1, $2, 'x', $3)`, [A.tenantId, deB, A.nutriId]),
    ).rejects.toSatisfy(comCodigo('23503'));
  });

  it('escrita com paciente vira audit_log (entidade tarefas) com o paciente; sem paciente, com patient_id nulo; notas sem gatilho de auditoria', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const [com] = await em(T.ctx, novaTarefa(T, { paciente: p }));
    const [sem] = await em(T.ctx, novaTarefa(T));
    await em(T.ctx, sql`update tarefas set titulo = 'Outro título' where id = ${com.id}`);
    const { rows } = await owner.pool.query(
      `select acao, entidade_id, patient_id, actor_user_id from audit_log where tenant_id = $1 and entidade = 'tarefas' order by criado_em`,
      [T.tenantId],
    );
    expect(rows).toEqual([
      { acao: 'criar', entidade_id: com.id, patient_id: p, actor_user_id: T.nutriId },
      { acao: 'criar', entidade_id: sem.id, patient_id: null, actor_user_id: T.nutriId },
      { acao: 'alterar', entidade_id: com.id, patient_id: p, actor_user_id: T.nutriId },
    ]);
    const gatilhos = await owner.pool.query(
      `select tgrelid::regclass::text as t from pg_trigger where tgname = 'audit_row_change' and tgrelid in ('tarefas'::regclass, 'notas'::regclass)`,
    );
    expect(gatilhos.rows).toEqual([{ t: 'tarefas' }]);
    const contar = async () => (await owner.pool.query(`select count(*)::int as n from audit_log where tenant_id = $1`, [T.tenantId])).rows[0].n;
    const antes = await contar();
    const [nota] = await em(T.ctx, novaNota(T));
    await em(T.ctx, sql`update notas set texto = 'Outro texto' where id = ${nota.id}`);
    expect(await contar()).toBe(antes);
  });

  it('TRUNCATE → 42501 de permissão (REVOKE TRUNCATE de nutri_app_role)', async () => {
    const T = await novoTenant(app.db);
    for (const t of ['tarefas', 'notas']) {
      await expect(em(T.ctx, sql`truncate ${sql.identifier(t)}`), t).rejects.toSatisfy(permissaoNegada);
      await expect(em(worker(T), sql`truncate ${sql.identifier(t)}`), t).rejects.toSatisfy(permissaoNegada);
    }
  });
});
