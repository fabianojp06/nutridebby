import type { TenantContext } from '@/db/tenant';
import type { IdDoModelo } from '@/modules/conteudo/lamina-modelos';
import { lerLamina, type EstadoDaLamina } from '@/modules/conteudo/lamina-pedido';

export type LaminaDoConteudo = { estado: EstadoDaLamina; modelo: IdDoModelo | null };
const NADA: LaminaDoConteudo = { estado: 'nenhum', modelo: null };

/**
 * O estado da lâmina para a PÁGINA do conteúdo (molde de `lerEstadoDoRelatorio`): se não der para ler o pg-boss (ou demorar
 * mais de 1,5 s), a página aparece sem ele — nunca derruba nem segura a tela do conteúdo.
 */
export async function lerEstadoDaLamina(ctx: TenantContext, contentId: string): Promise<LaminaDoConteudo> {
  const limite = new Promise<LaminaDoConteudo>((resolve) => setTimeout(() => resolve(NADA), 1500).unref?.());
  const lido = lerLamina(ctx, contentId).catch(() => NADA);
  return Promise.race([lido, limite]);
}
