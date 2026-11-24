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
/** 42501 do gatilho (mensagem própria), não da RLS nem da permissão. */
const doGatilho = (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && !/row-level security|permission denied/.test(message);
};

const novaTarefa = (T: TenantDeTeste, o: { paciente?: string | null; titulo?: string; detalhes?: string | null; criadaPor?: string } = {}) =>
  sql`insert into tarefas (tenant_id, patient_id, titulo, detalhes, criada_por)
      values (${T.tenantId}, ${o.paciente ?? null}, ${o.titulo ?? 'Ligar para o laboratório'}, ${o.detalhes ?? null}, ${o.criadaPor ?? T.nutriId})
      returning *`;
const novaNota = (T: TenantDeTeste, o: { titulo?: string; texto?: string } = {}) =>
  sql`insert into notas (tenant_id, titulo, texto, criada_por, atualizada_por)
      values (${T.tenantId}, ${o.titulo ?? 'Fornecedores'}, ${o.texto ?? 'Telefone do laboratório'}, ${T.nutriId}, ${T.nutriId})
      returning *`;

const bloquear = (T: TenantDeTeste, p: string) =>
  em(worker(T), sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p}`);
const anonimizar = (T: TenantDeTeste, p: string) =>
  em(worker(T), sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01', anonimizado_em = now() where id = ${p}`);
const ler = async (t: 'tarefas' | 'notas', id: unknown) => (await owner.pool.query(`select * from ${t} where id = $1`, [id])).rows[0] as Row;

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

describe('Plano 29 — gatilho tarefas_regras (spec §9.1, RN-602, RN-604, TN-D39, TN-D72)', () => {
  it('criada_por é a usuária da sessão mesmo se o INSERT mandar outra, e não muda no UPDATE', async () => {
    const T = await novoTenant(app.db);
    const [t] = await em(T.ctx, novaTarefa(T, { criadaPor: randomUUID() }));
    expect(t.criada_por).toBe(T.nutriId);
    const outra: TenantContext = { ...T.ctx, actorUserId: randomUUID() };
    const [u] = await em(outra, sql`update tarefas set titulo = 'Novo', criada_por = ${randomUUID()} where id = ${t.id} returning criada_por`);
    expect(u.criada_por).toBe(T.nutriId);
  });

  it('concluir grava o relógio do banco e a usuária (o valor mandado é ignorado); reabrir anula os dois; mudar outra coluna mantém a conclusão', async () => {
    const T = await novoTenant(app.db);
    const [t] = await em(T.ctx, novaTarefa(T));
    expect(t).toMatchObject({ concluida_em: null, concluida_por: null });
    const antes = Date.now();
    const [c] = await em(T.ctx, sql`update tarefas set concluida_em = '2001-01-01T00:00:00Z', concluida_por = ${randomUUID()} where id = ${t.id} returning concluida_em, concluida_por`);
    expect(c.concluida_por).toBe(T.nutriId);
    expect(new Date(c.concluida_em as string).getTime()).toBeGreaterThanOrEqual(antes - 5_000);
    const concluida = await ler('tarefas', t.id);
    const outra: TenantContext = { ...T.ctx, actorUserId: randomUUID() };
    // outra coluna (e outra data mandada): a conclusão fica a de antes
    await em(outra, sql`update tarefas set titulo = 'Outro', concluida_em = '2002-02-02T00:00:00Z', concluida_por = ${randomUUID()} where id = ${t.id}`);
    expect(await ler('tarefas', t.id)).toMatchObject({ titulo: 'Outro', concluida_em: concluida.concluida_em, concluida_por: T.nutriId });
    const [r] = await em(outra, sql`update tarefas set concluida_em = null where id = ${t.id} returning concluida_em, concluida_por`);
    expect(r).toEqual({ concluida_em: null, concluida_por: null });
    // INSERT já concluída: relógio do banco e a usuária da sessão
    const [n] = await em(T.ctx, sql`insert into tarefas (tenant_id, titulo, criada_por, concluida_em, concluida_por) values (${T.tenantId}, 'x', ${T.nutriId}, '2001-01-01', ${randomUUID()}) returning concluida_em, concluida_por`);
    expect(n.concluida_por).toBe(T.nutriId);
    expect(new Date(n.concluida_em as string).getTime()).toBeGreaterThanOrEqual(antes - 5_000);
  });

  it('paciente bloqueado, anonimizado ou inexistente no próprio tenant → 42501 do gatilho; tirar o paciente passa', async () => {
    const T = await novoTenant(app.db);
    const outro = await novoTenant(app.db);
    const ativo = (await novoPaciente(app.db, T.ctx)).id;
    const bloqueado = (await novoPaciente(app.db, T.ctx)).id;
    const anonimizado = (await novoPaciente(app.db, T.ctx)).id;
    const deOutro = (await novoPaciente(app.db, outro.ctx)).id;
    await bloquear(T, bloqueado);
    await anonimizar(T, anonimizado);
    for (const p of [bloqueado, anonimizado, deOutro, randomUUID()]) {
      await expect(em(T.ctx, novaTarefa(T, { paciente: p }))).rejects.toSatisfy(doGatilho);
    }
    const [t] = await em(T.ctx, novaTarefa(T, { paciente: ativo }));
    for (const p of [bloqueado, anonimizado, deOutro, randomUUID()]) {
      await expect(em(T.ctx, sql`update tarefas set patient_id = ${p} where id = ${t.id}`)).rejects.toSatisfy(doGatilho);
    }
    await expect(em(T.ctx, sql`update tarefas set patient_id = null where id = ${t.id} returning patient_id`)).resolves.toEqual([{ patient_id: null }]);
  });

  it('worker: INSERT e UPDATE → 42501; DELETE passa, também de titular bloqueado e anonimizado (RN-612)', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const q = (await novoPaciente(app.db, T.ctx)).id;
    await expect(em(worker(T), novaTarefa(T))).rejects.toSatisfy(doGatilho);
    const [livre] = await em(T.ctx, novaTarefa(T));
    const [dep] = await em(T.ctx, novaTarefa(T, { paciente: p }));
    const [daq] = await em(T.ctx, novaTarefa(T, { paciente: q }));
    await expect(em(worker(T), sql`update tarefas set titulo = 'x' where id = ${livre.id}`)).rejects.toSatisfy(doGatilho);
    await bloquear(T, p);
    await anonimizar(T, q);
    for (const t of [livre, dep, daq]) {
      await expect(em(worker(T), sql`delete from tarefas where id = ${t.id} returning id`)).resolves.toEqual([{ id: t.id }]);
    }
  });

  it('nutri: concluir, mudar o título, tirar o paciente e excluir tarefa de titular bloqueado ou anonimizado → 42501 (TN-D72)', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const q = (await novoPaciente(app.db, T.ctx)).id;
    const [tp] = await em(T.ctx, novaTarefa(T, { paciente: p }));
    const [tq] = await em(T.ctx, novaTarefa(T, { paciente: q }));
    await bloquear(T, p);
    await anonimizar(T, q);
    for (const t of [tp, tq]) {
      await expect(em(T.ctx, sql`update tarefas set concluida_em = now() where id = ${t.id}`)).rejects.toSatisfy(doGatilho);
      await expect(em(T.ctx, sql`update tarefas set titulo = 'Outro' where id = ${t.id}`)).rejects.toSatisfy(doGatilho);
      await expect(em(T.ctx, sql`update tarefas set patient_id = null where id = ${t.id}`)).rejects.toSatisfy(doGatilho);
      await expect(em(T.ctx, sql`delete from tarefas where id = ${t.id}`)).rejects.toSatisfy(doGatilho);
    }
    // a de titular ativo e a sem paciente seguem livres
    const [livre] = await em(T.ctx, novaTarefa(T));
    await expect(em(T.ctx, sql`delete from tarefas where id = ${livre.id} returning id`)).resolves.toEqual([{ id: livre.id }]);
  });

  it('ordem tenant → papel (TN-D39): nutri de B com o tenant e o paciente de A, e a paciente P2 com a tarefa de P1 → "row-level security"', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const p1 = (await novoPaciente(app.db, A.ctx)).id;
    const p2 = (await novoPaciente(app.db, A.ctx)).id;
    await expect(em(B.ctx, novaTarefa(A, { paciente: p1 }))).rejects.toSatisfy(rlsDe('tarefas'));
    await expect(em(paciente(A, p2), novaTarefa(A, { paciente: p1 }))).rejects.toSatisfy(rlsDe('tarefas'));
    await expect(em(paciente(A, p2), novaTarefa(A, { paciente: p2 }))).rejects.toSatisfy(rlsDe('tarefas'));
    // mover a própria linha para outro tenant: a RLS recusa (sem 42501 próprio do gatilho)
    const [t] = await em(B.ctx, novaTarefa(B));
    await expect(em(B.ctx, sql`update tarefas set tenant_id = ${A.tenantId} where id = ${t.id}`)).rejects.toSatisfy(rlsDe('tarefas'));
  });

  it('UPDATE sem mudança (set tenant_id = tenant_id) passa no nutri e no worker, também com o titular bloqueado', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    await em(T.ctx, novaTarefa(T, { paciente: p }));
    await em(T.ctx, novaTarefa(T));
    await bloquear(T, p);
    for (const ctx of [T.ctx, worker(T)]) {
      expect(await em(ctx, sql`update tarefas set tenant_id = tenant_id returning id`)).toHaveLength(2);
    }
  });

  it('nutri: id e created_at fixos → 42501 do gatilho, também junto com outra coluna; a linha fica intacta (revisão da T1)', async () => {
    const T = await novoTenant(app.db);
    const [t] = await em(T.ctx, novaTarefa(T));
    const antes = await ler('tarefas', t.id);
    await expect(em(T.ctx, sql`update tarefas set id = ${randomUUID()} where id = ${t.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`update tarefas set created_at = created_at - interval '1 day' where id = ${t.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`update tarefas set titulo = 'Outro', created_at = now() + interval '1 day' where id = ${t.id}`)).rejects.toSatisfy(doGatilho);
    expect(await ler('tarefas', t.id)).toEqual(antes);
  });
});

describe('Plano 29 — gatilho notas_regras (spec §9.2, RN-610, TN-D39)', () => {
  it('autoria pela sessão: criada_por e atualizada_por no INSERT; atualizada_por muda no UPDATE com mudança, criada_por fica', async () => {
    const T = await novoTenant(app.db);
    const [n] = await em(T.ctx, sql`insert into notas (tenant_id, titulo, texto, criada_por, atualizada_por) values (${T.tenantId}, 'a', 'b', ${randomUUID()}, ${randomUUID()}) returning *`);
    expect(n).toMatchObject({ criada_por: T.nutriId, atualizada_por: T.nutriId });
    const outra: TenantContext = { ...T.ctx, actorUserId: randomUUID() };
    const [u] = await em(outra, sql`update notas set texto = 'c', criada_por = ${randomUUID()} where id = ${n.id} returning criada_por, atualizada_por`);
    expect(u).toEqual({ criada_por: T.nutriId, atualizada_por: outra.actorUserId });
  });

  it('UPDATE sem mudança passa e não troca atualizada_por', async () => {
    const T = await novoTenant(app.db);
    const [n] = await em(T.ctx, novaNota(T));
    const outra: TenantContext = { ...T.ctx, actorUserId: randomUUID() };
    await expect(em(outra, sql`update notas set tenant_id = tenant_id returning atualizada_por`)).resolves.toEqual([{ atualizada_por: T.nutriId }]);
    await expect(em(worker(T), sql`update notas set tenant_id = tenant_id where id = ${n.id} returning id`)).resolves.toEqual([{ id: n.id }]);
  });

  it('worker: INSERT e UPDATE com mudança → 42501; DELETE da equipe passa', async () => {
    const T = await novoTenant(app.db);
    await expect(em(worker(T), novaNota(T))).rejects.toSatisfy(doGatilho);
    const [n] = await em(T.ctx, novaNota(T));
    await expect(em(worker(T), sql`update notas set texto = 'x' where id = ${n.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`delete from notas where id = ${n.id} returning id`)).resolves.toEqual([{ id: n.id }]);
  });

  it('ordem tenant → papel (TN-D39): nutri de B com o tenant de A e paciente → "row-level security"', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, A.ctx)).id;
    await expect(em(B.ctx, novaNota(A))).rejects.toSatisfy(rlsDe('notas'));
    await expect(em(paciente(A, p), novaNota(A))).rejects.toSatisfy(rlsDe('notas'));
    const [n] = await em(B.ctx, novaNota(B));
    await expect(em(B.ctx, sql`update notas set tenant_id = ${A.tenantId} where id = ${n.id}`)).rejects.toSatisfy(rlsDe('notas'));
  });

  it('nutri: id e created_at fixos → 42501 do gatilho, também junto com outra coluna; a linha fica intacta (revisão da T1)', async () => {
    const T = await novoTenant(app.db);
    const [n] = await em(T.ctx, novaNota(T));
    const antes = await ler('notas', n.id);
    await expect(em(T.ctx, sql`update notas set id = ${randomUUID()} where id = ${n.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`update notas set created_at = created_at - interval '1 day' where id = ${n.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`update notas set texto = 'Outro', created_at = now() + interval '1 day' where id = ${n.id}`)).rejects.toSatisfy(doGatilho);
    expect(await ler('notas', n.id)).toEqual(antes);
  });
});
