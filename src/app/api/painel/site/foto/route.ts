import { CorpoGrandeError, lerCorpoLimitado } from '@/lib/corpo';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { mesmaOrigem } from '@/lib/mesma-origem';
import { requireApiNutri } from '@/lib/tenant-session';
import { TEXTO_FORA_DO_PLANO_API } from '@/modules/planos/catalogo';
import { podeUsar } from '@/modules/planos/recursos';
import { CotaEsgotadaError, MSG_COTA_ESGOTADA, TipoNaoPermitidoError } from '@/modules/plataforma/armazenamento';
import { FOTO_MAX_BYTES, MSG_SITE } from '@/modules/site/constantes';
import { FotoGrandeError, removerFotoDoSite, trocarFotoDoSite } from '@/modules/site/foto';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };
const json = (status: number, erro: string) => Response.json({ erro }, { status, headers: NO_STORE });
const ok = () => Response.json({ ok: true }, { headers: NO_STORE });

/**
 * Plano 28 (US-561, RN-568): a foto do site profissional, no molde de /api/painel/marca/logo. Corpo = o arquivo cru (fetch
 * com body: File), lido com limite (não confia no Content-Length); tipo pelo conteúdo. Só a sessão `nutri` com o DPA em
 * dia (`requireApiNutri`); origem conferida antes da sessão.
 */
export async function POST(req: Request) {
  if (!mesmaOrigem(req)) return json(403, 'Acesso negado');
  const acesso = await requireApiNutri(req);
  if (!acesso.ok) return acesso.response;
  // a foto é do site profissional (DELETE fica liberado: só tira)
  if (!podeUsar(acesso.tenant, 'site_profissional')) return json(403, TEXTO_FORA_DO_PLANO_API);
  if (Number(req.headers.get('content-length') ?? 0) > FOTO_MAX_BYTES) return json(413, MSG_SITE.fotoGrande);
  let conteudo: Buffer;
  try {
    conteudo = await lerCorpoLimitado(req, FOTO_MAX_BYTES);
  } catch (e) {
    if (e instanceof CorpoGrandeError) return json(413, MSG_SITE.fotoGrande);
    throw e;
  }
  try {
    await trocarFotoDoSite(acesso.ctx, conteudo);
  } catch (e) {
    if (e instanceof FotoGrandeError) return json(413, MSG_SITE.fotoGrande);
    if (e instanceof TipoNaoPermitidoError) return json(415, MSG_SITE.fotoTipo);
    if (e instanceof CotaEsgotadaError) return json(507, MSG_COTA_ESGOTADA);
    logger.error({ tenantId: acesso.ctx.tenantId, erro: nomeDoErro(e), codigo: sqlstateDoErro(e) ?? null }, 'falha ao trocar a foto do site');
    return json(500, MSG_SITE.fotoRede);
  }
  return ok();
}

export async function DELETE(req: Request) {
  if (!mesmaOrigem(req)) return json(403, 'Acesso negado');
  const acesso = await requireApiNutri(req);
  if (!acesso.ok) return acesso.response;
  try {
    await removerFotoDoSite(acesso.ctx);
  } catch (e) {
    logger.error({ tenantId: acesso.ctx.tenantId, erro: nomeDoErro(e), codigo: sqlstateDoErro(e) ?? null }, 'falha ao remover a foto do site');
    return json(500, MSG_SITE.fotoRemoverFalhou);
  }
  return ok();
}
