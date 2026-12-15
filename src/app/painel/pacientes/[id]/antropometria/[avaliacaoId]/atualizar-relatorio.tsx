'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CONSULTA_AUTOMATICA } from '@/lib/consulta-automatica';
import { MSG_RELATORIO } from '@/modules/pacientes/relatorio-composicao-regras';

/**
 * Enquanto o relatório é gerado, pergunta só o estado a cada 3 s (por até 2 min; depois, "Está demorando; atualize a página"), numa rota leve, sem auditoria e sem contar
 * como uso da sessão (P12-14); quando muda, recarrega a página uma vez ("Baixar PDF" aparece). Molde de `AtualizarEnquanto`.
 */
export function AtualizarRelatorio({ patientId, avaliacaoId }: { patientId: string; avaliacaoId: string }) {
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
        const r = await fetch(`/api/painel/pacientes/${patientId}/avaliacoes/${avaliacaoId}/relatorio-composicao?estado=1`, CONSULTA_AUTOMATICA);
        if (!ativo || !r.ok) return;
        const { estado } = (await r.json()) as { estado: string };
        if (!ativo || estado === 'gerando') return;
        ativo = false;
        clearInterval(t);
        router.refresh();
      } catch {
        // sem rede: tenta de novo no próximo ciclo
      }
    }, 3000);
    return () => {
      ativo = false;
      clearInterval(t);
    };
  }, [router, patientId, avaliacaoId]);
  return parou ? <span> {MSG_RELATORIO.demorando}</span> : null;
}
