'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { arquivarModeloMeta, incluirSugestoes, ModeloMetaError, salvarModeloMeta } from '@/modules/metas/modelos';

const LISTA = '/painel/metas';

export type ModeloMetaState = { erros?: Record<string, string> };

/** US-527: o editor do modelo; o módulo confere tudo (os textos da spec) antes de gravar. Sucesso: "Modelo salvo." no topo da lista. */
export async function salvarModeloMetaAction(id: string | null, _prev: ModeloMetaState, formData: FormData): Promise<ModeloMetaState> {
  const { ctx } = await requireNutri(id ? `${LISTA}/${id}` : `${LISTA}/novo`);
  try {
    await salvarModeloMeta(ctx, id, {
      titulo: formData.get('titulo') ?? undefined,
      comoFazer: formData.get('comoFazer') ?? undefined,
      categoria: formData.get('categoria') ?? undefined,
      lembreteSugerido: formData.get('lembreteSugerido') ?? undefined,
    });
  } catch (e) {
    if (e instanceof ModeloMetaError) return { erros: e.erros };
    throw e;
  }
  revalidatePath(LISTA);
  redirect(`${LISTA}?ok=salvo`);
}

/** US-527 "Arquivar": "Modelo arquivado." no topo da lista — só quando algum foi arquivado (o segundo clique volta sem aviso). */
export async function arquivarModeloMetaAction(id: string): Promise<void> {
  const { ctx } = await requireNutri(LISTA);
  const arquivou = await arquivarModeloMeta(ctx, id);
  revalidatePath(LISTA);
  redirect(arquivou ? `${LISTA}?ok=arquivado` : LISTA);
}

/** RN-545 "Incluir sugestões": as 6 metas da §6.3, uma vez; a lista volta com elas (e sem o botão). */
export async function incluirSugestoesAction(): Promise<void> {
  const { ctx } = await requireNutri(LISTA);
  await incluirSugestoes(ctx);
  revalidatePath(LISTA);
  redirect(LISTA);
}
