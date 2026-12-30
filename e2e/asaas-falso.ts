import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { CHAVE_DO_SIMULADOR, criarSimuladorAsaas, type SimuladorAsaas } from '../test/asaas-simulador';

/**
 * Entrega 3 (E3-01, Task 11): o "Asaas" do E2E — o simulador em memória (`test/asaas-simulador.ts`) num servidor HTTP. O app e
 * o worker sobem com `ASAAS_BASE_TESTE=http://127.0.0.1:<porta>/v3` (recusada em produção pelo `env.ts`) e falam com ele como
 * falariam com a API v3. Nenhum teste fala com o Asaas de verdade, e nada daqui é importado pelo app (só o `playwright.config.ts`
 * o inicia). Rotas do teste:
 * - `/teste/estado`: as cobranças, assinaturas e notas do simulador e as chamadas (só método e caminho);
 * - `/teste/pagar/{id}[?quando=AAAA-MM-DD]`: paga a cobrança e manda ao app o webhook de cada cobrança que mudou
 *   (`PAYMENT_RECEIVED` no PIX e no boleto, `PAYMENT_CONFIRMED` no cartão), com o cabeçalho `asaas-access-token`;
 * - `/teste/reiniciar`: começa de novo, vazio.
 * Porta em `ASAAS_FALSO_PORTA` (padrão 4598). A chave e o token são só do E2E (nenhuma credencial do Asaas existe aqui).
 */
const PORTA = Number(process.env.ASAAS_FALSO_PORTA ?? 4598);
const BASE = `http://127.0.0.1:${PORTA}/v3`;
const CHAVE = process.env.ASAAS_API_KEY || CHAVE_DO_SIMULADOR;
const TOKEN_DO_WEBHOOK = process.env.ASAAS_WEBHOOK_TOKEN ?? '';
const URL_DO_WEBHOOK = process.env.ASAAS_WEBHOOK_URL ?? '';

const novo = () => criarSimuladorAsaas({ baseUrl: BASE, apiKey: CHAVE });
let sim: SimuladorAsaas = novo();

const json = (res: ServerResponse, status: number, corpo: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(corpo));
};
const lerCorpo = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    const partes: Buffer[] = [];
    req.on('data', (c: Buffer) => partes.push(c));
    req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
  });

/** Manda o webhook ao app; devolve o status HTTP (ou `null` sem URL configurada ou com o app fora). */
async function avisarOApp(tipo: string, cobrancaId: string): Promise<number | null> {
  if (!URL_DO_WEBHOOK) return null;
  const ev = sim.evento(tipo, cobrancaId);
  try {
    const r = await fetch(URL_DO_WEBHOOK, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'asaas-access-token': TOKEN_DO_WEBHOOK },
      body: ev.corpo,
      signal: AbortSignal.timeout(15_000),
    });
    return r.status;
  } catch {
    return null;
  }
}

const servidor = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORTA}`);
  const metodo = req.method ?? 'GET';
  const caminho = url.pathname;

  // --- rotas do teste ---
  if (caminho === '/teste/estado') {
    return json(res, 200, {
      hoje: sim.hoje(),
      cobrancas: sim.cobrancas(),
      assinaturas: sim.assinaturas(),
      notas: sim.notas(),
      clientes: sim.clientes(),
      chamadas: sim.chamadas.map((c) => ({ metodo: c.metodo, caminho: c.caminho })),
    });
  }
  if (caminho === '/teste/reiniciar') {
    sim = novo();
    return json(res, 200, { ok: true });
  }
  const pagar = /^\/teste\/pagar\/([^/]+)$/.exec(caminho);
  if (pagar) {
    const id = decodeURIComponent(pagar[1]);
    const antes = new Map(sim.cobrancas().map((c) => [String(c.id), String(c.status)]));
    try {
      sim.pagar(id, url.searchParams.get('quando') ?? undefined);
    } catch (e) {
      return json(res, 409, { erro: (e as Error).message });
    }
    const mudaram = sim.cobrancas().filter((c) => antes.get(String(c.id)) !== String(c.status));
    const webhooks: (number | null)[] = [];
    for (const c of mudaram) webhooks.push(await avisarOApp(c.status === 'CONFIRMED' ? 'PAYMENT_CONFIRMED' : 'PAYMENT_RECEIVED', String(c.id)));
    return json(res, 200, { pago: mudaram.map((c) => c.id), webhooks });
  }

  // --- a API v3: o simulador responde ---
  if (caminho.startsWith('/v3/')) {
    const corpo = metodo === 'GET' || metodo === 'DELETE' ? undefined : await lerCorpo(req);
    const cabecalhos = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') cabecalhos.set(k, v);
    const r = await sim.fetch(`http://127.0.0.1:${PORTA}${req.url}`, { method: metodo, headers: cabecalhos, body: corpo }).catch(() => null);
    if (!r) return json(res, 504, {});
    res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json' });
    return res.end(await r.text());
  }
  json(res, 404, {});
});

servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`asaas falso em ${BASE}`);
});
const parar = () => servidor.close(() => process.exit(0));
process.on('SIGTERM', parar);
