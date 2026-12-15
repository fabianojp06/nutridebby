'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CONSULTA_AUTOMATICA } from '@/lib/consulta-automatica';
import { MSG_LAMINA } from '@/modules/conteudo/lamina-modelos';

/**
 * Enquanto a lâmina é gerada, pergunta só o estado a cada 3 s (por até 2 min; depois, "Está demorando…"), numa rota leve,
 * sem auditoria e sem contar como uso da sessão (P12-14). Quando sai de "gerando": `aoTerminar(estado)` (a tela da lâmina
 * leva ao conteúdo ou mostra a recusa) ou, sem ele, recarrega a página uma vez (a tela do conteúdo). Molde de
 * `AtualizarRelatorio` (relatório de composição).
 */
export function AtualizarLamina({ contentId, aoTerminar }: { contentId: string; aoTerminar?: (estado: string) => void }) {
  const router = useRouter();
  const [parou, setParou] = useState(false);
  useEffect(() => {
    let n = 0;
    let ativo = true;
    const t = setInterval(async () => {
      if (++n >= 40) {
        clearInterval(t);
        if (ativo) setParou(true);
      }
      try {
        const r = await fetch(`/api/painel/conteudos/${contentId}/lamina`, CONSULTA_AUTOMATICA);
        if (!ativo || !r.ok) return;
        const { estado } = (await r.json()) as { estado: string };
        if (!ativo || estado === 'gerando') return;
        ativo = false;
        clearInterval(t);
        if (aoTerminar) aoTerminar(estado);
        else router.refresh();
      } catch {
        // sem rede: tenta de novo no próximo ciclo
      }
    }, 3000);
    return () => {
      ativo = false;
      clearInterval(t);
    };
  }, [router, contentId, aoTerminar]);
  return parou ? <span> {MSG_LAMINA.demorando}</span> : null;
}
