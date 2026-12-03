import { CorpoGrandeError, CorpoLentoError, lerCorpoLimitado } from '@/lib/corpo';
import { LIMITE_BYTES_RESPOSTAS, MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';
import type { ResultadoResposta } from '@/modules/questionarios/paciente';

/**
 * Plano 27 (RN-527, RN-529, QP-D49): o que as duas rotas da resposta (o link e o app) têm em comum — o corpo JSON
 * `{ respostas }` e a tradução do resultado do módulo em status HTTP. Nada de resposta em cache (`no-store`).
 */
export const SEM_CACHE = { 'cache-control': 'no-store' };
const resposta = (status: number, corpo: unknown) => Response.json(corpo, { status, headers: SEM_CACHE });

/** O corpo cabe nas respostas mais o JSON em volta; acima, o módulo recusaria de qualquer jeito (QP-D58). */
const LIMITE_CORPO = LIMITE_BYTES_RESPOSTAS + 256 * 1024;
const PRAZO_CORPO_MS = 30_000;

/** `{ respostas }` do corpo, ou a resposta HTTP da recusa (413 grande, 408 lento, 400 inválido) — nada vai ao banco. */
export async function lerRespostas(req: Request): Promise<{ respostas: unknown } | Response> {
  if (Number(req.headers.get('content-length') ?? 0) > LIMITE_CORPO) return resposta(413, { erros: { geral: M.grande } });
  let bruto: Buffer;
  try {
    bruto = await lerCorpoLimitado(req, LIMITE_CORPO, { prazoMs: PRAZO_CORPO_MS });
  } catch (e) {
    if (e instanceof CorpoGrandeError) return resposta(413, { erros: { geral: M.grande } });
    if (e instanceof CorpoLentoError) return resposta(408, { erros: { geral: M.falha } });
    throw e;
  }
  try {
    const v: unknown = JSON.parse(bruto.toString('utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) return { respostas: (v as { respostas?: unknown }).respostas };
  } catch {
    // cai no 400 abaixo (nunca o corpo no log)
  }
  return resposta(400, { erros: { geral: M.falha } });
}

const ESTADO: Record<'fechado' | 'respondido' | 'invalido' | 'limite', { status: number; erro: string }> = {
  fechado: { status: 409, erro: M.fechado },
  respondido: { status: 409, erro: M.respondido },
  invalido: { status: 410, erro: M.invalido },
  limite: { status: 429, erro: M.limite },
};

/**
 * 200 `{ ok }` · 400 `{ erros }` (por pergunta; o teto de bytes em `geral`) · 409 fechado ou respondido · 410 link inválido ·
 * 429 muitas tentativas (só a mensagem, nenhum dado). No app, o envio que não é do paciente (`invalido`) é 404 (`invalido`).
 */
export function comoRespostaHttp(r: ResultadoResposta, canal: 'app' | 'link'): Response {
  if (r.ok) return resposta(200, { ok: true });
  if ('erros' in r) return resposta(400, { erros: r.erros });
  if (r.estado === 'invalido' && canal === 'app') return resposta(404, { estado: r.estado, erro: M.fechado });
  const e = ESTADO[r.estado];
  return resposta(e.status, { estado: r.estado, erro: e.erro });
}
