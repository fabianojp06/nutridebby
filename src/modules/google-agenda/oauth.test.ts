import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { COOKIE_DO_ESTADO, ESCOPOS, enderecosGoogle } from './constantes';
import { conferirEstado, iniciarConexao, revogar, trocarCodigo } from './oauth';

const enderecos = enderecosGoogle();
const T = '11111111-1111-4111-8111-111111111111';
const U = '22222222-2222-4222-8222-222222222222';
const base = { tenantId: T, userId: U, clientId: 'cliente.apps.googleusercontent.com', redirectUri: 'https://app.exemplo.com/api/painel/google-agenda/retorno', enderecos };

describe('Plano 29 (RN-621): OAuth do Google Agenda', () => {
  it('a URL leva os três escopos, access_type=offline, prompt=consent e PKCE S256 com o desafio do verificador', () => {
    const { url, cookie } = iniciarConexao(base);
    const u = new URL(url);
    expect(`${u.origin}${u.pathname}`).toBe(enderecos.auth);
    expect(u.searchParams.get('scope')).toBe(ESCOPOS.join(' '));
    expect(ESCOPOS).toContain('https://www.googleapis.com/auth/calendar.app.created');
    expect(u.searchParams.get('access_type')).toBe('offline');
    expect(u.searchParams.get('prompt')).toBe('consent');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('response_type')).toBe('code');
    const state = u.searchParams.get('state')!;
    expect(Buffer.from(state, 'base64url')).toHaveLength(32);
    const verificador = conferirEstado(cookie.valor, state, { tenantId: T, userId: U })!.verificador;
    expect(u.searchParams.get('code_challenge')).toBe(createHash('sha256').update(verificador).digest('base64url'));
    expect(cookie).toMatchObject({ nome: COOKIE_DO_ESTADO, maxAge: 600 });
    expect(cookie.nome.startsWith('__Host-')).toBe(true);
    expect(cookie.valor).not.toContain(verificador); // selado, não em claro
  });

  it('conferirEstado recusa outro tenant, outra usuária, outro state, vencido e cookie adulterado', () => {
    const agora = new Date('2026-12-05T12:00:00Z');
    const { url, cookie } = iniciarConexao({ ...base, agora });
    const state = new URL(url).searchParams.get('state')!;
    const ok = { tenantId: T, userId: U, agora };
    expect(conferirEstado(cookie.valor, state, ok)).not.toBeNull();
    expect(conferirEstado(cookie.valor, state, { ...ok, tenantId: '33333333-3333-4333-8333-333333333333' })).toBeNull();
    expect(conferirEstado(cookie.valor, state, { ...ok, userId: '33333333-3333-4333-8333-333333333333' })).toBeNull();
    expect(conferirEstado(cookie.valor, 'outro-state', ok)).toBeNull();
    expect(conferirEstado(cookie.valor, state, { ...ok, agora: new Date(agora.getTime() + 601_000) })).toBeNull();
    expect(conferirEstado(cookie.valor, state, { ...ok, agora: new Date(agora.getTime() + 599_000) })).not.toBeNull();
    expect(conferirEstado(`${cookie.valor}x`, state, ok)).toBeNull();
    expect(conferirEstado('v1.a.b.c', state, ok)).toBeNull();
    expect(conferirEstado(undefined, state, ok)).toBeNull();
  });

  it('trocarCodigo manda code_verifier e lê o e-mail do id_token; nada vai para o log', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const idToken = `x.${Buffer.from(JSON.stringify({ email: 'debby@gmail.com' })).toString('base64url')}.y`;
    let corpo = '';
    const f = vi.fn(async (_u: unknown, init?: RequestInit) => {
      corpo = String(init?.body);
      return Response.json({ access_token: 'acc', refresh_token: 'ref', id_token: idToken });
    });
    const r = await trocarCodigo({ code: 'codigo-secreto', verificador: 'ver-123', clientId: 'id', clientSecret: 'seg', redirectUri: base.redirectUri, enderecos, fetch: f as unknown as typeof fetch });
    expect(r).toEqual({ refreshToken: 'ref', accessToken: 'acc', email: 'debby@gmail.com' });
    const p = new URLSearchParams(corpo);
    expect(p.get('code_verifier')).toBe('ver-123');
    expect(p.get('grant_type')).toBe('authorization_code');
    expect(f.mock.calls[0]![0]).toBe(enderecos.token);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/codigo-secreto|ver-123|debby@gmail/);
    log.mockRestore();
  });

  it('trocarCodigo falha sem refresh token, sem e-mail ou com erro HTTP (sem repetir o corpo)', async () => {
    const com = (j: unknown, status = 200) => vi.fn(async () => Response.json(j, { status })) as unknown as typeof fetch;
    const args = { code: 'c', verificador: 'v', clientId: 'i', clientSecret: 's', redirectUri: 'r', enderecos };
    const idToken = `x.${Buffer.from(JSON.stringify({ email: 'a@b.co' })).toString('base64url')}.y`;
    await expect(trocarCodigo({ ...args, fetch: com({ access_token: 'a', id_token: idToken }) })).rejects.toMatchObject({ codigo: 'sem_refresh_token' });
    await expect(trocarCodigo({ ...args, fetch: com({ access_token: 'a', refresh_token: 'r' }) })).rejects.toMatchObject({ codigo: 'sem_email' });
    const e = await trocarCodigo({ ...args, fetch: com({ error: 'invalid_grant', error_description: 'segredo' }, 400) }).catch((x: Error) => x);
    expect((e as Error).message).toBe('google-agenda: troca_falhou');
  });

  it('revogar chama o endereço de revogação e trata 400 como já revogado', async () => {
    const f = vi.fn(async (...args: unknown[]) => { void args; return new Response(null, { status: 400 }); });
    await revogar({ token: 'tok', enderecos, fetch: f as unknown as typeof fetch });
    expect(f.mock.calls[0]![0]).toBe(enderecos.revoke);
    await expect(revogar({ token: 'tok', enderecos, fetch: (async () => new Response(null, { status: 500 })) as unknown as typeof fetch })).rejects.toThrow();
  });
});
