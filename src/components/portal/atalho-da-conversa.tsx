import Link from 'next/link';
import { MSG_PORTAL_MENSAGENS } from '@/modules/mensagens/constantes';

/**
 * Proposta B (RN-220, RN-473): o atalho para a conversa com o contador de novas, no canto do cabeçalho de Hoje e das seções
 * (CabecalhoSecao). Círculo de 48 px, sem prefetch. O contador não depende só de cor: o número está escrito
 * e o nome acessível o diz ("Mensagens, 2 não lidas"). O chamador só o desenha com conversa liberada ou recado.
 */
export function AtalhoDaConversa({ naoLidas }: { naoLidas: number }) {
  const E = MSG_PORTAL_MENSAGENS.entrada;
  return (
    <Link
      href="/p/mensagens"
      prefetch={false}
      aria-label={naoLidas > 0 ? E.aria(naoLidas) : E.rotulo}
      className="relative flex size-12 shrink-0 items-center justify-center rounded-full border border-borda bg-cartao text-texto"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 5h16v11H9l-5 4z" />
      </svg>
      {naoLidas > 0 && (
        <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-borda bg-erro px-1 text-xs font-bold text-cartao">
          {naoLidas}
        </span>
      )}
    </Link>
  );
}
