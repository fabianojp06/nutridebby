import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';

/**
 * (integração, Task 8) A recusa do "Cancelar a renovação" e do "Desfazer o cancelamento" volta à página `/conta/pagamento`
 * por um código fixo em `?recusa=` (a frase nunca vai na URL; código estranho não mostra nada).
 */
const RECUSAS = {
  'so-nutri': M.soANutricionista,
  'so-ativa': M.cancelarSoNaAtiva,
  'sem-cancelamento': M.semCancelamento,
  'fora-do-prazo': M.desfazerForaDoPrazo,
  'tente-de-novo': M.tenteDeNovo,
} as const;
type Codigo = keyof typeof RECUSAS;

/** O código da frase devolvida pelo módulo; frase fora da lista vira o "tente de novo". */
export function codigoDaRecusa(erro: string): Codigo {
  const achado = (Object.keys(RECUSAS) as Codigo[]).find((c) => RECUSAS[c] === erro);
  return achado ?? 'tente-de-novo';
}

/** A frase do código lido da URL (`searchParams.recusa`); qualquer outra coisa, `null`. */
export function recusaDoCodigo(c: unknown): string | null {
  return typeof c === 'string' && Object.hasOwn(RECUSAS, c) ? RECUSAS[c as Codigo] : null;
}
