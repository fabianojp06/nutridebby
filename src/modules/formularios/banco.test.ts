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
