import { CorpoGrandeError, CorpoLentoError, lerCorpoLimitado } from '@/lib/corpo';
import { mesmaOrigem } from '@/lib/mesma-origem';
import { requireApiPaciente } from '@/lib/paciente-session';
import { MSG_METAS } from '@/modules/metas/constantes';
import { registrarMeta, type ResultadoRegistro } from '@/modules/metas/paciente';

export const dynamic = 'force-dynamic';

const M = MSG_METAS.portal;
const resposta = (status: number, corpo: unknown) => Response.json(corpo, { status, headers: { 'cache-control': 'no-store' } });
/** `{ "quando": "ontem", "cumprida": false }` cabe com folga; acima disso, nada vai ao banco. */
const LIMITE_CORPO = 1024;
const PRAZO_CORPO_MS = 10_000;

/** `{ quando, cumprida, hoje }` do corpo (o resto o módulo confere), ou null (JSON inválido ou corpo grande/lento). */
async function lerPedido(req: Request): Promise<{ quando: unknown; cumprida: unknown; hoje: unknown } | null> {
  if (Number(req.headers.get('content-length') ?? 0) > LIMITE_CORPO) return null;
  try {
    const v: unknown = JSON.parse((await lerCorpoLimitado(req, LIMITE_CORPO, { prazoMs: PRAZO_CORPO_MS })).toString('utf8'));
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const { quando, cumprida, hoje } = v as { quando?: unknown; cumprida?: unknown; hoje?: unknown };
      return { quando, cumprida, hoje };
    }
  } catch (e) {
    if (!(e instanceof SyntaxError || e instanceof CorpoGrandeError || e instanceof CorpoLentoError)) throw e;
  }
  return null;
}

/**
 * Só os campos da tela (RNF-524): `{ ok }` no sucesso e `{ erro }` (texto da §6.2) na recusa — nunca o título nem o dia. O
 * 409 da virada do dia leva também `motivo: 'dia_virou'` (T8d): a tela o distingue da meta encerrada, que é o mesmo 409.
 */
const COMO_HTTP: Record<Exclude<ResultadoRegistro, { ok: true }>['motivo'], { status: number; corpo: { erro: string; motivo?: 'dia_virou' } }> = {
  pedido: { status: 400, corpo: { erro: M.falha } },
  nao_encontrada: { status: 404, corpo: { erro: M.naoAtiva } },
  nao_ativa: { status: 409, corpo: { erro: M.naoAtiva } },
  dia_virou: { status: 409, corpo: { erro: M.diaVirou, motivo: 'dia_virou' } },
};

/**
 * US-529 / RN-547: o registro do dia ("Cumpri"/"Não cumpri", hoje ou ontem) pelo app. Da própria origem (`mesmaOrigem`)
 * antes da sessão; a recusa da sessão (401 expirada; 403 termo, consultório indisponível, vínculo a escolher) é a de
 * `requireApiPaciente`, que a tela trata com `recusaDoPortal`. O corpo traz `quando` (`'hoje'` | `'ontem'`), nunca o dia a
 * gravar: o dia sai do banco (QP-D56); `hoje` é o dia que a tela leu, só como guarda da virada (T8d). 200 `{ ok }` · 400 ·
 * 401 · 403 · 404 (meta de outro paciente) · 409 (meta não está mais ativa; ou o dia virou, com `motivo: 'dia_virou'`).
 */
export async function POST(req: Request, { params }: RouteContext<'/api/p/metas/[metaId]'>) {
  // como a resposta do questionário: `{ erros }`, não o `{ erro }` de sessão (a tela mostra a falha, não "Acesso negado")
  if (!mesmaOrigem(req)) return resposta(403, { erros: { geral: 'Acesso negado' } });
  const acesso = await requireApiPaciente(req);
  if (!acesso.ok) return acesso.response;
  const { metaId } = await params;
  const pedido = await lerPedido(req);
  if (!pedido) return resposta(400, { erro: M.falha });
  const r = await registrarMeta(acesso.ctx, metaId, pedido.quando, pedido.cumprida, { hojeDaTela: pedido.hoje });
  if (r.ok) return resposta(200, { ok: true });
  const { status, corpo } = COMO_HTTP[r.motivo];
  return resposta(status, corpo);
}
