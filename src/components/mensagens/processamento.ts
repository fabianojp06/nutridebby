/**
 * Revisão da T8b (I9; o M4 da T8a sai da T12): enquanto houver anexo em processamento na tela ("Imagem em processamento…",
 * "Enviando foto…"), a consulta leve da contagem (só `{ processando: n }`, sem conteúdo, sem auditRead) a cada 5 s, com
 * teto de 2 min; quando algum termina (a contagem cai), a tela refaz uma vez e a consulta para. Com a aba escondida, a vez é
 * pulada e não conta no teto (rodada da T9): o teto são 2 min de aba visível. Puro (cliente; o `fetch` e a visibilidade entram como parâmetros nos testes). Devolve a função que para.
 */
import { CONSULTA_AUTOMATICA } from '@/lib/consulta-automatica';

export const PROCESSAMENTO_INTERVALO_MS = 5_000;
export const PROCESSAMENTO_TETO_MS = 120_000;

export function acompanharProcessamento(
  url: string,
  total: number,
  refazer: () => void,
  o: { buscar?: (url: string, init?: RequestInit) => Promise<Response>; oculta?: () => boolean } = {},
): () => void {
  const buscar = o.buscar ?? fetch;
  const oculta = o.oculta ?? (() => document.visibilityState === 'hidden');
  let vezes = PROCESSAMENTO_TETO_MS / PROCESSAMENTO_INTERVALO_MS;
  let parado = false;
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const parar = () => {
    parado = true;
    if (relogio !== undefined) clearTimeout(relogio);
    relogio = undefined;
  };
  const vez = async () => {
    relogio = undefined;
    if (!oculta()) {
      vezes--; // rodada da T9 (pendência da T8, M2): a vez com a aba escondida não conta no teto
      try {
        const r = await buscar(url, CONSULTA_AUTOMATICA);
        const json = r.ok ? ((await r.json().catch(() => null)) as { processando?: unknown } | null) : null;
        if (!parado && typeof json?.processando === 'number' && json.processando < total) {
          parar();
          refazer();
          return;
        }
      } catch {
        // rede caída: a próxima vez tenta de novo
      }
    }
    if (!parado && vezes > 0) relogio = setTimeout(vez, PROCESSAMENTO_INTERVALO_MS);
    else parar();
  };
  relogio = setTimeout(vez, PROCESSAMENTO_INTERVALO_MS);
  return parar;
}
