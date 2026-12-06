'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CONSULTA_AUTOMATICA } from '@/lib/consulta-automatica';
import { MSG_GOOGLE } from '@/modules/google-agenda/constantes';
import { comOk } from './url';

type Situacao = { estado: 'nao_conectado' | 'ativa' | 'reconectar' | 'desconectando'; ultimoEnvioEm: string | null };

/**
 * Plano 29 (spec §4.2, §7): molde `AtualizarEnquanto` — a cada 3 s, por até 60 s, consulta só a situação da conexão
 * (`GET /api/painel/google-agenda/situacao`, sem auditoria e sem contar como uso da sessão, P12-14). `envio`: depois do
 * "Enviar agora", recarrega quando o último envio mudar; `desconectando`: quando a conexão some, volta à tela com "Google
 * Agenda desconectado." (a sessão pode ter outro estado: só recarrega). No teto, o texto de demora numa região `role="status"`.
 */
export function AtualizarConexao({ modo, ultimoEnvioEm }: { modo: 'envio' | 'desconectando'; ultimoEnvioEm: string | null }) {
  const router = useRouter();
  const [demora, setDemora] = useState(false);
  useEffect(() => {
    let n = 0;
    let ativo = true;
    const t = setInterval(async () => {
      if (++n >= 20) {
        clearInterval(t);
        if (ativo) setDemora(true);
      }
      try {
        const r = await fetch('/api/painel/google-agenda/situacao', CONSULTA_AUTOMATICA);
        if (!ativo || !r.ok) return;
        const s = (await r.json()) as Situacao;
        if (modo === 'desconectando') {
          if (s.estado === 'desconectando') return;
          ativo = false;
          clearInterval(t);
          if (s.estado === 'nao_conectado') router.replace(comOk('desconectado'));
          else router.refresh();
        } else {
          if (s.ultimoEnvioEm === ultimoEnvioEm) return;
          ativo = false;
          clearInterval(t);
          router.refresh();
        }
      } catch {
        // sem rede: tenta de novo no próximo ciclo
      }
    }, 3000);
    return () => {
      ativo = false;
      clearInterval(t);
    };
  }, [router, modo, ultimoEnvioEm]);
  return (
    <p role="status" className={demora ? 'text-suave' : undefined}>
      {demora ? MSG_GOOGLE.demora : ''}
    </p>
  );
}
