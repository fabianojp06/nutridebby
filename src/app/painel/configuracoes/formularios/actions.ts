'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { TIPOS_DE_FORMULARIO, type TipoDeFormulario } from '@/db/schema';
import { getBoss } from '@/jobs/boss';
import { requireNutri } from '@/lib/tenant-session';
import { FormularioIndisponivelError, pedirFormulario } from '@/modules/formularios/formularios';
import { ancoraDaLinha, TELA_FORMULARIOS } from './url';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Plano 29 (US-603, US-604, RN-622): "Gerar PDF" e "Tentar de novo" (um formulário POST por linha, funciona sem
 * JavaScript). Pede o PDF (`pedirFormulario`: confere o modelo, grava `pendente` e enfileira o job) e volta à própria tela
 * com a âncora da linha — o foco volta a ela — e um `?envio=` novo (o mesmo pedido repetido leva à mesma URL a menos dele).
 * Modelo que não pode ser impresso (arquivado, sugestão da IA não aprovada, de outro consultório) volta com `?modelo=`, que a
 * tela mostra como "indisponível"; nada da URL vai para a tela como veio (id que não é id vira um marcador fixo).
 */
export async function pedirFormularioAction(fd: FormData): Promise<void> {
  const { ctx } = await requireNutri(TELA_FORMULARIOS);
  const tipoBruto = fd.get('tipo');
  const modeloBruto = fd.get('modelo');
  const tipo = typeof tipoBruto === 'string' && (TIPOS_DE_FORMULARIO as readonly string[]).includes(tipoBruto) ? (tipoBruto as TipoDeFormulario) : null;
  const modeloId = typeof modeloBruto === 'string' && modeloBruto !== '' ? modeloBruto : null;
  let indisponivel = !tipo;
  if (tipo) {
    try {
      await pedirFormulario(ctx, { tipo, modeloId }, { boss: await getBoss() });
    } catch (e) {
      if (!(e instanceof FormularioIndisponivelError)) throw e;
      indisponivel = true;
    }
  }
  const envio = Date.now();
  revalidatePath(TELA_FORMULARIOS);
  if (indisponivel) redirect(`${TELA_FORMULARIOS}?modelo=${modeloId && UUID.test(modeloId) ? modeloId : 'indisponivel'}&envio=${envio}`);
  redirect(`${TELA_FORMULARIOS}?envio=${envio}#${ancoraDaLinha(modeloId)}`);
}
