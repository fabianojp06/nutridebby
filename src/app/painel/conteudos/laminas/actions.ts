'use server';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_LAMINA } from '@/modules/conteudo/lamina-modelos';
import { pedirLamina } from '@/modules/conteudo/lamina-pedido';

/** O estado da tela da lâmina: os erros por campo (chaves do formulário) ou o conteúdo que está sendo gerado. */
export type LaminaState = { erros?: Record<string, string>; gerando?: string };

/** O JSON do formulário tem teto (o limite de cada campo vem depois, na validação): 7 blocos no máximo, bem abaixo disto. */
const JSON_MAX = 64 * 1024;

/**
 * "Gerar lâmina em PDF" (PD-136): só a nutricionista (requireNutri; a recepção é negada, como nos Conteúdos). O modelo vem
 * da URL (ligado no `bind`), nunca do formulário; o texto, do campo `lamina` (JSON montado pelo formulário); `conteudo`, o
 * rascunho da tentativa anterior desta tela (reaproveitado só se ainda for orientação em rascunho sem PDF). A validação é
 * do servidor; a geração, do worker — a tela acompanha o estado.
 */
export async function gerarLaminaAction(modeloId: string, _prev: LaminaState, fd: FormData): Promise<LaminaState> {
  const { ctx } = await requireNutri(`/painel/conteudos/laminas/${modeloId}`);
  const texto = fd.get('lamina');
  let bruto: unknown = null;
  if (typeof texto === 'string' && texto.length <= JSON_MAX) {
    try {
      bruto = JSON.parse(texto);
    } catch {
      bruto = null;
    }
  }
  if (!bruto || typeof bruto !== 'object') return { erros: { geral: MSG_LAMINA.formulario } };
  const r = await pedirLamina(ctx, modeloId, bruto, { reaproveitar: fd.get('conteudo') });
  if (!r.ok) return { erros: r.erros };
  return { gerando: r.contentId };
}
