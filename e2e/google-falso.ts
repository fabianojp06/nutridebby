import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

/**
 * Plano 29 (T10b, TN-D54, TN-D65): o "Google" do E2E — um servidor HTTP mínimo, em memória, que responde no lugar de
 * accounts.google.com, oauth2.googleapis.com e www.googleapis.com quando o app e o worker sobem com `GOOGLE_BASE_TESTE`. Nenhum
 * teste fala com o Google de verdade. Rotas do Google: `/o/oauth2/v2/auth` (redireciona ao retorno com `code` e `state`),
 * `/token` (código ou refresh token), `/revoke` e `/calendar/v3/calendars[/{id}[/events[/{id}]]]`. Rotas do teste: `/teste/estado`
 * (o que foi enviado), `/teste/revogar` (simula a retirada do acesso), `/teste/atraso?ms=` (segura o `DELETE` da agenda, para o
 * estado "desconectando" ficar na tela) e `/teste/reiniciar`. Porta em `GOOGLE_FALSO_PORTA` (padrão 4599). Nada daqui é
 * importado pelo app (só o `playwright.config.ts` o inicia).
 */
const PORTA = Number(process.env.GOOGLE_FALSO_PORTA ?? 4599);

type Evento = Record<string, unknown> & { id: string };
const estado = {
  agendas: new Map<string, { id: string; summary: string; eventos: Map<string, Evento> }>(),
  revogado: false,
  revogacoes: 0,
  atrasoDoDeleteMs: 0,
  sequencia: 0,
  email: 'debby-e2e@gmail.test',
};

const json = (res: ServerResponse, status: number, corpo: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(corpo));
};
const vazio = (res: ServerResponse, status: number) => {
  res.writeHead(status);
  res.end();
};
const lerCorpo = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    const partes: Buffer[] = [];
    req.on('data', (c: Buffer) => partes.push(c));
    req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
  });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

const servidor = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORTA}`);
  const metodo = req.method ?? 'GET';
  const caminho = url.pathname;

  // --- rotas do teste ---
  if (caminho === '/teste/estado') {
    return json(res, 200, {
      revogado: estado.revogado,
      revogacoes: estado.revogacoes,
      agendas: [...estado.agendas.values()].map((a) => ({ id: a.id, summary: a.summary, eventos: [...a.eventos.values()] })),
    });
  }
  if (caminho === '/teste/revogar') {
    estado.revogado = true;
    return json(res, 200, { revogado: true });
  }
  if (caminho === '/teste/atraso') {
    estado.atrasoDoDeleteMs = Number(url.searchParams.get('ms') ?? 0);
    return json(res, 200, { atrasoDoDeleteMs: estado.atrasoDoDeleteMs });
  }
  if (caminho === '/teste/reiniciar') {
    estado.agendas.clear();
    estado.revogado = false;
    estado.revogacoes = 0;
    estado.atrasoDoDeleteMs = 0;
    return json(res, 200, { ok: true });
  }

  // --- o consentimento: volta direto ao retorno do NutriDebby com o código e o state ---
  if (caminho === '/o/oauth2/v2/auth') {
    const redirect = url.searchParams.get('redirect_uri');
    const state = url.searchParams.get('state');
    if (!redirect || !state) return vazio(res, 400);
    estado.revogado = false; // um novo consentimento devolve o acesso
    const volta = new URL(redirect);
    volta.searchParams.set('code', 'codigo-falso');
    volta.searchParams.set('state', state);
    res.writeHead(302, { location: volta.toString() });
    return res.end();
  }

  // --- a troca do código e a renovação do token ---
  if (caminho === '/token' && metodo === 'POST') {
    const p = new URLSearchParams(await lerCorpo(req));
    if (p.get('grant_type') === 'refresh_token') {
      if (estado.revogado) return json(res, 400, { error: 'invalid_grant' });
      return json(res, 200, { access_token: 'acesso-falso', expires_in: 3600 });
    }
    if (!p.get('code_verifier')) return json(res, 400, { error: 'invalid_request' });
    const idToken = `x.${Buffer.from(JSON.stringify({ email: estado.email })).toString('base64url')}.y`;
    return json(res, 200, { access_token: 'acesso-falso', refresh_token: 'refresh-falso', id_token: idToken, expires_in: 3600 });
  }
  if (caminho === '/revoke' && metodo === 'POST') {
    await lerCorpo(req);
    estado.revogacoes++;
    estado.revogado = true;
    return vazio(res, 200);
  }

  // --- a Calendar API ---
  const m = /^\/calendar\/v3\/calendars(?:\/([^/]+))?(?:\/events(?:\/([^/]+))?)?$/.exec(caminho);
  if (m) {
    if (estado.revogado || req.headers.authorization !== 'Bearer acesso-falso') return vazio(res, 401);
    const calId = m[1] ? decodeURIComponent(m[1]) : null;
    const eventoId = m[2] ? decodeURIComponent(m[2]) : null;
    const ehEventos = caminho.includes('/events');
    if (!calId) {
      if (metodo !== 'POST') return vazio(res, 404);
      const corpo = JSON.parse((await lerCorpo(req)) || '{}') as { summary?: string };
      const id = `agenda-e2e-${++estado.sequencia}@group.calendar.google.test`;
      estado.agendas.set(id, { id, summary: corpo.summary ?? '', eventos: new Map() });
      return json(res, 200, { id, summary: corpo.summary });
    }
    const agenda = estado.agendas.get(calId);
    if (!ehEventos) {
      if (metodo === 'GET') return agenda ? json(res, 200, { id: agenda.id, summary: agenda.summary }) : vazio(res, 404);
      if (metodo === 'DELETE') {
        if (estado.atrasoDoDeleteMs) await dormir(estado.atrasoDoDeleteMs);
        if (!agenda) return vazio(res, 404);
        estado.agendas.delete(calId);
        return vazio(res, 204);
      }
      return vazio(res, 404);
    }
    if (!agenda) return vazio(res, 404);
    if (!eventoId && metodo === 'POST') {
      const corpo = JSON.parse(await lerCorpo(req)) as Evento;
      if (agenda.eventos.has(corpo.id)) return vazio(res, 409);
      agenda.eventos.set(corpo.id, corpo);
      return json(res, 200, corpo);
    }
    if (eventoId && metodo === 'PATCH') {
      const atual = agenda.eventos.get(eventoId);
      if (!atual) return vazio(res, 404);
      const novo = { ...atual, ...(JSON.parse(await lerCorpo(req)) as Evento) };
      agenda.eventos.set(eventoId, novo);
      return json(res, 200, novo);
    }
    if (eventoId && metodo === 'DELETE') {
      return agenda.eventos.delete(eventoId) ? vazio(res, 204) : vazio(res, 404);
    }
  }
  vazio(res, 404);
});

servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`google falso em http://127.0.0.1:${PORTA}`);
});
const parar = () => servidor.close(() => process.exit(0));
process.on('SIGTERM', parar);
process.on('SIGINT', parar);
