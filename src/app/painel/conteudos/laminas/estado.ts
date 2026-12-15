import type { TenantContext } from '@/db/tenant';
import { estadoDaLamina, type EstadoDaLamina } from '@/modules/conteudo/lamina-pedido';

/**
 * O estado da lâmina para a PÁGINA do conteúdo (molde de `lerEstadoDoRelatorio`): se não der para ler o pg-boss (ou demorar
 * mais de 1,5 s), a página aparece sem ele — nunca derruba nem segura a tela do conteúdo.
 */
export async function lerEstadoDaLamina(ctx: TenantContext, contentId: string): Promise<EstadoDaLamina> {
  const limite = new Promise<EstadoDaLamina>((resolve) => setTimeout(() => resolve('nenhum'), 1500).unref?.());
  const lido = estadoDaLamina(ctx, contentId).catch(() => 'nenhum' as const);
  return Promise.race([lido, limite]);
}
