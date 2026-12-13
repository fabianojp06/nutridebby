import Link from 'next/link';
import { SeloOffline } from '@/app/p/selo-offline';
import { MSG_G } from '@/components/portal/textos';
import { MSG_PORTAL_MENSAGENS } from '@/modules/mensagens/constantes';
import type { MarcaTenant } from '@/modules/plataforma/marca';

/**
 * Proposta B (tela Hoje): o cabeçalho claro — a data, "Bom dia, {primeiro nome}" (h1; saudação e dia no fuso do
 * consultório, RN-196) e o atalho para a conversa com o contador de novas (só com conversa liberada ou recado, RN-473).
 * Substitui a faixa colorida só nesta tela; `data-guia="faixa"` (o passo do tour) e "Acompanhamento com {consultório}" (US-005, RN-210)
 * continuam. O contador não depende só de cor: o número está escrito e o nome acessível o diz ("Mensagens, 2 não lidas").
 */
export function CabecalhoHoje({ marca, titulo, data, mensagens }: { marca: MarcaTenant; titulo: string; data: string; mensagens: number | null }) {
  const E = MSG_PORTAL_MENSAGENS.entrada;
  return (
    <>
      <header data-guia="faixa" className="flex items-start justify-between gap-3 px-4 pb-2 pt-4">
        <div className="min-w-0">
          <p className="text-sm text-suave">{data}</p>
          <h1 className="font-portal-titulo text-2xl font-extrabold wrap-break-word">{titulo}</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-suave">
            {/* eslint-disable-next-line @next/next/no-img-element -- URL assinada de 5 min, sem otimização do Next */}
            {marca.logoUrl && <img src={marca.logoUrl} alt={MSG_G.logo(marca.nome)} className="h-6 w-auto rounded bg-white p-0.5" />}
            <span>{MSG_G.acompanhamento(marca.nome)}</span>
          </p>
        </div>
        {typeof mensagens === 'number' && (
          <Link
            href="/p/mensagens"
            prefetch={false}
            aria-label={mensagens > 0 ? E.aria(mensagens) : E.rotulo}
            className="relative flex size-12 shrink-0 items-center justify-center rounded-full border border-borda bg-cartao text-texto"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 5h16v11H9l-5 4z" />
            </svg>
            {mensagens > 0 && (
              <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-borda bg-erro px-1 text-xs font-bold text-cartao">
                {mensagens}
              </span>
            )}
          </Link>
        )}
      </header>
      <SeloOffline />
    </>
  );
}
