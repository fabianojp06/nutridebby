import { SeloOffline } from '@/app/p/selo-offline';
import type { MarcaTenant } from '@/modules/plataforma/marca';
import { AtalhoDaConversa } from './atalho-da-conversa';
import { MSG_G } from './textos';

/**
 * Proposta B (13/12/2026; Plano 16 §4.2, RN-225): o cabeçalho claro das cinco seções, no lugar da faixa colorida. Hoje o usa com `data`
 * (a data por extenso acima do h1, RN-220, e o `data-guia="faixa"` do tour, só ali); Jornada, Plano, Exames e Eu, sem `data`: o título da seção (h1), "Acompanhamento com
 * {consultório}" com o logo (US-005, RN-210) e o atalho para a conversa com o contador de novas (RN-473; `null` = sem conversa
 * liberada nem recado, sem atalho). As seções vão para a barra fixa de baixo (NavInferior). Servidor, sem JavaScript.
 */
export function CabecalhoSecao({ marca, titulo, mensagens, data }: { marca: MarcaTenant; titulo: string; mensagens: number | null; data?: string }) {
  return (
    <>
      <header data-guia={data ? 'faixa' : undefined} className="flex items-start justify-between gap-3 px-4 pb-2 pt-4">
        <div className="min-w-0">
          {data && <p className="text-sm text-suave">{data}</p>}
          <h1 className="font-portal-titulo text-2xl font-extrabold wrap-break-word">{titulo}</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-suave">
            {/* eslint-disable-next-line @next/next/no-img-element -- URL assinada de 5 min, sem otimização do Next */}
            {marca.logoUrl && <img src={marca.logoUrl} alt={MSG_G.logo(marca.nome)} className="h-6 w-auto rounded bg-white p-0.5" />}
            <span>{MSG_G.acompanhamento(marca.nome)}</span>
          </p>
        </div>
        {typeof mensagens === 'number' && <AtalhoDaConversa naoLidas={mensagens} />}
      </header>
      <SeloOffline />
    </>
  );
}
