import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { withTenant } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { enderecosGoogle } from './constantes';
import { desconectarTenant } from './desconectar-job';
import { gravarConexaoComToken } from './token';

/** Plano 29 (RN-620, RN-630, TN-D44): a desconexão com o estado conferido sob trava, contra o banco de verdade. */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});
const enderecos = enderecosGoogle();
const CRED = { clientId: 'id', clientSecret: 'seg' };
const worker = (T: { tenantId: string }) => ({ tenantId: T.tenantId, role: 'worker' as const });

async function desconectando(): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  await withTenant(T.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: T.tenantId, userId: T.nutriId, email: 'debby@gmail.com', refreshToken: 'refresh-abc', calendarioId: 'cal-1@g' }), app.db);
  await withTenant(worker(T), (tx) => tx.execute(sql`insert into google_agenda_eventos (tenant_id, origem, origem_id, calendario_id, google_event_id, conteudo_hash) values (${T.tenantId}, 'bloqueio', gen_random_uuid(), 'cal-1@g', 'ndb1', 'h')`), app.db);
  await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'desconectando' where tenant_id = ${T.tenantId}`), app.db);
  return T;
}
const restos = async (T: { tenantId: string }) => ({
  conexoes: (await withTenant(worker(T), (tx) => tx.execute(sql`select count(*)::int as n from google_agenda_conexoes where tenant_id = ${T.tenantId}`), app.db)).rows[0] as { n: number },
  eventos: (await withTenant(worker(T), (tx) => tx.execute(sql`select count(*)::int as n from google_agenda_eventos where tenant_id = ${T.tenantId}`), app.db)).rows[0] as { n: number },
});

type Chamada = { metodo: string; url: string; corpo: string };
function google(o: { apagar?: number; revogar?: number; token?: Response } = {}) {
  const chamadas: Chamada[] = [];
  const f = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = String(u);
    chamadas.push({ metodo: init?.method ?? 'GET', url, corpo: String(init?.body ?? '') });
    if (url === enderecos.token) return o.token ?? Response.json({ access_token: 'acc' });
    if (url === enderecos.revoke) return new Response(null, { status: o.revogar ?? 200 });
    if ((init?.method ?? 'GET') === 'DELETE') return new Response(null, { status: o.apagar ?? 204 });
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
  return { f, chamadas };
}
const rodar = (T: { tenantId: string }, f: typeof fetch, extra: { ultimaTentativa?: boolean; credenciais?: typeof CRED | null } = {}) =>
  desconectarTenant({ tenantId: T.tenantId }, { db: app.db, fetch: f, enderecos, credenciais: extra.credenciais === undefined ? CRED : extra.credenciais, ultimaTentativa: extra.ultimaTentativa ?? false });

describe('desconectarTenant', () => {
  it('caminho feliz: apaga a agenda, revoga o token (o refresh token em claro, só aqui) e apaga a conexão e os eventos', async () => {
    const T = await desconectando();
    const g = google();
    expect(await rodar(T, g.f)).toBe('apagada');
    const del = g.chamadas.find((c) => c.metodo === 'DELETE')!;
    expect(decodeURIComponent(del.url)).toBe(`${enderecos.api}/calendars/cal-1@g`);
    const rev = g.chamadas.find((c) => c.url === enderecos.revoke)!;
    expect(new URLSearchParams(rev.corpo).get('token')).toBe('refresh-abc');
    expect(g.chamadas.findIndex((c) => c.metodo === 'DELETE')).toBeLessThan(g.chamadas.findIndex((c) => c.url === enderecos.revoke));
    expect(await restos(T)).toEqual({ conexoes: { n: 0 }, eventos: { n: 0 } });
  });

  it('Google fora do ar: tentar_de_novo nas duas primeiras (nada apagado) e apaga na última', async () => {
    const T = await desconectando();
    const fora = google({ apagar: 503 });
    expect(await rodar(T, fora.f)).toBe('tentar_de_novo');
    expect(await rodar(T, fora.f)).toBe('tentar_de_novo');
    expect(await restos(T)).toEqual({ conexoes: { n: 1 }, eventos: { n: 1 } });
    expect(await rodar(T, fora.f, { ultimaTentativa: true })).toBe('apagada');
    expect(await restos(T)).toEqual({ conexoes: { n: 0 }, eventos: { n: 0 } });
  });

  it('a revogação que falha também repete; token já revogado (invalid_grant) não impede a desconexão', async () => {
    const A = await desconectando();
    expect(await rodar(A, google({ revogar: 500 }).f)).toBe('tentar_de_novo');
    const B = await desconectando();
    const g = google({ token: Response.json({ error: 'invalid_grant' }, { status: 400 }) });
    expect(await rodar(B, g.f)).toBe('apagada');
    expect(g.chamadas.some((c) => c.metodo === 'DELETE' || c.url === enderecos.revoke)).toBe(false);
  });

  it('estado diferente de desconectando → nada, sem chamar o Google', async () => {
    const T = await novoTenant(app.db);
    await withTenant(T.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: T.tenantId, userId: T.nutriId, email: 'a@b.co', refreshToken: 'r', calendarioId: 'c' }), app.db);
    const g = google();
    expect(await rodar(T, g.f)).toBe('nada');
    expect(await rodar(await novoTenant(app.db), g.f)).toBe('nada'); // sem conexão
    expect(g.chamadas).toEqual([]);
    expect((await restos(T)).conexoes.n).toBe(1);
  });

  it('intercalação: sair de desconectando é recusado pelo gatilho (42501); uma reconexão no meio não perde a linha nova nem os eventos', async () => {
    const T = await desconectando();
    for (const ctx of [T.ctx, worker(T)]) {
      await expect(withTenant(ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'ativa' where tenant_id = ${T.tenantId}`), app.db)).rejects.toMatchObject({ code: '42501' });
    }
    // no meio do passo 2, a conexão vira outra (dono do banco: o único que consegue) — o DELETE com o calendario_id antigo não a apaga
    const g = google();
    const original = g.f;
    const reconectando = (async (u: string | URL | Request, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'DELETE') await owner.db.execute(sql`update google_agenda_conexoes set estado = 'ativa', calendario_id = 'cal-novo' where tenant_id = ${T.tenantId}`);
      return original(u, init);
    }) as unknown as typeof fetch;
    expect(await rodar(T, reconectando)).toBe('nada');
    expect(await restos(T)).toEqual({ conexoes: { n: 1 }, eventos: { n: 1 } });
  });

  it('o consultório suspenso desconecta assim mesmo (RN-630); sem credenciais, só apaga o que é do banco', async () => {
    const T = await desconectando();
    await owner.db.execute(sql`update tenants set status = 'suspensa' where id = ${T.tenantId}`);
    const g = google();
    expect(await rodar(T, g.f, { credenciais: null })).toBe('apagada');
    expect(g.chamadas).toEqual([]);
    expect(await restos(T)).toEqual({ conexoes: { n: 0 }, eventos: { n: 0 } });
  });

  it('nenhum log com token, e-mail ou código', async () => {
    const T = await desconectando();
    const espioes = [vi.spyOn(logger, 'info'), vi.spyOn(logger, 'warn'), vi.spyOn(logger, 'error')];
    await rodar(T, google({ apagar: 503 }).f);
    await rodar(T, google().f);
    const tudo = JSON.stringify(espioes.flatMap((e) => e.mock.calls));
    expect(tudo).toContain(T.tenantId);
    // O tenantId é um UUID aleatório: pode conter "acc" por acaso e reprovar sem vazamento nenhum.
    expect(tudo.split(T.tenantId).join('')).not.toMatch(/refresh-abc|debby@gmail|acc|cal-1/);
    vi.restoreAllMocks();
  });
});
