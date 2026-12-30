'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { podeUsar, RecursoForaDoPlano } from '@/modules/planos/recursos';
import { requireNutri } from '@/lib/tenant-session';
import { lerFormularioDoSite, publicarSite, salvarSite, SiteError, tirarDoAr, type EntradaDoSite } from '@/modules/site/site';

const CAMINHO = '/painel/site';

/** Erro: os erros por campo e o que foi digitado (`valores`, o formulário não volta ao padrão); `envio` remonta o editor. */
export type SiteState = { erros?: Record<string, string>; valores?: EntradaDoSite; envio?: number };

/** Sempre diferente do envio anterior, mesmo duas respostas no mesmo milissegundo. */
const proximoEnvio = (prev: { envio?: number }) => Math.max(Date.now(), (prev.envio ?? 0) + 1);

/**
 * Plano 28 (US-560, US-562): "Salvar" e "Publicar site" são o mesmo formulário (o botão leva `intencao`); "Publicar site"
 * salva e publica na mesma ação (SP-D45). O consultório e a usuária são os da sessão (`requireNutri`; a recepção cai em
 * "sem permissão", RN-560). Deu certo → `?ok=salvo|publicado&envio=<n>`.
 */
export async function salvarSiteAction(prev: SiteState, fd: FormData): Promise<SiteState> {
  const { ctx, tenant } = await requireNutri(CAMINHO);
  // fora do plano: de volta à página, que mostra o convite (a aba aberta antes da troca de plano, ou um POST direto)
  if (!podeUsar(tenant, 'site_profissional')) redirect(CAMINHO);
  const publicar = fd.get('intencao') === 'publicar';
  const valores = lerFormularioDoSite(fd);
  try {
    if (publicar) await publicarSite(ctx, valores);
    else await salvarSite(ctx, valores);
  } catch (e) {
    if (e instanceof SiteError) return { erros: e.erros, valores, envio: proximoEnvio(prev) };
    if (e instanceof RecursoForaDoPlano) redirect(CAMINHO); // o plano mudou durante a gravação (conferido de novo sob a trava)
    throw e;
  }
  revalidatePath(CAMINHO, 'layout');
  redirect(`${CAMINHO}?ok=${publicar ? 'publicado' : 'salvo'}&envio=${proximoEnvio(prev)}`);
}

/**
 * "Tirar do ar" (com confirmação na tela). O retorno vai com `n=`, não com `envio=`: o editor não remonta e o que está
 * digitado e ainda não foi salvo continua nos campos (como na troca da foto).
 */
export async function tirarDoArAction(): Promise<void> {
  const { ctx } = await requireNutri(CAMINHO);
  await tirarDoAr(ctx);
  revalidatePath(CAMINHO, 'layout');
  redirect(`${CAMINHO}?ok=retirado&n=${Date.now()}`);
}
