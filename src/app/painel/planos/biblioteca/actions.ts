'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { copiarParaModelos } from '@/modules/biblioteca/usar';
import { PlanoError } from '@/modules/plano-alimentar/erros';

export type CopiaState = { erro?: string };

export async function copiarParaModelosAction(codigo: string): Promise<CopiaState> {
  const { ctx } = await requireNutri('/painel/planos/biblioteca');
  let id: string;
  try {
    ({ id } = await copiarParaModelos(ctx, codigo));
  } catch (e) {
    // plano retirado entre a prévia e o clique: sem revalidar, a tela fica e mostra a mensagem
    if (e instanceof PlanoError) return { erro: Object.values(e.erros)[0] };
    throw e;
  }
  revalidatePath('/painel/planos/modelos');
  redirect(`/painel/planos/modelos/${id}`);
}
