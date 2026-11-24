import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql, type SQL } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { withConta, withTenant, type TenantContext } from '@/db/tenant';

/**
 * Plano 29 (spec §9.4, §9.5): `google_agenda_conexoes` e `google_agenda_eventos` no banco — RLS (staff_only), CHECKs, os
 * índices únicos, REVOKE e os gatilhos google_agenda_conexoes_regras e google_agenda_eventos_do_worker (ordem tenant →
 * papel → regras, TN-D39; transições da TN-D44). Tudo por SQL cru, sem o módulo (T8 em diante).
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

type Conexao = { email?: string; selado?: string; calendario?: string; estado?: string; motivo?: string | null; por?: string; enviarNome?: boolean };
const conectar = (T: TenantDeTeste, c: Conexao = {}) =>
  sql`insert into google_agenda_conexoes (tenant_id, conectado_por, google_email, refresh_token_selado, calendario_id, estado, motivo, enviar_nome)
      values (${T.tenantId}, ${c.por ?? T.nutriId}, ${c.email ?? 'debby@gmail.com'}, ${c.selado ?? 'v1.selado'}, ${c.calendario ?? 'cal-1@group.calendar.google.com'},
              ${c.estado ?? 'ativa'}, ${c.motivo ?? null}, ${c.enviarNome ?? false})
      returning *`;
const evento = (T: TenantDeTeste, o: { origem?: string; origemId?: string; hash?: string | null; comNome?: boolean } = {}) =>
  sql`insert into google_agenda_eventos (tenant_id, origem, origem_id, calendario_id, google_event_id, conteudo_hash, com_nome)
      values (${T.tenantId}, ${o.origem ?? 'consulta'}, ${o.origemId ?? randomUUID()}, 'cal-1@group.calendar.google.com', ${`ndc${randomUUID().replaceAll('-', '')}`},
              ${o.hash === undefined ? 'hash-1' : o.hash}, ${o.comNome ?? false})
      returning *`;

describe('Plano 29 — Google Agenda no banco (spec §9.4, §9.5)', () => {
  it('a equipe e o worker leem; paciente, publico e conta não leem nem gravam (staff_only, publico_negado)', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    await em(T.ctx, conectar(T));
    await em(worker(T), evento(T));
    for (const t of ['google_agenda_conexoes', 'google_agenda_eventos']) {
      expect(await em(T.ctx, sql`select 1 from ${sql.identifier(t)}`), t).toHaveLength(1);
      expect(await em(worker(T), sql`select 1 from ${sql.identifier(t)}`), t).toHaveLength(1);
      expect(await em(paciente(T, p), sql`select 1 from ${sql.identifier(t)}`), t).toEqual([]);
      expect(await em(publico(T), sql`select 1 from ${sql.identifier(t)}`), t).toEqual([]);
      expect((await withConta(randomUUID(), (tx) => tx.execute(sql`select 1 from ${sql.identifier(t)}`), app.db)).rows, t).toEqual([]);
    }
    const outro = await novoTenant(app.db);
    for (const ctx of [paciente(outro, (await novoPaciente(app.db, outro.ctx)).id), publico(outro)]) {
      await expect(em(ctx, conectar(outro))).rejects.toSatisfy(rlsDe('google_agenda_conexoes'));
      await expect(em(ctx, evento(outro))).rejects.toSatisfy(rlsDe('google_agenda_eventos'));
    }
    await expect(withConta(randomUUID(), (tx) => tx.execute(conectar(outro)), app.db)).rejects.toSatisfy(rlsDe('google_agenda_conexoes'));
    await expect(withConta(randomUUID(), (tx) => tx.execute(evento(outro)), app.db)).rejects.toSatisfy(rlsDe('google_agenda_eventos'));
  });

  it('CHECKs da conexão: motivo sem reconectar, selo sem v1., e-mail e agenda fora do tamanho, estado desconhecido → 23514', async () => {
    const T = await novoTenant(app.db);
    // pelo dono (sem as regras da sessão): só o CHECK no caminho
    const direto = (c: Conexao) =>
      owner.pool.query(
        `insert into google_agenda_conexoes (tenant_id, conectado_por, google_email, refresh_token_selado, calendario_id, estado, motivo) values ($1, $2, $3, $4, $5, $6, $7)`,
        [T.tenantId, T.nutriId, c.email ?? 'debby@gmail.com', c.selado ?? 'v1.selado', c.calendario ?? 'cal', c.estado ?? 'ativa', c.motivo ?? null],
      );
    await expect(direto({ motivo: 'token_revogado' })).rejects.toSatisfy(comCodigo('23514'));
    await expect(direto({ estado: 'desconectando', motivo: 'agenda_apagada' })).rejects.toSatisfy(comCodigo('23514'));
    await expect(direto({ estado: 'reconectar', motivo: 'outro' })).rejects.toSatisfy(comCodigo('23514'));
    await expect(direto({ selado: 'selado' })).rejects.toSatisfy(comCodigo('23514'));
    await expect(direto({ selado: 'v1-selado' })).rejects.toSatisfy(comCodigo('23514'));
    await expect(direto({ email: 'x'.repeat(321) })).rejects.toSatisfy(comCodigo('23514'));
    await expect(direto({ calendario: 'x'.repeat(301) })).rejects.toSatisfy(comCodigo('23514'));
    await expect(direto({ estado: 'parada' })).rejects.toSatisfy(comCodigo('23514'));
    await expect(direto({ estado: 'reconectar', motivo: 'token_revogado', email: 'x'.repeat(320), calendario: 'x'.repeat(300) })).resolves.toBeTruthy();
  });

  it('uma conexão por consultório: a segunda → 23505', async () => {
    const T = await novoTenant(app.db);
    await em(T.ctx, conectar(T));
    await expect(em(T.ctx, conectar(T, { email: 'outra@gmail.com' }))).rejects.toSatisfy(comCodigo('23505'));
    const outro = await novoTenant(app.db);
    await expect(em(outro.ctx, conectar(outro))).resolves.toHaveLength(1);
  });

  it('eventos: o worker grava (também a intenção, com conteudo_hash nulo) e apaga; uma linha por origem (23505); origem desconhecida → 23514', async () => {
    const T = await novoTenant(app.db);
    const origemId = randomUUID();
    const [intencao] = await em(worker(T), evento(T, { origemId, hash: null, comNome: true }));
    expect(intencao).toMatchObject({ conteudo_hash: null, com_nome: true });
    await expect(em(worker(T), sql`update google_agenda_eventos set conteudo_hash = 'hash-2' where id = ${intencao.id} returning conteudo_hash`)).resolves.toEqual([
      { conteudo_hash: 'hash-2' },
    ]);
    await expect(em(worker(T), evento(T, { origemId }))).rejects.toSatisfy(comCodigo('23505'));
    await expect(em(worker(T), evento(T, { origemId, origem: 'bloqueio' }))).resolves.toHaveLength(1);
    await expect(em(worker(T), evento(T, { origem: 'tarefa' }))).rejects.toSatisfy(comCodigo('23514'));
    await expect(em(worker(T), sql`delete from google_agenda_eventos where id = ${intencao.id}`)).resolves.toBeDefined();
    expect(await em(worker(T), sql`select 1 from google_agenda_eventos where id = ${intencao.id}`)).toEqual([]);
  });

  it('TRUNCATE → 42501 de permissão (REVOKE TRUNCATE de nutri_app_role)', async () => {
    const T = await novoTenant(app.db);
    for (const t of ['google_agenda_conexoes', 'google_agenda_eventos']) {
      await expect(em(T.ctx, sql`truncate ${sql.identifier(t)}`), t).rejects.toSatisfy(permissaoNegada);
      await expect(em(worker(T), sql`truncate ${sql.identifier(t)}`), t).rejects.toSatisfy(permissaoNegada);
    }
  });
});
