import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import { withTenant } from '@/db/tenant';
import { openSecret } from '@/lib/crypto';
import { enderecosGoogle } from './constantes';
import { accessToken, finalidadeDoRefresh, gravarConexaoComToken, lerTokenParaRevogar } from './token';

/**
 * Plano 29 (RN-621, TN-D44, TN-D85, CS-602): a gravação da conexão sob trava, o selo por tenant e a renovação do token fora
 * de transação. Contra o banco de verdade (RLS e gatilhos).
 */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

const enderecos = enderecosGoogle();
const dados = (T: { tenantId: string; nutriId: string }, o: { email?: string; token?: string; cal?: string } = {}) => ({
  tenantId: T.tenantId,
  userId: T.nutriId,
  email: o.email ?? 'debby@gmail.com',
  refreshToken: o.token ?? 'refresh-1',
  calendarioId: o.cal ?? 'cal-1@group.calendar.google.com',
});
const gravar = (T: Awaited<ReturnType<typeof novoTenant>>, o?: Parameters<typeof dados>[1]) => withTenant(T.ctx, (tx) => gravarConexaoComToken(tx, dados(T, o)), app.db);
const worker = (T: { tenantId: string }) => ({ tenantId: T.tenantId, role: 'worker' as const });
const estadoPelaNutri = (T: Awaited<ReturnType<typeof novoTenant>>, estado: string) =>
  withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = ${estado} where tenant_id = ${T.tenantId}`), app.db);
const linha = async (T: { tenantId: string }) =>
  (await withTenant(worker(T), (tx) => tx.execute(sql`select * from google_agenda_conexoes where tenant_id = ${T.tenantId}`), app.db)).rows[0] as Record<string, unknown> | undefined;

describe('gravarConexaoComToken (RN-621)', () => {
  it('sem linha → conectado, com o refresh token selado na finalidade do tenant (outra finalidade não abre)', async () => {
    const T = await novoTenant(app.db);
    const r = await gravar(T);
    expect(r).toEqual({ resultado: 'conectado', outraConta: false });
    const l = (await linha(T))!;
    expect(l.estado).toBe('ativa');
    expect(String(l.refresh_token_selado)).not.toContain('refresh-1');
    expect(openSecret(String(l.refresh_token_selado), finalidadeDoRefresh(T.tenantId))).toBe('refresh-1');
    expect(() => openSecret(String(l.refresh_token_selado), finalidadeDoRefresh('outro-tenant'))).toThrow();
    expect(await withTenant(T.ctx, (tx) => lerTokenParaRevogar(tx, T.tenantId), app.db)).toBe('refresh-1');
  });

  it('ativa → conta; desconectando → ocupado; nenhum dos dois mexe na linha', async () => {
    const T = await novoTenant(app.db);
    await gravar(T);
    expect(await gravar(T, { token: 'refresh-2' })).toEqual({ resultado: 'conta', outraConta: false });
    await estadoPelaNutri(T, 'desconectando');
    expect(await gravar(T, { token: 'refresh-3' })).toEqual({ resultado: 'ocupado', outraConta: false });
    const l = (await linha(T))!;
    expect(l.estado).toBe('desconectando');
    expect(openSecret(String(l.refresh_token_selado), finalidadeDoRefresh(T.tenantId))).toBe('refresh-1');
  });

  it('reconectar → conectado com o token novo; com outro e-mail devolve outraConta, desliga o nome e registra no histórico', async () => {
    const T = await novoTenant(app.db);
    await gravar(T);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set enviar_nome = true where tenant_id = ${T.tenantId}`), app.db);
    await withTenant(worker(T), (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'reconectar', motivo = 'token_revogado' where tenant_id = ${T.tenantId}`), app.db);
    expect(await gravar(T, { token: 'refresh-novo', email: 'outra@gmail.com', cal: 'cal-2@group.calendar.google.com' })).toEqual({ resultado: 'conectado', outraConta: true });
    const l = (await linha(T))!;
    expect(l).toMatchObject({ estado: 'ativa', motivo: null, enviar_nome: false, google_email: 'outra@gmail.com', calendario_id: 'cal-2@group.calendar.google.com' });
    expect(openSecret(String(l.refresh_token_selado), finalidadeDoRefresh(T.tenantId))).toBe('refresh-novo');
    const hist = await withTenant(T.ctx, (tx) => tx.execute(sql`select entidade_id from audit_log where entidade = 'google_agenda' and tenant_id = ${T.tenantId}`), app.db);
    expect(hist.rows.map((x) => (x as { entidade_id: string }).entidade_id)).toContain('enviar_nome:desligado:outra-conta');
  });

  it('reconectar com a mesma conta mantém o nome ligado', async () => {
    const T = await novoTenant(app.db);
    await gravar(T);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set enviar_nome = true where tenant_id = ${T.tenantId}`), app.db);
    await withTenant(worker(T), (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'reconectar', motivo = 'agenda_apagada' where tenant_id = ${T.tenantId}`), app.db);
    expect(await gravar(T, { token: 'refresh-9' })).toEqual({ resultado: 'conectado', outraConta: false });
    expect((await linha(T))!.enviar_nome).toBe(true);
  });

  it('dois retornos ao mesmo tempo: um conecta e o outro recebe conta (nunca duas linhas, nunca erro)', async () => {
    const T = await novoTenant(app.db);
    const r = await Promise.all([gravar(T, { token: 'a' }), gravar(T, { token: 'b' })]);
    expect(r.map((x) => x.resultado).sort()).toEqual(['conectado', 'conta']);
    const n = await withTenant(worker(T), (tx) => tx.execute(sql`select count(*)::int as n from google_agenda_conexoes where tenant_id = ${T.tenantId}`), app.db);
    expect((n.rows[0] as { n: number }).n).toBe(1);
  });
});

describe('accessToken (TN-D85)', () => {
  const cred = { enderecos, clientId: 'id', clientSecret: 'seg' };

  it('renova pelo refresh token aberto com a finalidade do tenant, e a conexão do banco já voltou ao pool durante o fetch', async () => {
    const T = await novoTenant(app.db);
    await gravar(T, { token: 'refresh-abc' });
    let emUso = -1;
    let corpo = '';
    const fetchFalso = (async (_u: unknown, init?: RequestInit) => {
      emUso = app.pool.totalCount - app.pool.idleCount;
      corpo = String(init?.body);
      return Response.json({ access_token: 'acc-novo' });
    }) as unknown as typeof fetch;
    expect(await accessToken(app.db, T.tenantId, { ...cred, fetch: fetchFalso })).toEqual({ token: 'acc-novo' });
    expect(emUso).toBe(0);
    const p = new URLSearchParams(corpo);
    expect(p.get('refresh_token')).toBe('refresh-abc');
    expect(p.get('grant_type')).toBe('refresh_token');
  });

  it('invalid_grant → token_revogado; outras falhas, rede e conexão ausente → erro_google', async () => {
    const T = await novoTenant(app.db);
    expect(await accessToken(app.db, T.tenantId, { ...cred, fetch: (async () => Response.json({ access_token: 'x' })) as unknown as typeof fetch })).toEqual({ erro: 'erro_google' });
    await gravar(T);
    const com = (j: unknown, status: number) => (async () => Response.json(j, { status })) as unknown as typeof fetch;
    expect(await accessToken(app.db, T.tenantId, { ...cred, fetch: com({ error: 'invalid_grant' }, 400) })).toEqual({ erro: 'token_revogado' });
    expect(await accessToken(app.db, T.tenantId, { ...cred, fetch: com({ error: 'invalid_client' }, 401) })).toEqual({ erro: 'erro_google' });
    expect(await accessToken(app.db, T.tenantId, { ...cred, fetch: com({}, 503) })).toEqual({ erro: 'erro_google' });
    expect(await accessToken(app.db, T.tenantId, { ...cred, fetch: (async () => { throw new Error('rede'); }) as unknown as typeof fetch })).toEqual({ erro: 'erro_google' });
  });
});
