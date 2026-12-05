import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { closeDb, getDb } from '@/db/client';
import { withTenant } from '@/db/tenant';
import { getAuth } from '@/lib/auth';
import { enderecosGoogle } from '@/modules/google-agenda/constantes';
import { iniciarConexao } from '@/modules/google-agenda/oauth';
import { gravarConexaoComToken } from '@/modules/google-agenda/token';
import { nutriComDpa } from '../../../../../../test/nutri';
import { GET as conectar } from '../conectar/route';
import { GET as situacao } from '../situacao/route';
import { GET as retorno } from './route';

vi.hoisted(() => {
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'cliente-de-teste.apps.googleusercontent.com';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'segredo-de-teste';
});
vi.mock('server-only', () => ({}));

const db = getDb();
const auth = getAuth();
afterAll(() => closeDb());

const enderecos = enderecosGoogle();
const URL_RETORNO = 'http://localhost:3000/api/painel/google-agenda/retorno';
type Chamada = { metodo: string; url: string };
let chamadas: Chamada[];
let aoCriarAgenda: (() => Promise<void>) | undefined;

/** O Google falso: troca de código, agenda e eventos em memória; só registra o que foi chamado. */
function googleFalso() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (u: string | URL | Request, init?: RequestInit) => {
      const url = String(u);
      const metodo = init?.method ?? 'GET';
      if (url.startsWith('http://localhost:3000')) return new Response(null, { status: 404 });
      chamadas.push({ metodo, url });
      if (url === enderecos.token) {
        const idToken = `x.${Buffer.from(JSON.stringify({ email: 'debby@gmail.com' })).toString('base64url')}.y`;
        return Response.json({ access_token: 'acc', refresh_token: 'ref', id_token: idToken });
      }
      if (metodo === 'POST' && url === `${enderecos.api}/calendars`) {
        await aoCriarAgenda?.();
        return Response.json({ id: 'cal-novo@group.calendar.google.com' });
      }
      if (metodo === 'GET' && url.includes('/calendars/')) return new Response(null, { status: 404 });
      return new Response(null, { status: 204 });
    }),
  );
}
beforeEach(() => {
  chamadas = [];
  aoCriarAgenda = undefined;
  googleFalso();
});

async function comEstado(A: Awaited<ReturnType<typeof nutriComDpa>>, query: (state: string) => string) {
  const { url, cookie } = iniciarConexao({ tenantId: A.tenantId, userId: A.ctx.actorUserId, clientId: 'c', redirectUri: URL_RETORNO, enderecos });
  const state = new URL(url).searchParams.get('state')!;
  return retorno(new Request(`${URL_RETORNO}?${query(state)}`, { headers: { cookie: `${A.cookie}; ${cookie.nome}=${cookie.valor}` } }));
}
const destino = (r: Response) => new URL(r.headers.get('location')!);
const cookieApagado = (r: Response) => /__Host-nd-google=;.*Max-Age=0/.test(r.headers.get('set-cookie') ?? '');
const revogou = () => chamadas.some((c) => c.url === enderecos.revoke);
const inseriuAgenda = () => chamadas.some((c) => c.metodo === 'POST' && c.url === `${enderecos.api}/calendars`);
const linhas = async (tenantId: string) => (await withTenant({ tenantId, role: 'worker' }, (tx) => tx.execute(sql`select estado, calendario_id from google_agenda_conexoes where tenant_id = ${tenantId}`), db)).rows;

describe('GET /api/painel/google-agenda/conectar', () => {
  it('grava o cookie do estado (__Host-, HttpOnly, Secure, SameSite=Lax, Path=/, 10 min) e vai ao Google com PKCE', async () => {
    const A = await nutriComDpa(db, auth);
    const r = await conectar(new Request('http://localhost:3000/api/painel/google-agenda/conectar', { headers: { cookie: A.cookie } }));
    expect(r.status).toBe(302);
    const u = new URL(r.headers.get('location')!);
    expect(`${u.origin}${u.pathname}`).toBe(enderecos.auth);
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    const c = r.headers.get('set-cookie')!;
    expect(c).toMatch(/^__Host-nd-google=v1\./);
    for (const parte of ['Path=/', 'Max-Age=600', 'HttpOnly', 'Secure', 'SameSite=Lax']) expect(c).toContain(parte);
    expect(c).not.toMatch(/Domain=/i);
    expect(chamadas).toEqual([]); // nada foi ao Google daqui
  });

  it('conexão ativa volta à tela com ?erro=conta, sem cookie e sem ir ao Google; sem sessão = 401', async () => {
    const A = await nutriComDpa(db, auth);
    await withTenant(A.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: A.tenantId, userId: A.ctx.actorUserId, email: 'a@b.co', refreshToken: 'r', calendarioId: 'c' }), db);
    const r = await conectar(new Request('http://localhost:3000/api/painel/google-agenda/conectar', { headers: { cookie: A.cookie } }));
    expect(destino(r).pathname).toBe('/painel/configuracoes/google-agenda');
    expect(destino(r).searchParams.get('erro')).toBe('conta');
    expect(r.headers.get('set-cookie')).toBeNull();
    expect((await conectar(new Request('http://localhost:3000/api/painel/google-agenda/conectar'))).status).toBe(401);
  });
});

describe('GET /api/painel/google-agenda/retorno', () => {
  it('error=access_denied → ?erro=recusado, cookie apagado, nada ao Google', async () => {
    const A = await nutriComDpa(db, auth);
    const r = await comEstado(A, () => 'error=access_denied');
    expect(destino(r).searchParams.get('erro')).toBe('recusado');
    expect(cookieApagado(r)).toBe(true);
    expect(chamadas).toEqual([]);
  });

  it('state errado ou cookie ausente → ?erro=estado, cookie apagado, nada ao Google', async () => {
    const A = await nutriComDpa(db, auth);
    const r = await comEstado(A, () => 'code=abc&state=outro');
    expect(destino(r).searchParams.get('erro')).toBe('estado');
    expect(cookieApagado(r)).toBe(true);
    const semCookie = await retorno(new Request(`${URL_RETORNO}?code=abc&state=x`, { headers: { cookie: A.cookie } }));
    expect(destino(semCookie).searchParams.get('erro')).toBe('estado');
    expect(chamadas).toEqual([]);
  });

  it('caminho feliz: troca o código, cria a agenda, grava a conexão ativa, enfileira a varredura e volta com ?ok=conectado', async () => {
    const A = await nutriComDpa(db, auth);
    const r = await comEstado(A, (s) => `code=abc&state=${s}`);
    expect(destino(r).searchParams.get('ok')).toBe('conectado');
    expect(cookieApagado(r)).toBe(true);
    expect(await linhas(A.tenantId)).toEqual([{ estado: 'ativa', calendario_id: 'cal-novo@group.calendar.google.com' }]);
    expect(inseriuAgenda()).toBe(true);
    const jobs = await db.execute(sql`select count(*)::int as n from pgboss.job where name = 'google-agenda' and data->>'tenantId' = ${A.tenantId}`);
    expect((jobs.rows[0] as { n: number }).n).toBe(1);
    expect(await (await situacao(new Request('http://localhost:3000/x', { headers: { cookie: A.cookie } }))).json()).toEqual({ estado: 'ativa', ultimoEnvioEm: null });
  });

  it.each(['mesmo', 'outro'])('conexão já ativa (%s e-mail): ?erro=conta, sem calendars.insert e sem /revoke', async (qual) => {
    const A = await nutriComDpa(db, auth);
    await withTenant(A.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: A.tenantId, userId: A.ctx.actorUserId, email: qual === 'mesmo' ? 'debby@gmail.com' : 'x@y.co', refreshToken: 'r', calendarioId: 'cal-velho' }), db);
    const r = await comEstado(A, (s) => `code=abc&state=${s}`);
    expect(destino(r).searchParams.get('erro')).toBe('conta');
    expect(inseriuAgenda()).toBe(false);
    expect(revogou()).toBe(false);
    expect(await linhas(A.tenantId)).toEqual([{ estado: 'ativa', calendario_id: 'cal-velho' }]);
  });

  it('desconectando: ?erro=ocupado, sem agenda e sem /revoke', async () => {
    const A = await nutriComDpa(db, auth);
    await withTenant(A.ctx, async (tx) => {
      await gravarConexaoComToken(tx, { tenantId: A.tenantId, userId: A.ctx.actorUserId, email: 'a@b.co', refreshToken: 'r', calendarioId: 'c' });
      await tx.execute(sql`update google_agenda_conexoes set estado = 'desconectando' where tenant_id = ${A.tenantId}`);
    }, db);
    const r = await comEstado(A, (s) => `code=abc&state=${s}`);
    expect(destino(r).searchParams.get('erro')).toBe('ocupado');
    expect(inseriuAgenda()).toBe(false);
    expect(revogou()).toBe(false);
  });

  it('corrida (outra aba grava entre a leitura e a gravação): apaga só a agenda criada nesta requisição e não chama /revoke', async () => {
    const A = await nutriComDpa(db, auth);
    aoCriarAgenda = async () => {
      await withTenant(A.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: A.tenantId, userId: A.ctx.actorUserId, email: 'a@b.co', refreshToken: 'r', calendarioId: 'cal-da-outra-aba' }), db);
    };
    const r = await comEstado(A, (s) => `code=abc&state=${s}`);
    expect(destino(r).searchParams.get('erro')).toBe('conta');
    expect(chamadas.filter((c) => c.metodo === 'DELETE').map((c) => decodeURIComponent(c.url))).toEqual([`${enderecos.api}/calendars/cal-novo@group.calendar.google.com`]);
    expect(revogou()).toBe(false);
    expect(await linhas(A.tenantId)).toEqual([{ estado: 'ativa', calendario_id: 'cal-da-outra-aba' }]);
  });

  it('reconectar: reaproveita o calendário se ele ainda existe na conta; senão cria outro', async () => {
    const A = await nutriComDpa(db, auth);
    await withTenant(A.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: A.tenantId, userId: A.ctx.actorUserId, email: 'debby@gmail.com', refreshToken: 'r', calendarioId: 'cal-velho' }), db);
    await withTenant({ tenantId: A.tenantId, role: 'worker' }, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'reconectar', motivo = 'token_revogado' where tenant_id = ${A.tenantId}`), db);
    // o falso devolve 404 no GET da agenda: cria outra (TN-D70)
    let r = await comEstado(A, (s) => `code=abc&state=${s}`);
    expect(destino(r).searchParams.get('ok')).toBe('conectado');
    expect(inseriuAgenda()).toBe(true);
    expect(await linhas(A.tenantId)).toEqual([{ estado: 'ativa', calendario_id: 'cal-novo@group.calendar.google.com' }]);
    // agora a agenda existe (GET 200): reaproveita
    await withTenant({ tenantId: A.tenantId, role: 'worker' }, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'reconectar', motivo = 'token_revogado' where tenant_id = ${A.tenantId}`), db);
    chamadas = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string | URL | Request, init?: RequestInit) => {
      const url = String(u);
      chamadas.push({ metodo: init?.method ?? 'GET', url });
      if (url === enderecos.token) return Response.json({ access_token: 'a', refresh_token: 'r', id_token: `x.${Buffer.from(JSON.stringify({ email: 'debby@gmail.com' })).toString('base64url')}.y` });
      return Response.json({ id: 'cal-novo@group.calendar.google.com' });
    }));
    r = await comEstado(A, (s) => `code=abc&state=${s}`);
    expect(destino(r).searchParams.get('ok')).toBe('conectado');
    expect(inseriuAgenda()).toBe(false);
  });

  it('o Google falha na troca → ?erro=falha; sem sessão = 401', async () => {
    const A = await nutriComDpa(db, auth);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 500 })));
    const r = await comEstado(A, (s) => `code=abc&state=${s}`);
    expect(destino(r).searchParams.get('erro')).toBe('falha');
    expect(cookieApagado(r)).toBe(true);
    expect((await retorno(new Request(`${URL_RETORNO}?code=x&state=y`))).status).toBe(401);
  });
});
