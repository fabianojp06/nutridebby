'use client';

import { useActionState } from 'react';
import { Botao } from '@/components/ui/botao';
import { MSG_AVISO_PLANO_WHATSAPP } from '@/modules/notificacoes/aviso-plano';
import type { AvisoWhatsappState } from './actions';

/**
 * PD-134 (Opção A): o botão "Avisar por WhatsApp" do plano publicado. `bloqueio`: o motivo (ou o limite de 6 h) que a página
 * já conhece — o botão nasce desabilitado e o texto fica ligado a ele (`aria-describedby`). O servidor confere tudo de novo.
 */
export function BotaoAvisarWhatsapp({ acao, bloqueio }: { acao: (s: AvisoWhatsappState) => Promise<AvisoWhatsappState>; bloqueio: string | null }) {
  const [state, action, pendente] = useActionState(acao, {});
  return (
    <form action={action} className="space-y-1">
      <Botao variante="secundario" disabled={pendente || !!bloqueio} aria-describedby={bloqueio ? 'aviso-whatsapp-motivo' : undefined}>
        {pendente ? MSG_AVISO_PLANO_WHATSAPP.enviando : MSG_AVISO_PLANO_WHATSAPP.botao}
      </Botao>
      {bloqueio && <p id="aviso-whatsapp-motivo" className="text-sm text-suave">{bloqueio}</p>}
      {state.erro && <p role="alert" className="text-sm text-erro">{state.erro}</p>}
      {state.ok && <p role="status" className="text-sm text-ok">{state.ok}</p>}
    </form>
  );
}
