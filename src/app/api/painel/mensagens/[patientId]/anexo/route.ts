import { CorpoGrandeError, lerCorpoLimitado } from '@/lib/corpo';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { mesmaOrigem } from '@/lib/mesma-origem';
import { requireApiNutri, type ApiNutri } from '@/lib/tenant-session';
import { salvarAnexoDaNutri } from '@/modules/mensagens/anexos';
import { ANEXO_MAX_BYTES, ERROS_DO_UPLOAD_PAINEL } from '@/modules/mensagens/constantes';
import { enviarComoNutri } from '@/modules/mensagens/envio';
import { PacienteNaoEncontradoError } from '@/modules/pacientes/base';

export const dynamic = 'force-dynamic';

// O multipart leva, além do arquivo, o texto (até 2.000 caracteres) e as fronteiras
const LIMITE_CORPO = ANEXO_MAX_BYTES + 64 * 1024;
// /code-review do PR 3 (CR-3): o envio sem arquivo (o texto até 2.000 caracteres, até 4 bytes cada, as fronteiras e a parte
// vazia do seletor) cabe nisto — com o Content-Length declarado até aqui, a leitura é limitada a ele e não ocupa vaga
const LIMITE_SEM_ARQUIVO = 64 * 1024;
// Cada envio com arquivo segura ~3 cópias de até 10 MB (corpo, FormData, Buffer) numa VPS dividida com o CRM: no máximo 2
// por processo (o mesmo cuidado do upload de exame e do diário)
const MAX_ENVIOS = 2;
let emAndamento = 0;
const PRAZO_CORPO_MS = 60_000;

type Codigo = keyof typeof ERROS_DO_UPLOAD_PAINEL;
const STATUS: Record<Codigo, number> = { vazio: 400, longo: 400, formato: 415, tamanho: 413, cota: 507, limite: 429, conversa: 409, carimbo: 409, falha: 500 };
const SEM_CACHE = { 'cache-control': 'no-store' };

/**
 * Com JS, JSON `{ ok, id }` ou `{ erro }` (o texto da §6.2); sem JS (RNF-443, §6.2 v0.3), sempre 303 de volta à conversa —
 * no erro, com `?erro=<código>` (códigos fechados de ERROS_DO_UPLOAD_PAINEL) —, nunca JSON nem página crua.
 */
const conversaDe = (patientId: string) => `/painel/mensagens/${encodeURIComponent(patientId)}`;

function respostas(patientId: string, comJs: boolean) {
  const conversa = conversaDe(patientId);
  const volta = (q = '') => new Response(null, { status: 303, headers: { location: `${conversa}${q}`, ...SEM_CACHE } });
  return {
    ok: (id: string) => (comJs ? Response.json({ ok: true, id }, { headers: SEM_CACHE }) : volta()),
    erro: (codigo: Codigo) => (comJs ? Response.json({ erro: ERROS_DO_UPLOAD_PAINEL[codigo] }, { status: STATUS[codigo], headers: SEM_CACHE }) : volta(`?erro=${codigo}`)),
    naoEncontrado: () => (comJs ? Response.json({ erro: 'Paciente não encontrado' }, { status: 404, headers: SEM_CACHE }) : volta()),
  };
}

/**
 * Plano 25, T8a (US-441; RN-454; §4.1): o envio da nutricionista com anexo. Sem JS, o "Enviar" da rota só aparece com o
 * arquivo escolhido (CH-D78; /code-review do PR 3, CR-3: o texto sozinho vai à Server Action, que devolve o texto no erro) —
 * o só de texto continua aceito aqui (a corrida do CSS, o envio antigo). Multipart: `texto`, `arquivo` (opcional) e `js=1`
 * quando o envio vem do script. Origem conferida antes da sessão; tamanho pelo Content-Length e de novo na leitura; o resto é
 * do módulo (salvarAnexoDaNutri / enviarComoNutri). Erro inesperado → "Não foi possível enviar. Tente de novo.", com log só
 * do nome, do SQLSTATE e do id (RN-470). Fora do proxy.ts, que não bufferiza /api.
 */
export async function POST(req: Request, { params }: RouteContext<'/api/painel/mensagens/[patientId]/anexo'>): Promise<Response> {
  if (!mesmaOrigem(req)) return Response.json({ erro: 'Acesso negado' }, { status: 403, headers: SEM_CACHE });
  // antes de ler o corpo, só a URL diz se veio do script: `?js=1` (o campo `js` do formulário também vale, abaixo)
  const jsNaUrl = new URL(req.url).searchParams.get('js') === '1';
  const acesso = await requireApiNutri(req);
  const { patientId } = await params;
  // /code-review do PR 3 (CR-2), como a V5 da rota da foto: sem JS, sem sessão (ou vencida, 401) volta à conversa com 303 —
  // a página leva ao login, nunca JSON cru. A sessão de outro papel continua com o 403 de toda /api/painel (X-3)
  if (!acesso.ok) return jsNaUrl || acesso.response.status !== 401 ? acesso.response : new Response(null, { status: 303, headers: { location: conversaDe(patientId), ...SEM_CACHE } });
  const declarado = Number(req.headers.get('content-length') ?? 0);
  if (declarado > LIMITE_CORPO) return respostas(patientId, jsNaUrl).erro('tamanho');
  // CR-3: o MAX_ENVIOS só vale com arquivo — o corpo pequeno declarado (sem arquivo) é lido com o limite dele, sem vaga
  if (declarado > 0 && declarado <= LIMITE_SEM_ARQUIVO) return receber(req, acesso, patientId, jsNaUrl, LIMITE_SEM_ARQUIVO);
  if (emAndamento >= MAX_ENVIOS) return respostas(patientId, jsNaUrl).erro('falha');
  emAndamento++;
  try {
    return await receber(req, acesso, patientId, jsNaUrl, LIMITE_CORPO);
  } finally {
    emAndamento--;
  }
}

async function receber(req: Request, acesso: Extract<ApiNutri, { ok: true }>, patientId: string, jsNaUrl: boolean, limite: number): Promise<Response> {
  let form: FormData;
  try {
    const corpo = await lerCorpoLimitado(req, limite, { prazoMs: PRAZO_CORPO_MS });
    form = await new Response(new Uint8Array(corpo.buffer as ArrayBuffer, corpo.byteOffset, corpo.length), { headers: { 'content-type': req.headers.get('content-type') ?? '' } }).formData();
  } catch (e) {
    // corpo lento ou formulário ilegível: o genérico
    return respostas(patientId, jsNaUrl).erro(e instanceof CorpoGrandeError ? 'tamanho' : 'falha');
  }
  const r = respostas(patientId, jsNaUrl || form.get('js') === '1');
  const texto = typeof form.get('texto') === 'string' ? (form.get('texto') as string) : '';
  const arquivo = form.get('arquivo');
  try {
    if (arquivo instanceof Blob && arquivo.size > 0) {
      const res = await salvarAnexoDaNutri(acesso.ctx, patientId, { conteudo: Buffer.from(await arquivo.arrayBuffer()), nome: arquivo instanceof File ? arquivo.name : '', texto });
      if ('erro' in res) return r.erro(res.erro === 'muitas' ? 'falha' : res.erro); // `muitas` é só do paciente
      return r.ok(res.id);
    }
    const res = await enviarComoNutri(acesso.ctx, patientId, { texto });
    if ('erro' in res) return r.erro(res.erro === 'muitas' ? 'falha' : res.erro);
    return r.ok(res.id);
  } catch (err) {
    if (err instanceof PacienteNaoEncontradoError) return r.naoEncontrado();
    logger.error({ err: nomeDoErro(err), sqlstate: sqlstateDoErro(err), patientId, acao: 'anexo' }, 'falha no envio da conversa no painel');
    return r.erro('falha');
  }
}
