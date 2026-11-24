import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { withConta, withTenant, type TenantContext } from '@/db/tenant';

/**
 * Plano 29 (spec §9.3): `formularios_impressao` e o tipo `formulario_pdf` de `stored_files` no banco — RLS (staff_only),
 * CHECKs, FKs (`NO ACTION`), o índice único `NULLS NOT DISTINCT`, REVOKE e o gatilho formularios_impressao_regras (ordem
 * tenant → papel → regras, TN-D39). Tudo por SQL cru, sem o módulo (T6 em diante).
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
const paciente = (T: TenantDeTeste, p: string): TenantContext => ({ tenantId: T.tenantId, role: 'paciente', patientId: p, actorUserId: randomUUID() });

const erro = (e: unknown) => {
  const x = e as { code?: string; cause?: { code?: string; message?: string }; message?: string };
  return { code: x.code ?? x.cause?.code, message: x.cause?.message ?? x.message ?? '' };
};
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

const modelo = async (T: TenantDeTeste) =>
  (await em(T.ctx, sql`insert into anamnesis_templates (tenant_id, nome, schema) values (${T.tenantId}, 'Primeira consulta', '{"perguntas":[]}') returning id`))[0]
    .id as string;
const pedir = (T: TenantDeTeste, o: { tipo?: string; modelo?: string | null; chave?: string } = {}) =>
  sql`insert into formularios_impressao (tenant_id, tipo, modelo_id, chave, status, pedido_em, pedido_por)
      values (${T.tenantId}, ${o.tipo ?? 'avaliacao_fisica'}, ${o.modelo ?? null}, ${o.chave ?? 'chave-1'}, 'pendente', now(), ${T.nutriId})
      returning *`;
const pdf = async (T: TenantDeTeste, tenantDoCaminho = T.tenantId) => {
  const caminho = `${tenantDoCaminho}/formulario_pdf/${randomUUID()}.pdf`;
  await em(worker(T), sql`insert into stored_files (tenant_id, tipo, caminho, bytes, mime) values (${T.tenantId}, 'formulario_pdf', ${caminho}, 10, 'application/pdf')`);
  return caminho;
};

describe('Plano 29 — formularios_impressao no banco (spec §9.3)', () => {
  it('nutri pede e lê; worker lê; paciente, publico e conta não leem nem gravam (staff_only, publico_negado)', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    await em(T.ctx, pedir(T));
    expect(await em(T.ctx, sql`select 1 from formularios_impressao`)).toHaveLength(1);
    expect(await em(worker(T), sql`select 1 from formularios_impressao`)).toHaveLength(1);
    expect(await em(paciente(T, p), sql`select 1 from formularios_impressao`)).toEqual([]);
    expect(await em(publico(T), sql`select 1 from formularios_impressao`)).toEqual([]);
    expect((await withConta(randomUUID(), (tx) => tx.execute(sql`select 1 from formularios_impressao`), app.db)).rows).toEqual([]);
    const m = await modelo(T);
    await expect(em(paciente(T, p), pedir(T, { tipo: 'anamnese', modelo: m }))).rejects.toSatisfy(rlsDe('formularios_impressao'));
    await expect(em(publico(T), pedir(T, { tipo: 'anamnese', modelo: m }))).rejects.toSatisfy(rlsDe('formularios_impressao'));
    await expect(withConta(randomUUID(), (tx) => tx.execute(pedir(T, { tipo: 'anamnese', modelo: m })), app.db)).rejects.toSatisfy(rlsDe('formularios_impressao'));
  });

  it('worker leva a pronto com pdf_path de stored_files do próprio consultório', async () => {
    const T = await novoTenant(app.db);
    const [f] = await em(T.ctx, pedir(T));
    const caminho = await pdf(T);
    const [pronto] = await em(worker(T), sql`update formularios_impressao set status = 'pronto', pdf_path = ${caminho}, gerado_em = now() where id = ${f.id} returning status, pdf_path`);
    expect(pronto).toEqual({ status: 'pronto', pdf_path: caminho });
  });

  it('CHECKs: caminho de outro consultório, pronto sem PDF, anamnese sem modelo e avaliação física com modelo → 23514', async () => {
    const T = await novoTenant(app.db);
    const outro = await novoTenant(app.db);
    const [f] = await em(T.ctx, pedir(T));
    // o caminho com o tenant de outro consultório (o arquivo existe em stored_files, gravado pelo dono)
    const alheio = `${outro.tenantId}/formulario_pdf/${randomUUID()}.pdf`;
    await owner.pool.query(`insert into stored_files (tenant_id, tipo, caminho, bytes, mime) values ($1, 'formulario_pdf', $2, 10, 'application/pdf')`, [T.tenantId, alheio]);
    await expect(em(worker(T), sql`update formularios_impressao set status = 'pronto', pdf_path = ${alheio}, gerado_em = now() where id = ${f.id}`)).rejects.toSatisfy(
      comCodigo('23514'),
    );
    await expect(em(worker(T), sql`update formularios_impressao set status = 'pronto', gerado_em = now() where id = ${f.id}`)).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, pedir(T, { tipo: 'anamnese' }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, pedir(T, { tipo: 'questionario' }))).rejects.toSatisfy(comCodigo('23514'));
    const m = await modelo(T);
    await expect(em(T.ctx, pedir(T, { tipo: 'avaliacao_fisica', modelo: m }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(T.ctx, pedir(T, { tipo: 'outro', modelo: m }))).rejects.toSatisfy(comCodigo('23514'));
  });

  it('uma linha por (consultório, tipo, modelo): a segunda avaliação física → 23505 (NULLS NOT DISTINCT); anamnese e questionário com o mesmo modelo passam', async () => {
    const T = await novoTenant(app.db);
    await em(T.ctx, pedir(T));
    await expect(em(T.ctx, pedir(T, { chave: 'chave-2' }))).rejects.toSatisfy(comCodigo('23505'));
    const m = await modelo(T);
    await expect(em(T.ctx, pedir(T, { tipo: 'anamnese', modelo: m }))).resolves.toHaveLength(1);
    await expect(em(T.ctx, pedir(T, { tipo: 'questionario', modelo: m }))).resolves.toHaveLength(1);
    await expect(em(T.ctx, pedir(T, { tipo: 'anamnese', modelo: m }))).rejects.toSatisfy(comCodigo('23505'));
    // outro consultório tem a própria avaliação física
    const outro = await novoTenant(app.db);
    await expect(em(outro.ctx, pedir(outro))).resolves.toHaveLength(1);
  });

  it('FKs NO ACTION: modelo de outro consultório → 23503; apagar o stored_files apontado → 23503', async () => {
    const T = await novoTenant(app.db);
    const outro = await novoTenant(app.db);
    const deOutro = await modelo(outro);
    await expect(
      owner.pool.query(`insert into formularios_impressao (tenant_id, tipo, modelo_id, chave, pedido_por) values ($1, 'anamnese', $2, 'x', $3)`, [
        T.tenantId,
        deOutro,
        T.nutriId,
      ]),
    ).rejects.toSatisfy(comCodigo('23503'));
    const [f] = await em(T.ctx, pedir(T));
    const caminho = await pdf(T);
    await em(worker(T), sql`update formularios_impressao set status = 'pronto', pdf_path = ${caminho}, gerado_em = now() where id = ${f.id}`);
    await expect(em(worker(T), sql`delete from stored_files where caminho = ${caminho}`)).rejects.toSatisfy(comCodigo('23503'));
    const m = await modelo(T);
    await em(T.ctx, pedir(T, { tipo: 'anamnese', modelo: m }));
    await expect(em(T.ctx, sql`delete from anamnesis_templates where id = ${m}`)).rejects.toSatisfy(comCodigo('23503'));
  });

  it('stored_files aceita formulario_pdf sem dono e recusa com patient_id (CHECK stored_files_dono)', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    await expect(pdf(T)).resolves.toMatch(/\/formulario_pdf\//);
    await expect(
      em(
        worker(T),
        sql`insert into stored_files (tenant_id, patient_id, tipo, caminho, bytes, mime) values (${T.tenantId}, ${p}, 'formulario_pdf', ${`${T.tenantId}/formulario_pdf/${randomUUID()}.pdf`}, 10, 'application/pdf')`,
      ),
    ).rejects.toSatisfy(comCodigo('23514'));
  });

  it('TRUNCATE → 42501 de permissão (REVOKE TRUNCATE de nutri_app_role)', async () => {
    const T = await novoTenant(app.db);
    await expect(em(T.ctx, sql`truncate formularios_impressao`)).rejects.toSatisfy(permissaoNegada);
    await expect(em(worker(T), sql`truncate formularios_impressao`)).rejects.toSatisfy(permissaoNegada);
  });
});

describe('Plano 29 — gatilho formularios_impressao_regras (spec §9.3, RN-622, RN-623, TN-D39)', () => {
  it('nutri grava só pendente, com pedido_por = a própria usuária e pedido_em do relógio do banco (o valor mandado é trocado)', async () => {
    const T = await novoTenant(app.db);
    const antes = Date.now();
    const [f] = await em(
      T.ctx,
      sql`insert into formularios_impressao (tenant_id, tipo, chave, status, pedido_em, pedido_por) values (${T.tenantId}, 'avaliacao_fisica', 'c', 'pendente', '2001-01-01', ${randomUUID()}) returning *`,
    );
    expect(f.pedido_por).toBe(T.nutriId);
    expect(new Date(f.pedido_em as string).getTime()).toBeGreaterThanOrEqual(antes - 5_000);
    // novo pedido (chave nova) por outra usuária: pedido_por e pedido_em renovados
    const outra: TenantContext = { ...T.ctx, actorUserId: randomUUID() };
    const [u] = await em(outra, sql`update formularios_impressao set chave = 'c2', pedido_em = '2001-01-01', pedido_por = ${randomUUID()} where id = ${f.id} returning pedido_por, pedido_em`);
    expect(u.pedido_por).toBe(outra.actorUserId);
    expect(new Date(u.pedido_em as string).getTime()).toBeGreaterThanOrEqual(new Date(f.pedido_em as string).getTime());
  });

  it('nutri gravando pdf_path, pronto, falhou ou sem_cota → 42501, no INSERT e no UPDATE', async () => {
    const T = await novoTenant(app.db);
    for (const status of ['pronto', 'falhou', 'sem_cota']) {
      await expect(em(T.ctx, sql`insert into formularios_impressao (tenant_id, tipo, chave, status) values (${T.tenantId}, 'avaliacao_fisica', 'c', ${status})`), status).rejects.toSatisfy(doGatilho);
    }
    const caminho = await pdf(T);
    await expect(em(T.ctx, sql`insert into formularios_impressao (tenant_id, tipo, chave, pdf_path) values (${T.tenantId}, 'avaliacao_fisica', 'c', ${caminho})`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`insert into formularios_impressao (tenant_id, tipo, chave, gerado_em) values (${T.tenantId}, 'avaliacao_fisica', 'c', now())`)).rejects.toSatisfy(doGatilho);
    const [f] = await em(T.ctx, pedir(T));
    for (const set of [sql`status = 'pronto', pdf_path = ${caminho}, gerado_em = now()`, sql`status = 'falhou'`, sql`status = 'sem_cota'`, sql`pdf_path = ${caminho}`, sql`gerado_em = now()`]) {
      await expect(em(T.ctx, sql`update formularios_impressao set ${set} where id = ${f.id}`)).rejects.toSatisfy(doGatilho);
    }
    // o pronto do worker continua: a nutricionista não mexe no PDF, só pede de novo (pendente, chave nova)
    await em(worker(T), sql`update formularios_impressao set status = 'pronto', pdf_path = ${caminho}, gerado_em = now() where id = ${f.id}`);
    await expect(em(T.ctx, sql`update formularios_impressao set chave = 'c2' where id = ${f.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`update formularios_impressao set pdf_path = null, status = 'pendente' where id = ${f.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`update formularios_impressao set status = 'pendente', chave = 'c2' where id = ${f.id} returning status, pdf_path`)).resolves.toEqual([
      { status: 'pendente', pdf_path: caminho },
    ]);
  });

  it('tipo e modelo_id fixos no UPDATE (42501, para nutri e worker); tenant_id para outro consultório → RLS', async () => {
    const T = await novoTenant(app.db);
    const outro = await novoTenant(app.db);
    const m1 = await modelo(T);
    const m2 = await modelo(T);
    const [f] = await em(T.ctx, pedir(T, { tipo: 'anamnese', modelo: m1 }));
    for (const ctx of [T.ctx, worker(T)]) {
      await expect(em(ctx, sql`update formularios_impressao set modelo_id = ${m2} where id = ${f.id}`)).rejects.toSatisfy(doGatilho);
      await expect(em(ctx, sql`update formularios_impressao set tipo = 'questionario' where id = ${f.id}`)).rejects.toSatisfy(doGatilho);
      await expect(em(ctx, sql`update formularios_impressao set tenant_id = ${outro.tenantId} where id = ${f.id}`)).rejects.toSatisfy(rlsDe('formularios_impressao'));
    }
  });

  it('worker não cria pedido e só leva o pedido adiante (status, pdf_path, gerado_em): chave, pedido_por e pedido_em → 42501', async () => {
    const T = await novoTenant(app.db);
    await expect(em(worker(T), pedir(T))).rejects.toSatisfy(doGatilho);
    const [f] = await em(T.ctx, pedir(T));
    await expect(em(worker(T), sql`update formularios_impressao set chave = 'outra' where id = ${f.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(worker(T), sql`update formularios_impressao set pedido_por = ${randomUUID()} where id = ${f.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(worker(T), sql`update formularios_impressao set pedido_em = now() - interval '1 hour' where id = ${f.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(worker(T), sql`update formularios_impressao set status = 'falhou' where id = ${f.id} returning status`)).resolves.toEqual([{ status: 'falhou' }]);
    await expect(em(worker(T), sql`update formularios_impressao set status = 'sem_cota' where id = ${f.id} returning status`)).resolves.toEqual([{ status: 'sem_cota' }]);
  });

  it('UPDATE sem mudança passa no nutri e no worker, inclusive numa linha pronto', async () => {
    const T = await novoTenant(app.db);
    const [f] = await em(T.ctx, pedir(T));
    const caminho = await pdf(T);
    await em(worker(T), sql`update formularios_impressao set status = 'pronto', pdf_path = ${caminho}, gerado_em = now() where id = ${f.id}`);
    for (const ctx of [T.ctx, worker(T)]) {
      await expect(em(ctx, sql`update formularios_impressao set tenant_id = tenant_id returning id`)).resolves.toEqual([{ id: f.id }]);
    }
  });

  it('ordem tenant → papel (TN-D39): nutri de B com o tenant de A e paciente → "row-level security"', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, A.ctx)).id;
    await expect(em(B.ctx, pedir(A))).rejects.toSatisfy(rlsDe('formularios_impressao'));
    await expect(em(paciente(A, p), pedir(A))).rejects.toSatisfy(rlsDe('formularios_impressao'));
    // valores que o gatilho recusaria na sessão nutri do próprio tenant: a recusa ainda é da RLS
    await expect(
      em(B.ctx, sql`insert into formularios_impressao (tenant_id, tipo, chave, status) values (${A.tenantId}, 'avaliacao_fisica', 'c', 'pronto')`),
    ).rejects.toSatisfy(rlsDe('formularios_impressao'));
    await expect(
      em(paciente(A, p), sql`insert into formularios_impressao (tenant_id, tipo, chave, status) values (${A.tenantId}, 'avaliacao_fisica', 'c', 'pronto')`),
    ).rejects.toSatisfy(rlsDe('formularios_impressao'));
  });
});
