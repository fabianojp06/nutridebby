import { SeloOffline } from '@/app/p/selo-offline';
import { FocarTitulo } from './focar-titulo';
import { MSG_G } from './textos';
import { Voltar } from './voltar';

/**
 * Plano 16 (§4.2): cabeçalho compacto das telas de detalhe — "Voltar" e o título, sem a lista de seções (a seção continua
 * marcada para quem volta). Layout B (Plano 26): pele clara, a mesma do cabeçalho da conversa (`bg-fundo`, sem `bg-faixa` nem
 * `data-sobre-marca`), fixa no topo ao rolar
 * (`data-cabecalho-fixo`: o globals.css dá `scroll-padding-top`, o foco e as âncoras não ficam sob ele, WCAG 2.4.11). `seloOffline={false}` (Plano 25, /p/mensagens): a tela nunca vem de cópia guardada, e o selo
 * "exibindo última versão" seria falso.
 */
export function CabecalhoDetalhe({ titulo, voltar, seloOffline = true }: { titulo: string; voltar: { href: string; secao: string }; seloOffline?: boolean }) {
  return (
    <>
      <header className="sticky top-0 z-10 flex items-center gap-1 border-b border-borda bg-fundo px-2 py-2 text-texto" data-cabecalho-fixo="">
        <Voltar href={voltar.href} rotulo={MSG_G.voltarPara(voltar.secao)} />
        <h1 id="titulo-da-tela" tabIndex={-1} className="font-portal-titulo text-xl font-extrabold">
          {titulo}
        </h1>
      </header>
      {seloOffline && <SeloOffline />}
      <FocarTitulo />
    </>
  );
}
