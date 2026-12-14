'use client';

/**
 * Foto aberta na conversa: a miniatura dentro do balão (paciente e painel). Um botão com a foto numa CAIXA FIXA (tamanho
 * independente da foto, `object-cover`), para a imagem carregar sem deslocar a rolagem da conversa; tocar abre o
 * `VisualizadorDeFoto` em tela cheia. Sem `<a>`, `href`, `target` nem `download`: a URL só aparece no `src` do `<img>`.
 *
 * `src` é a URL da rota `/foto` (a rota audita e responde 303 para o arquivo assinado), dada por quem chama — o portal e o
 * painel têm rotas diferentes. Sem `next/image` (guarda em foto-no-balao.test.tsx): a rota é um redirecionamento, não um
 * arquivo estático. Sem JavaScript a miniatura aparece, mas não amplia (decisão do plano §4).
 */
import { useRef, useState } from 'react';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { MSG_MENSAGENS } from '@/modules/mensagens/constantes';
import { VisualizadorDeFoto } from './visualizador-de-foto';

type Textos = Pick<typeof MSG_MENSAGENS.foto, 'verFoto' | 'alt' | 'indisponivel'> & Parameters<typeof VisualizadorDeFoto>[0]['textos'];

const FUSO_PADRAO = 'America/Sao_Paulo';

/** "dd/mm" e "HH:MM" de um instante, no fuso do consultório (RN-06), nunca o do navegador. */
export function diaEHora(instante: Date | string, fuso: string): { dia: string; hora: string } {
  const p = partesNoFuso(new Date(instante), fuso);
  const [, m, d] = p.data.split('-');
  return { dia: `${d}/${m}`, hora: p.hora };
}

export function FotoNoBalao({
  src,
  autor,
  criadaEm,
  fuso = FUSO_PADRAO,
  textos = MSG_MENSAGENS.foto,
  className = '',
  classeCaixa = '',
  classeIndisponivel = '',
  sobreMarca = false,
  focoAoFechar,
}: {
  /** A URL da rota `/foto` da conversa (do portal ou do painel). */
  src: string;
  /** "Você", o nome do profissional ou o primeiro nome do paciente. */
  autor: string;
  criadaEm: Date | string;
  fuso?: string;
  textos?: Textos;
  /** Classes do botão (portal e painel têm estilos diferentes). */
  className?: string;
  /** Classes do `<img>` (a caixa já é fixa; só o que muda por tela). */
  classeCaixa?: string;
  /** Classes do cartão "Foto indisponível". */
  classeIndisponivel?: string;
  /** Balão próprio sobre a marca: liga `data-sobre-marca` (o foco troca de cor, globals.css). */
  sobreMarca?: boolean;
  /** O alvo do foco ao fechar se a miniatura saiu do DOM (ex.: o `li[data-mensagem]`). */
  focoAoFechar?: () => HTMLElement | null;
}) {
  const [falhou, setFalhou] = useState(false);
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const itemDaMensagem = useRef<HTMLElement | null>(null);
  const { dia, hora } = diaEHora(criadaEm, fuso);
  // Um texto só (spec §6.2): o nome do botão é o `alt` do <img> dentro dele ("Ver foto enviada por..."); o título do visualizador é "Foto enviada por...".
  const alt = textos.verFoto(autor, dia, hora);
  const titulo = textos.alt(autor, dia, hora);

  // A caixa fixa vale também para o cartão: a troca por "Foto indisponível" não muda a altura da linha.
  if (falhou) {
    return (
      <div className={`flex h-[150px] w-[210px] max-w-full items-center justify-center rounded-[15px] p-3 text-center text-sm ${classeIndisponivel}`}>{textos.indisponivel}</div>
    );
  }
  return (
    <>
      <button
        ref={botao}
        type="button"
        aria-haspopup="dialog"
        data-sobre-marca={sobreMarca ? '' : undefined}
        onClick={() => {
          itemDaMensagem.current = botao.current?.closest<HTMLElement>('li[data-mensagem]') ?? null;
          setAberto(true);
        }}
        className={`relative block h-[150px] min-h-11 w-[210px] min-w-11 max-w-full overflow-hidden rounded-[15px] p-0 ${className}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a URL é a rota /foto (303 para o arquivo assinado); next/image não vale aqui */}
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFalhou(true)}
          onContextMenu={(e) => e.preventDefault()}
          className={`h-full w-full select-none object-cover [-webkit-touch-callout:none] ${classeCaixa}`}
        />
      </button>
      <VisualizadorDeFoto
        aberto={aberto}
        src={src}
        titulo={titulo}
        textos={textos}
        aoFechar={() => setAberto(false)}
        focoAoFechar={focoAoFechar ?? (() => (botao.current?.isConnected ? botao.current : itemDaMensagem.current))}
      />
    </>
  );
}
