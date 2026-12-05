import { describe, expect, it, vi } from 'vitest';
import { criarApi } from './api';
import { enderecosGoogle } from './constantes';
import { montarEvento } from './evento';

/** Plano 29 (RN-616, RN-619, RN-633): cada código HTTP do Google vira o erro certo; o corpo da resposta nunca sai. */
const enderecos = enderecosGoogle();
const corpo = montarEvento({ tipo: 'bloqueio', id: '0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b', inicio: new Date('2026-12-08T12:00:00Z'), fim: new Date('2026-12-08T15:00:00Z') }, { fuso: 'America/Sao_Paulo', appUrl: 'https://a.co', enderecoDoPerfil: null, comNome: false });
const api = (resposta: () => Response | Promise<Response>) => {
  const f = vi.fn(async (...args: unknown[]) => { void args; return resposta(); });
  return { f, g: criarApi({ fetch: f as unknown as typeof fetch, enderecos, accessToken: 'tok-secreto' }) };
};
const limite = (reason: string) => Response.json({ error: { errors: [{ reason }], message: 'texto-que-nao-pode-vazar' } }, { status: 403 });

describe('criarApi', () => {
  it.each([
    [401, () => new Response(null, { status: 401 }), 'token_revogado'],
    [403, () => limite('rateLimitExceeded'), 'limite'],
    [403, () => limite('userRateLimitExceeded'), 'limite'],
    [403, () => limite('forbidden'), 'erro_google'],
    [404, () => new Response(null, { status: 404 }), 'nao_existe'],
    [409, () => new Response(null, { status: 409 }), 'ja_existe'],
    [410, () => new Response(null, { status: 410 }), 'nao_existe'],
    [429, () => new Response(null, { status: 429 }), 'limite'],
    [500, () => new Response('corpo secreto', { status: 500 }), 'erro_google'],
    [503, () => new Response(null, { status: 503 }), 'erro_google'],
  ] as const)('atualizar: %s → %s', async (_s, resposta, erro) => {
    const { g } = api(resposta);
    expect(await g.atualizar('cal@group.calendar.google.com', corpo)).toEqual({ erro });
  });

  it('inserir: 404 é a agenda que sumiu (agenda_apagada); 409 é ja_existe', async () => {
    expect(await api(() => new Response(null, { status: 404 })).g.inserir('c', corpo)).toEqual({ erro: 'agenda_apagada' });
    expect(await api(() => new Response(null, { status: 409 })).g.inserir('c', corpo)).toEqual({ erro: 'ja_existe' });
    expect(await api(() => Response.json({})).g.inserir('c', corpo)).toBe('ok');
  });

  it('tempo-limite de 15 s e falha de rede viram erro_google; o corpo da resposta nunca vai para o retorno', async () => {
    const { f, g } = api(() => Promise.reject(new DOMException('limite', 'TimeoutError')));
    expect(await g.apagar('c', 'ndb123')).toEqual({ erro: 'erro_google' });
    const init = f.mock.calls[0]![1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const r = await api(() => new Response('{"detalhe":"SEGREDO"}', { status: 500 })).g.criarAgenda('x');
    expect(JSON.stringify(r)).not.toContain('SEGREDO');
  });

  it('manda o bearer, o id do evento na URL (codificado) e só o corpo montado', async () => {
    const { f, g } = api(() => Response.json({}));
    await g.atualizar('cal@group.calendar.google.com', corpo);
    const [url, init] = f.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe(`${enderecos.api}/calendars/cal%40group.calendar.google.com/events/${corpo.id}`);
    expect(init.method).toBe('PATCH');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok-secreto');
    expect(JSON.parse(String(init.body))).toEqual(JSON.parse(JSON.stringify(corpo)));
  });

  it('criarAgenda devolve o id; agendaExiste: 200 true, 404 e 403 de permissão false, limite devolve o erro; apagarAgenda trata 404 como feito', async () => {
    expect(await api(() => Response.json({ id: 'cal-novo' })).g.criarAgenda('NutriDebby — Consultas')).toEqual({ id: 'cal-novo' });
    expect(await api(() => Response.json({})).g.criarAgenda('x')).toEqual({ erro: 'erro_google' });
    expect(await api(() => Response.json({ id: 'a' })).g.agendaExiste('a')).toBe(true);
    expect(await api(() => new Response(null, { status: 404 })).g.agendaExiste('a')).toBe(false);
    expect(await api(() => limite('forbidden')).g.agendaExiste('a')).toBe(false);
    expect(await api(() => limite('rateLimitExceeded')).g.agendaExiste('a')).toEqual({ erro: 'limite' });
    expect(await api(() => new Response(null, { status: 404 })).g.apagarAgenda('a')).toBe('ok');
    expect(await api(() => new Response(null, { status: 500 })).g.apagarAgenda('a')).toEqual({ erro: 'erro_google' });
  });
});
