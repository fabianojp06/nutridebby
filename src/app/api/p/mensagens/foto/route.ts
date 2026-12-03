import { CorpoGrandeError, lerCorpoLimitado } from '@/lib/corpo';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { mesmaOrigem } from '@/lib/mesma-origem';
import { cookieVinculoSeguro, requireApiPaciente, type ApiPaciente } from '@/lib/paciente-session';
import { detectarRisco } from '@/modules/ia/nutri-paciente/sinais-risco';
import { salvarFotoDoPaciente } from '@/modules/mensagens/anexos';
import { ANEXO_MAX_BYTES, ERROS_DO_UPLOAD_PORTAL, type CodigoTextoFixo } from '@/modules/mensagens/constantes';
import { enviarComoPaciente } from '@/modules/mensagens/envio';
import { cookieDoSocorro } from '@/modules/mensagens/socorro-flash';

export const dynamic = 'force-dynamic';

const CONVERSA = '/p/mensagens';
// O multipart leva, além da foto, o texto (até 2.000 caracteres) e as fronteiras
const LIMITE_CORPO = ANEXO_MAX_BYTES + 64 * 1024;
// Cada envio segura ~3 cópias de até 10 MB numa VPS dividida com o CRM: no máximo 2 por processo e uma por conta (o mesmo
// cuidado do diário: o endpoint é aberto a todo paciente) e um prazo para o corpo chegar
const MAX_ENVIOS = 2;
let emAndamento = 0;
const enviosPorConta = new Set<string>();
const PRAZO_CORPO_MS = 60_000;

type Codigo = keyof typeof ERROS_DO_UPLOAD_PORTAL;
const STATUS: Record<Codigo, number> = { vazio: 400, longo: 400, formato: 415, tamanho: 413, cota: 507, limite: 429, muitas: 429, conversa: 409, falha: 500 };
const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Com JS, JSON `{ ok, id, textoFixo }` ou `{ erro, textoFixo }` (o texto do portal da §6.2; `textoFixo` = o sinal de risco
 * do texto, para o socorro — CH-D77 na recusa); sem JS (RNF-443, §6.2 v0.3), 303 de volta à conversa (também sem sessão; só
 * a origem estranha recebe 403) — no erro, com `?erro=<código>` (códigos fechados de ERROS_DO_UPLOAD_PORTAL) —, nunca JSON
 * nem página crua. CH-D84 (/code-review do PR 3, CR-1): a recusa sem JS com risco no texto leva o código do socorro no
 * cookie flash `nd-socorro` (nunca na URL: dado de saúde em log de proxy e no histórico), que a página mostra junto ao erro.
 */
function respostas(comJs: boolean) {
  const volta = (q = '', cookie?: string) =>
    new Response(null, { status: 303, headers: { location: `${CONVERSA}${q}`, ...SEM_CACHE, ...(cookie ? { 'set-cookie': cookie } : {}) } });
  return {
    ok: (id: string, textoFixo: CodigoTextoFixo | null) => (comJs ? Response.json({ ok: true, id, textoFixo }, { headers: SEM_CACHE }) : volta()),
    erro: (codigo: Codigo, textoFixo: CodigoTextoFixo | null = null) =>
      comJs
        ? Response.json({ erro: ERROS_DO_UPLOAD_PORTAL[codigo], textoFixo }, { status: STATUS[codigo], headers: SEM_CACHE })
        : volta(`?erro=${codigo}`, textoFixo ? cookieDoSocorro(textoFixo, cookieVinculoSeguro()) : undefined),
  };
}

/**
 * Plano 25, T8b (US-443; RN-447, RN-455; §4.1): "Enviar foto" no app. Multipart: `texto`, `foto` e `js=1` (ou `?js=1`)
 * quando vem do script. Sem JS, o botão "Enviar foto" manda o formulário inteiro para cá (CH-D80); sem foto, o texto vai
 * como no "Enviar" (`enviarComoPaciente`). Origem conferida antes da sessão; tamanho pelo Content-Length e de novo na
 * leitura; o resto é do módulo (salvarFotoDoPaciente). Erro inesperado → "Não foi possível enviar. Tente de novo.", com log
 * só do nome, do SQLSTATE e da ação (RN-470). Fora do proxy.ts, que não bufferiza /api.
 */
export async function POST(req: Request): Promise<Response> {
  // a origem estranha recebe 403 sempre (não é um formulário nosso; nada de redirecionar)
  if (!mesmaOrigem(req)) return Response.json({ erro: 'Acesso negado' }, { status: 403, headers: SEM_CACHE });
  // antes de ler o corpo, só a URL diz se veio do script (o campo `js` do formulário também vale, abaixo)
  const jsNaUrl = new URL(req.url).searchParams.get('js') === '1';
  const acesso = await requireApiPaciente(req);
  // V5 (revisor-rls da T8b): sem JS, a sessão vencida volta à conversa com 303 — a página leva ao login, nunca JSON cru
  if (!acesso.ok) return jsNaUrl ? acesso.response : new Response(null, { status: 303, headers: { location: CONVERSA, ...SEM_CACHE } });
  if (Number(req.headers.get('content-length') ?? 0) > LIMITE_CORPO) return respostas(jsNaUrl).erro('tamanho');
  const conta = acesso.data.user.id;
  if (emAndamento >= MAX_ENVIOS || enviosPorConta.has(conta)) return respostas(jsNaUrl).erro('falha');
  emAndamento++;
  enviosPorConta.add(conta);
  try {
    return await receber(req, acesso, jsNaUrl);
  } finally {
    emAndamento--;
    enviosPorConta.delete(conta);
  }
}

async function receber(req: Request, acesso: Extract<ApiPaciente, { ok: true }>, jsNaUrl: boolean): Promise<Response> {
  let form: FormData;
  try {
    const corpo = await lerCorpoLimitado(req, LIMITE_CORPO, { prazoMs: PRAZO_CORPO_MS });
    form = await new Response(new Uint8Array(corpo.buffer as ArrayBuffer, corpo.byteOffset, corpo.length), { headers: { 'content-type': req.headers.get('content-type') ?? '' } }).formData();
  } catch (e) {
    // corpo lento ou formulário ilegível: o genérico
    return respostas(jsNaUrl).erro(e instanceof CorpoGrandeError ? 'tamanho' : 'falha');
  }
  const r = respostas(jsNaUrl || form.get('js') === '1');
  const texto = typeof form.get('texto') === 'string' ? (form.get('texto') as string) : '';
  const foto = form.get('foto');
  // CH-D77: o socorro da recusa sai do texto recusado, em qualquer recusa
  const riscoDoRecusado = () => detectarRisco(texto)?.textoFixo ?? null;
  try {
    if (foto instanceof Blob && foto.size > 0) {
      const res = await salvarFotoDoPaciente(acesso.ctx, { conteudo: Buffer.from(await foto.arrayBuffer()), texto });
      if ('erro' in res) return r.erro(res.erro === 'carimbo' ? 'falha' : res.erro, res.textoFixo ?? riscoDoRecusado());
      return r.ok(res.id, res.textoFixo);
    }
    const res = await enviarComoPaciente(acesso.ctx, { texto });
    if ('erro' in res) return r.erro(res.erro === 'carimbo' ? 'falha' : res.erro, res.textoFixo ?? riscoDoRecusado());
    return r.ok(res.id, res.textoFixo);
  } catch (err) {
    logger.error({ err: nomeDoErro(err), sqlstate: sqlstateDoErro(err), acao: 'foto' }, 'falha ao enviar foto pelo app');
    return r.erro('falha', riscoDoRecusado());
  }
}
