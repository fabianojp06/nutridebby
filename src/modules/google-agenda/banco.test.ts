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
/** 42501 do gatilho (mensagem própria), não da RLS nem da permissão. */
const doGatilho = (e: unknown) => {
  const { code, message } = erro(e);
  return code === '42501' && !/row-level security|permission denied/.test(message);
};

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

describe('Plano 29 — gatilho google_agenda_conexoes_regras (spec §9.4, RN-615, RN-619 a RN-621, TN-D44, TN-D82)', () => {
  const ler = async (T: TenantDeTeste) => (await owner.pool.query('select * from google_agenda_conexoes where tenant_id = $1', [T.tenantId])).rows[0] as Row;
  const atualizar = (ctx: TenantContext, set: SQL) => em(ctx, sql`update google_agenda_conexoes set ${set} returning *`);
  const pedirReconectar = (T: TenantDeTeste, motivo = 'token_revogado') => atualizar(worker(T), sql`estado = 'reconectar', motivo = ${motivo}`);
  const reconectar = (ctx: TenantContext, email = 'debby@gmail.com') =>
    atualizar(ctx, sql`estado = 'ativa', refresh_token_selado = 'v1.novo', calendario_id = 'cal-2', google_email = ${email}, motivo = null, falhando_desde = null, conectado_por = ${ctx.actorUserId ?? null}, conectado_em = now()`);

  it('nutri: INSERT ativa em nome da própria usuária passa; com outra usuária ou outro estado → 42501; o nome nasce desligado', async () => {
    const T = await novoTenant(app.db);
    await expect(em(T.ctx, conectar(T, { por: randomUUID() }))).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, conectar(T, { estado: 'reconectar', motivo: 'token_revogado' }))).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, conectar(T, { estado: 'desconectando' }))).rejects.toSatisfy(doGatilho);
    const [c] = await em(T.ctx, conectar(T, { enviarNome: true }));
    expect(c).toMatchObject({ estado: 'ativa', conectado_por: T.nutriId, enviar_nome: false, enviar_nome_alterado_por: null });
  });

  it('nutri liga e desliga o nome: o gatilho grava quem e quando (enviar_nome_alterado_*)', async () => {
    const T = await novoTenant(app.db);
    await em(T.ctx, conectar(T));
    const outra: TenantContext = { ...T.ctx, actorUserId: randomUUID() };
    const [l] = await atualizar(outra, sql`enviar_nome = true, enviar_nome_alterado_por = ${randomUUID()}, enviar_nome_alterado_em = '2001-01-01'`);
    expect(l).toMatchObject({ enviar_nome: true, enviar_nome_alterado_por: outra.actorUserId });
    expect(new Date(l.enviar_nome_alterado_em as string).getFullYear()).toBeGreaterThan(2001);
    const [d] = await atualizar(T.ctx, sql`enviar_nome = false`);
    expect(d).toMatchObject({ enviar_nome: false, enviar_nome_alterado_por: T.nutriId });
    // outra coluna junto com o nome → 42501
    await expect(atualizar(T.ctx, sql`enviar_nome = true, calendario_id = 'cal-x'`)).rejects.toSatisfy(doGatilho);
  });

  it('nutri desconecta a partir de ativa e de reconectar (o motivo sai junto); junto com outra coluna → 42501', async () => {
    const T = await novoTenant(app.db);
    await em(T.ctx, conectar(T));
    await expect(atualizar(T.ctx, sql`estado = 'desconectando', calendario_id = 'cal-x'`)).rejects.toSatisfy(doGatilho);
    await expect(atualizar(T.ctx, sql`estado = 'desconectando'`)).resolves.toMatchObject([{ estado: 'desconectando' }]);
    const U = await novoTenant(app.db);
    await em(U.ctx, conectar(U));
    await pedirReconectar(U);
    await expect(atualizar(U.ctx, sql`estado = 'desconectando'`)).resolves.toMatchObject([{ estado: 'desconectando', motivo: null }]);
  });

  it('reconexão só a partir de reconectar: renova conectado_em e conectado_por, zera motivo e falhando_desde; outra conta desliga o nome, a mesma mantém', async () => {
    const T = await novoTenant(app.db);
    await em(T.ctx, conectar(T));
    await atualizar(T.ctx, sql`enviar_nome = true`);
    // de ativa: recusada
    await expect(reconectar(T.ctx)).rejects.toSatisfy(doGatilho);
    await atualizar(worker(T), sql`falhando_desde = now() - interval '7 hours', ultima_falha_em = now()`);
    await pedirReconectar(T);
    const antes = await ler(T);
    const outra: TenantContext = { ...T.ctx, actorUserId: randomUUID() };
    // a mesma conta: o nome continua ligado; conectado_por é a usuária da sessão mesmo se mandar outra
    const [mesma] = await atualizar(
      outra,
      sql`estado = 'ativa', refresh_token_selado = 'v1.novo', calendario_id = 'cal-2', motivo = null, conectado_por = ${randomUUID()}, conectado_em = '2001-01-01', enviar_nome = false`,
    );
    expect(mesma).toMatchObject({ estado: 'ativa', motivo: null, falhando_desde: null, conectado_por: outra.actorUserId, enviar_nome: true, calendario_id: 'cal-2' });
    expect(new Date(mesma.conectado_em as string).getTime()).toBeGreaterThan(new Date(antes.conectado_em as string).getTime());
    expect(mesma.enviar_nome_alterado_por).toBe(T.nutriId);
    // outra conta: o nome desliga, em nome de quem reconectou (TN-D82)
    await pedirReconectar(T, 'agenda_apagada');
    const [nova] = await reconectar(T.ctx, 'outra@gmail.com');
    expect(nova).toMatchObject({ estado: 'ativa', google_email: 'outra@gmail.com', enviar_nome: false, enviar_nome_alterado_por: T.nutriId, motivo: null });
    // reconexão mexendo numa marca do worker → 42501
    await pedirReconectar(T);
    await expect(atualizar(T.ctx, sql`estado = 'ativa', motivo = null, ultimo_envio_em = now()`)).rejects.toSatisfy(doGatilho);
    // de desconectando: recusada
    await atualizar(T.ctx, sql`estado = 'desconectando'`);
    await expect(reconectar(T.ctx)).rejects.toSatisfy(doGatilho);
    await expect(atualizar(T.ctx, sql`estado = 'reconectar'`)).rejects.toSatisfy(doGatilho);
  });

  it('nutri: DELETE → 42501 (em qualquer estado) e as marcas do worker → 42501', async () => {
    const T = await novoTenant(app.db);
    await em(T.ctx, conectar(T));
    await expect(em(T.ctx, sql`delete from google_agenda_conexoes`)).rejects.toSatisfy(doGatilho);
    await expect(atualizar(T.ctx, sql`ultimo_envio_em = now()`)).rejects.toSatisfy(doGatilho);
    await expect(atualizar(T.ctx, sql`estado = 'reconectar', motivo = 'token_revogado'`)).rejects.toSatisfy(doGatilho);
    await atualizar(T.ctx, sql`estado = 'desconectando'`);
    await expect(em(T.ctx, sql`delete from google_agenda_conexoes`)).rejects.toSatisfy(doGatilho);
  });

  it('worker: ativa → reconectar com motivo e as marcas de saúde passam; reconectar → ativa, outras colunas, INSERT e DELETE fora de desconectando → 42501', async () => {
    const T = await novoTenant(app.db);
    await expect(em(worker(T), conectar(T, { por: randomUUID() }))).rejects.toSatisfy(doGatilho);
    await em(T.ctx, conectar(T));
    await expect(atualizar(worker(T), sql`ultimo_envio_em = now(), falhando_desde = null, ultima_falha_em = now(), aviso_reconectar_em = now()`)).resolves.toHaveLength(1);
    await expect(atualizar(worker(T), sql`refresh_token_selado = 'v1.outro'`)).rejects.toSatisfy(doGatilho);
    await expect(atualizar(worker(T), sql`enviar_nome = true`)).rejects.toSatisfy(doGatilho);
    await expect(atualizar(worker(T), sql`estado = 'desconectando'`)).rejects.toSatisfy(doGatilho);
    await expect(em(worker(T), sql`delete from google_agenda_conexoes`)).rejects.toSatisfy(doGatilho);
    await expect(pedirReconectar(T)).resolves.toMatchObject([{ estado: 'reconectar', motivo: 'token_revogado' }]);
    await expect(atualizar(worker(T), sql`estado = 'ativa', motivo = null`)).rejects.toSatisfy(doGatilho);
    await expect(em(worker(T), sql`delete from google_agenda_conexoes`)).rejects.toSatisfy(doGatilho);
    await atualizar(T.ctx, sql`estado = 'desconectando'`);
    await expect(em(worker(T), sql`delete from google_agenda_conexoes returning id`)).resolves.toHaveLength(1);
  });

  it('UPDATE sem mudança passa no nutri e no worker, em qualquer estado; ordem tenant → papel (TN-D39): B com o tenant de A e paciente → "row-level security"', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    await em(A.ctx, conectar(A));
    for (const ctx of [A.ctx, worker(A)]) await expect(atualizar(ctx, sql`tenant_id = tenant_id`)).resolves.toHaveLength(1);
    await atualizar(A.ctx, sql`estado = 'desconectando'`);
    for (const ctx of [A.ctx, worker(A)]) await expect(atualizar(ctx, sql`tenant_id = tenant_id`)).resolves.toHaveLength(1);
    const p = (await novoPaciente(app.db, B.ctx)).id;
    await expect(em(A.ctx, conectar(B, { por: A.nutriId }))).rejects.toSatisfy(rlsDe('google_agenda_conexoes'));
    // um estado que o gatilho recusaria na sessão nutri do próprio tenant: a recusa ainda é da RLS
    await expect(em(A.ctx, conectar(B, { estado: 'desconectando', por: randomUUID() }))).rejects.toSatisfy(rlsDe('google_agenda_conexoes'));
    await expect(em(paciente(B, p), conectar(B, { estado: 'desconectando' }))).rejects.toSatisfy(rlsDe('google_agenda_conexoes'));
    await em(B.ctx, conectar(B));
    await expect(atualizar(B.ctx, sql`tenant_id = ${A.tenantId}`)).rejects.toSatisfy(rlsDe('google_agenda_conexoes'));
  });
});

describe('Plano 29 — gatilho google_agenda_eventos_do_worker (spec §9.5, TN-D39)', () => {
  it('nutri lê; INSERT, UPDATE com mudança e DELETE → 42501; UPDATE sem mudança passa', async () => {
    const T = await novoTenant(app.db);
    const [e] = await em(worker(T), evento(T, { comNome: true }));
    expect(await em(T.ctx, sql`select com_nome from google_agenda_eventos`)).toEqual([{ com_nome: true }]);
    await expect(em(T.ctx, evento(T))).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`update google_agenda_eventos set conteudo_hash = 'x' where id = ${e.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`delete from google_agenda_eventos where id = ${e.id}`)).rejects.toSatisfy(doGatilho);
    await expect(em(T.ctx, sql`update google_agenda_eventos set tenant_id = tenant_id returning id`)).resolves.toEqual([{ id: e.id }]);
    await expect(em(worker(T), sql`update google_agenda_eventos set tenant_id = tenant_id returning id`)).resolves.toEqual([{ id: e.id }]);
  });

  it('ordem tenant → papel (TN-D39): nutri de B com o tenant de A, paciente e publico → "row-level security"', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, A.ctx)).id;
    await expect(em(B.ctx, evento(A))).rejects.toSatisfy(rlsDe('google_agenda_eventos'));
    await expect(em(paciente(A, p), evento(A))).rejects.toSatisfy(rlsDe('google_agenda_eventos'));
    await expect(em(publico(A), evento(A))).rejects.toSatisfy(rlsDe('google_agenda_eventos'));
    await em(worker(B), evento(B));
    await expect(em(B.ctx, sql`update google_agenda_eventos set tenant_id = ${A.tenantId}`)).rejects.toSatisfy(rlsDe('google_agenda_eventos'));
    await expect(em(worker(B), sql`update google_agenda_eventos set tenant_id = ${A.tenantId}`)).rejects.toSatisfy(rlsDe('google_agenda_eventos'));
  });
});
