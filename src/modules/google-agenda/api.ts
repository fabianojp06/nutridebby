import { TEMPO_LIMITE_MS, type EnderecosGoogle } from './constantes';
import type { CorpoDoEvento } from './evento';

/**
 * Plano 29 (spec §4.2, RN-616, RN-619, RN-633): as chamadas à API do Google Calendar por `fetch` (sem `googleapis`, RNF-604),
 * com tempo-limite de 15 s e a tradução dos erros HTTP para códigos. O corpo da resposta NUNCA sai daqui — nem no retorno,
 * nem em log; só `reason` de limite é lido, para separar 403 de limite de 403 de permissão.
 */

export type ErroGoogle = 'token_revogado' | 'agenda_apagada' | 'limite' | 'erro_google' | 'ja_existe' | 'nao_existe';
type Falha = { erro: ErroGoogle };

export type ApiGoogle = {
  criarAgenda(nome: string): Promise<{ id: string } | Falha>;
  agendaExiste(id: string): Promise<boolean | Falha>;
  apagarAgenda(id: string): Promise<'ok' | Falha>;
  inserir(cal: string, c: CorpoDoEvento): Promise<'ok' | Falha>;
  atualizar(cal: string, c: CorpoDoEvento): Promise<'ok' | Falha>;
  apagar(cal: string, id: string): Promise<'ok' | Falha>;
};

const REASONS_DE_LIMITE = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded']);

async function motivoDe403(r: Response): Promise<string | null> {
  try {
    const j = (await r.json()) as { error?: { errors?: { reason?: unknown }[]; status?: unknown } };
    const razao = j.error?.errors?.[0]?.reason;
    return typeof razao === 'string' ? razao : null;
  } catch {
    return null;
  }
}

export function criarApi(d: { fetch?: typeof fetch; enderecos: EnderecosGoogle; accessToken: string }): ApiGoogle {
  const f = d.fetch ?? fetch;
  const base = d.enderecos.api;

  /** Chama e devolve a resposta ou o código de erro (rede e tempo-limite → `erro_google`). */
  async function chamar(metodo: string, caminho: string, corpo?: unknown): Promise<Response | Falha> {
    try {
      return await f(`${base}${caminho}`, {
        method: metodo,
        headers: { authorization: `Bearer ${d.accessToken}`, ...(corpo === undefined ? {} : { 'content-type': 'application/json' }) },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
    } catch {
      return { erro: 'erro_google' };
    }
  }

  /** Código de erro de uma resposta que não foi 2xx. `semAgenda`: o 404 de quem cria evento é a agenda que sumiu. */
  async function traduzir(r: Response, semAgenda = false): Promise<Falha> {
    if (r.status === 401) return { erro: 'token_revogado' };
    if (r.status === 403) return { erro: REASONS_DE_LIMITE.has((await motivoDe403(r)) ?? '') ? 'limite' : 'erro_google' };
    if (r.status === 429) return { erro: 'limite' };
    if (r.status === 404 || r.status === 410) return { erro: semAgenda ? 'agenda_apagada' : 'nao_existe' };
    if (r.status === 409) return { erro: 'ja_existe' };
    return { erro: 'erro_google' };
  }

  const cal = (id: string) => `/calendars/${encodeURIComponent(id)}`;

  return {
    async criarAgenda(nome) {
      const r = await chamar('POST', '/calendars', { summary: nome });
      if ('erro' in r) return r;
      if (!r.ok) return traduzir(r);
      const j = (await r.json().catch(() => null)) as { id?: unknown } | null;
      return typeof j?.id === 'string' && j.id ? { id: j.id } : { erro: 'erro_google' };
    },
    async agendaExiste(id) {
      const r = await chamar('GET', cal(id));
      if ('erro' in r) return r;
      if (r.ok) return true;
      // 404/410, ou 403 que não é de limite: a agenda não é desta conta (a reconexão com outra conta Google cria outra)
      if (r.status === 404 || r.status === 410) return false;
      if (r.status === 403) {
        const t = await traduzir(r);
        return t.erro === 'limite' ? t : false;
      }
      return traduzir(r);
    },
    async apagarAgenda(id) {
      const r = await chamar('DELETE', cal(id));
      if ('erro' in r) return r;
      if (r.ok || r.status === 404 || r.status === 410) return 'ok';
      return traduzir(r);
    },
    async inserir(c, corpo) {
      const r = await chamar('POST', `${cal(c)}/events`, corpo);
      if ('erro' in r) return r;
      return r.ok ? 'ok' : traduzir(r, true);
    },
    async atualizar(c, corpo) {
      const r = await chamar('PATCH', `${cal(c)}/events/${encodeURIComponent(corpo.id)}`, corpo);
      if ('erro' in r) return r;
      return r.ok ? 'ok' : traduzir(r);
    },
    async apagar(c, id) {
      const r = await chamar('DELETE', `${cal(c)}/events/${encodeURIComponent(id)}`);
      if ('erro' in r) return r;
      return r.ok ? 'ok' : traduzir(r);
    },
  };
}
