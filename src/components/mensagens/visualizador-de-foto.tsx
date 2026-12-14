'use client';

/**
 * Foto aberta na conversa: o visualizador em tela cheia, com zoom (paciente e painel). Pares: foto-no-balao.tsx (a miniatura
 * que abre) e zoom-estado.ts (a conta do zoom, pura e testada).
 *
 * DESVIO DO `<Dialogo>` (EP-D42, src/components/dialogo.tsx), de propósito: o `<Dialogo>` compartilhado é um cartão com
 * título, corpo que rola e rodapé fixos (`max-h` de 100dvh − 2rem, largura de 32rem, `p-6`, cantos redondos). Uma foto em
 * tela cheia, sobre fundo ~95% preto, com palco que não rola e gestos de pinça/arrasto, não cabe nesse molde, e uma variante
 * "tela cheia" dentro do `<Dialogo>` mexeria em todos os diálogos do painel e do portal. Por isso este é um `<dialog>` nativo
 * próprio, mas com o MESMO contrato de foco e fechamento do `<Dialogo>`: `showModal()` (foco preso, fundo inerte), foco
 * inicial no elemento `data-foco-inicial` (aqui, "Fechar"), `Esc` pelo evento `cancel`, e o foco de volta a quem abriu pelas
 * mesmas decisões de src/components/dialogo-fechar.ts (`aoFecharPeloNavegador`, `devolveFocoAoDesmontar`,
 * `alvoDoFocoAoFechar`).
 *
 * Sem botão de baixar nem de compartilhar, e sem link para a imagem (a URL é só do `src` do `<img>`). Menu de contexto,
 * arrastar a imagem e seleção ficam desligados — só dissuasão: captura de tela e as ferramentas do navegador continuam
 * possíveis (plano-foto-na-conversa §9, risco 5).
 *
 * Cores: tela cheia escura nos dois temas (a foto pede fundo escuro), então o fundo é um `rgb()` literal (como o `backdrop`
 * do `<Dialogo>`) e o texto/controles são brancos, sem token do tema.
 */
import { useCallback, useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { MSG_MENSAGENS } from '@/modules/mensagens/constantes';
import { alvoDoFocoAoFechar, aoFecharPeloNavegador, devolveFocoAoDesmontar } from '@/components/dialogo-fechar';
import {
  ESCALA_MAX,
  ESTADO_INICIAL,
  alternarDuplo,
  ampliarUmPasso,
  aoRolarComCtrl,
  aoTeclar,
  arrastar,
  dedosDe,
  foraDaImagem,
  pinca,
  porcentagem,
  reduzirUmPasso,
  semZoom,
  type Caixa,
  type Dedos,
  type Estado,
  type Ponto,
} from './zoom-estado';

export type TextosDoVisualizador = Pick<typeof MSG_MENSAGENS.foto, 'fechar' | 'ampliar' | 'reduzir' | 'ajustar' | 'zoom' | 'dica' | 'carregando' | 'indisponivel'>;

/** Dois toques até 300 ms e 30 px de distância são um toque duplo; mexer mais de 10 px ou segurar mais de 500 ms não é toque. */
const DUPLO_MS = 300;
const DUPLO_PX = 30;
const TOQUE_PX = 10;
const TOQUE_MS = 500;

const BOTAO =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-[rgb(255_255_255/0.16)] px-4 font-semibold text-white hover:bg-[rgb(255_255_255/0.28)] aria-disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export function VisualizadorDeFoto({
  aberto,
  src,
  titulo,
  aoFechar,
  textos = MSG_MENSAGENS.foto,
  focoAoFechar,
}: {
  aberto: boolean;
  /** A URL da rota `/foto` (a mesma da miniatura), dada por quem chama. */
  src: string;
  /** O nome do diálogo e o `alt` da foto, ex.: "Foto enviada por Você em 12/12 às 10:30". */
  titulo: string;
  aoFechar: () => void;
  textos?: TextosDoVisualizador;
  /** O alvo do foco ao fechar quando o elemento que abriu saiu do DOM (ex.: o `li[data-mensagem]`). */
  focoAoFechar?: () => HTMLElement | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const anterior = useRef<HTMLElement | null>(null);
  const abertoAgora = useRef(aberto);
  const aoFecharAgora = useRef(aoFechar);
  const focoAoFecharAgora = useRef(focoAoFechar);
  const devolvido = useRef(false);
  const idTitulo = `${useId()}-titulo`;
  const idDica = `${useId()}-dica`;
  const [anuncio, setAnuncio] = useState('');

  useEffect(() => {
    aoFecharAgora.current = aoFechar;
    focoAoFecharAgora.current = focoAoFechar;
  }, [aoFechar, focoAoFechar]);

  const devolverFoco = useRef(() => {
    if (devolvido.current) return;
    devolvido.current = true;
    const volta = anterior.current;
    anterior.current = null;
    alvoDoFocoAoFechar<HTMLElement>(volta, focoAoFecharAgora.current)?.focus();
  });

  // O pai desmontou o visualizador aberto: o `close` não dispara, e o foco volta pela limpeza.
  useEffect(() => {
    const d = ref.current;
    const devolver = devolverFoco.current;
    return () => {
      if (devolveFocoAoDesmontar({ aberto: abertoAgora.current, conectado: d?.isConnected ?? false, devolvido: devolvido.current })) devolver();
    };
  }, []);

  useEffect(() => {
    abertoAgora.current = aberto;
    const d = ref.current;
    if (!d) return;
    if (aberto && !d.open) {
      const ativo = document.activeElement;
      anterior.current = ativo instanceof HTMLElement && ativo !== document.body ? ativo : null;
      devolvido.current = false;
      d.showModal();
      d.querySelector<HTMLElement>('[data-foco-inicial]')?.focus();
    } else if (!aberto && d.open) {
      d.close();
    }
  }, [aberto]);

  // Rolagem do fundo travada enquanto aberto (o modal deixa o fundo inerte, mas a roda e o arrastar ainda rolariam a página).
  useEffect(() => {
    if (!aberto) return;
    const { body, documentElement: html } = document;
    const antes = { body: body.style.overflow, html: html.style.overflow };
    body.style.overflow = 'hidden';
    html.style.overflow = 'hidden';
    return () => {
      body.style.overflow = antes.body;
      html.style.overflow = antes.html;
    };
  }, [aberto]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={idTitulo}
      aria-describedby={idDica}
      onCancel={(e) => {
        e.preventDefault(); // Esc: quem controla `aberto` fecha (e o foco volta pelo onClose)
        aoFecharAgora.current();
      }}
      onClose={() => {
        const acao = aoFecharPeloNavegador({ ocupado: false, aberto: abertoAgora.current });
        if (acao.devolverFoco) devolverFoco.current();
        if (acao.avisar) aoFecharAgora.current();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className="m-0 h-dvh max-h-none w-dvw max-w-none select-none overflow-hidden overscroll-contain bg-[rgb(0_0_0/0.95)] p-0 text-white [-webkit-touch-callout:none] backdrop:bg-transparent open:flex open:flex-col"
    >
      <h2 id={idTitulo} className="sr-only">
        {titulo}
      </h2>
      {aberto && <Conteudo src={src} titulo={titulo} textos={textos} idDica={idDica} aoFechar={() => aoFecharAgora.current()} aoAnunciar={setAnuncio} />}
      <p role="status" className="sr-only">
        {aberto ? anuncio : ''}
      </p>
    </dialog>
  );
}

/** Montado só com o visualizador aberto: o estado do zoom nasce em 1x a cada abertura e a foto só carrega então. */
function Conteudo({
  src,
  titulo,
  textos,
  idDica,
  aoFechar,
  aoAnunciar,
}: {
  src: string;
  titulo: string;
  textos: TextosDoVisualizador;
  idDica: string;
  aoFechar: () => void;
  aoAnunciar: (texto: string) => void;
}) {
  const [estado, setEstado] = useState<Estado>(ESTADO_INICIAL);
  /** Transição só nos botões e no teclado; durante o gesto, o transform acompanha o dedo sem atraso. */
  const [suave, setSuave] = useState(false);
  const [carregou, setCarregou] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const palco = useRef<HTMLDivElement>(null);
  const imagem = useRef<HTMLImageElement>(null);
  const estadoRef = useRef<Estado>(ESTADO_INICIAL);
  const dedos = useRef(new Map<number, Ponto>());
  const gesto = useRef<{ base: Estado; inicio: Dedos | null; ultimo: Ponto; origem: Ponto; t0: number; toque: boolean }>({
    base: ESTADO_INICIAL,
    inicio: null,
    ultimo: { x: 0, y: 0 },
    origem: { x: 0, y: 0 },
    t0: 0,
    toque: false,
  });
  const ultimoToque = useRef<{ t: number; x: number; y: number } | null>(null);

  const aplicar = useCallback((novo: Estado, comTransicao = false) => {
    estadoRef.current = novo;
    setSuave(comTransicao);
    setEstado(novo);
  }, []);

  /** O palco (tamanho em 1x e posição), medido na hora do gesto. */
  const medir = useCallback((): { caixa: Caixa; esq: number; topo: number } => {
    const r = palco.current?.getBoundingClientRect();
    return { caixa: { largura: r?.width ?? 0, altura: r?.height ?? 0 }, esq: r?.left ?? 0, topo: r?.top ?? 0 };
  }, []);
  /** Pixels de tela → pixels em volta do centro do palco. */
  const doCentro = useCallback(
    (cx: number, cy: number): Ponto => {
      const { caixa, esq, topo } = medir();
      return { x: cx - esq - caixa.largura / 2, y: cy - topo - caixa.altura / 2 };
    },
    [medir],
  );

  // Ctrl/Cmd + roda amplia; no iOS, a pinça da página (gesturestart/gesturechange) não pode mexer no zoom da página.
  // Ouvintes nativos e não passivos: o `onWheel` do React é passivo e não aceita `preventDefault`.
  useEffect(() => {
    const el = palco.current;
    if (!el) return;
    const roda = (e: WheelEvent) => {
      e.preventDefault();
      if (!e.ctrlKey && !e.metaKey) return;
      const { caixa } = medir();
      aplicar(aoRolarComCtrl(estadoRef.current, e.deltaY, doCentro(e.clientX, e.clientY), caixa));
    };
    const gestoDoSafari = (e: Event) => e.preventDefault();
    el.addEventListener('wheel', roda, { passive: false });
    el.addEventListener('gesturestart', gestoDoSafari);
    el.addEventListener('gesturechange', gestoDoSafari);
    return () => {
      el.removeEventListener('wheel', roda);
      el.removeEventListener('gesturestart', gestoDoSafari);
      el.removeEventListener('gesturechange', gestoDoSafari);
    };
  }, [aplicar, doCentro, medir]);

  const aoApertar = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesto.current;
    if (dedos.current.size === 2) {
      const [a, b] = [...dedos.current.values()];
      g.base = estadoRef.current;
      g.inicio = dedosDe(doCentro(a.x, a.y), doCentro(b.x, b.y));
      g.toque = false;
    } else if (dedos.current.size === 1) {
      g.inicio = null;
      g.ultimo = { x: e.clientX, y: e.clientY };
      g.origem = { x: e.clientX, y: e.clientY };
      g.t0 = e.timeStamp;
      g.toque = true;
    }
  };

  const aoMover = (e: PointerEvent<HTMLDivElement>) => {
    if (!dedos.current.has(e.pointerId)) return;
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesto.current;
    const { caixa } = medir();
    if (dedos.current.size >= 2 && g.inicio) {
      const [a, b] = [...dedos.current.values()];
      aplicar(pinca(g.base, g.inicio, dedosDe(doCentro(a.x, a.y), doCentro(b.x, b.y)), caixa));
    } else if (dedos.current.size === 1) {
      if (Math.hypot(e.clientX - g.origem.x, e.clientY - g.origem.y) > TOQUE_PX) g.toque = false;
      const novo = arrastar(estadoRef.current, e.clientX - g.ultimo.x, e.clientY - g.ultimo.y, caixa);
      g.ultimo = { x: e.clientX, y: e.clientY };
      if (novo !== estadoRef.current) aplicar(novo);
    }
  };

  const aoSoltar = (e: PointerEvent<HTMLDivElement>) => {
    if (!dedos.current.delete(e.pointerId)) return;
    const g = gesto.current;
    if (dedos.current.size === 1) {
      // sobrou um dedo depois da pinça: ele continua arrastando, sem pulo
      const [resto] = [...dedos.current.values()];
      g.inicio = null;
      g.ultimo = resto;
      g.origem = resto;
      g.toque = false;
      return;
    }
    if (dedos.current.size > 0) return;
    g.inicio = null;
    const foiToque = e.type === 'pointerup' && g.toque && e.timeStamp - g.t0 < TOQUE_MS;
    g.toque = false;
    if (!foiToque) return;
    const anteriorToque = ultimoToque.current;
    if (anteriorToque && e.timeStamp - anteriorToque.t < DUPLO_MS && Math.hypot(e.clientX - anteriorToque.x, e.clientY - anteriorToque.y) < DUPLO_PX) {
      ultimoToque.current = null;
      aplicar(alternarDuplo(estadoRef.current, doCentro(e.clientX, e.clientY), medir().caixa), true);
      return;
    }
    ultimoToque.current = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    // toque no fundo, fora da imagem, só com zoom em 1x
    const { caixa, esq, topo } = medir();
    const img = imagem.current;
    if (semZoom(estadoRef.current) && foraDaImagem({ x: e.clientX - esq, y: e.clientY - topo }, caixa, { largura: img?.naturalWidth ?? 0, altura: img?.naturalHeight ?? 0 })) aoFechar();
  };

  // As teclas valem no <dialog> inteiro (depois de clicar ou arrastar o palco, o foco fica no próprio <dialog>, fora da div interna).
  useEffect(() => {
    const d = palco.current?.closest('dialog');
    if (!d) return;
    const aoTeclarNoVisualizador = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return; // Ctrl/Cmd + "+"/"-" é o zoom do navegador
      const novo = aoTeclar(estadoRef.current, e.key, medir().caixa);
      if (!novo) return;
      e.preventDefault();
      aplicar(novo, true);
    };
    d.addEventListener('keydown', aoTeclarNoVisualizador);
    return () => d.removeEventListener('keydown', aoTeclarNoVisualizador);
  }, [aplicar, medir]);

  // A região viva fica sempre montada no <dialog> (pai); aqui só se manda o texto do zoom.
  useEffect(() => {
    aoAnunciar(textos.zoom(porcentagem(estado.escala)));
  }, [estado.escala, textos, aoAnunciar]);

  const mover = estado.escala > 1;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 p-3">
        <button type="button" className={BOTAO} aria-disabled={estado.escala <= 1 || undefined} onClick={() => aplicar(reduzirUmPasso(estadoRef.current, medir().caixa), true)}>
          {textos.reduzir}
        </button>
        <button type="button" className={BOTAO} aria-disabled={estado.escala >= ESCALA_MAX || undefined} onClick={() => aplicar(ampliarUmPasso(estadoRef.current, medir().caixa), true)}>
          {textos.ampliar}
        </button>
        <button type="button" className={BOTAO} aria-disabled={estado.escala <= 1 || undefined} onClick={() => aplicar(ESTADO_INICIAL, true)}>
          {textos.ajustar}
        </button>
        <button type="button" className={BOTAO} data-foco-inicial="" onClick={aoFechar}>
          {textos.fechar}
        </button>
      </div>
      <div
        ref={palco}
        className={`relative min-h-0 flex-1 touch-none overflow-hidden overscroll-contain ${mover ? 'cursor-grab' : 'cursor-default'}`}
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a URL é a rota /foto (303 para o arquivo assinado); next/image não vale aqui (plano-foto-na-conversa §9) */}
        <img
          ref={imagem}
          src={src}
          alt={titulo}
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setCarregou(true)}
          onError={() => setFalhou(true)}
          className={`absolute inset-0 h-full w-full select-none object-contain will-change-transform [-webkit-touch-callout:none] ${suave ? 'transition-transform duration-150 motion-reduce:transition-none' : ''} ${falhou ? 'invisible' : ''}`}
          style={{ transform: `translate3d(${estado.x}px, ${estado.y}px, 0) scale(${estado.escala})` }}
        />
        {!carregou && !falhou && <p className="pointer-events-none absolute inset-0 flex items-center justify-center">{textos.carregando}</p>}
        {falhou && (
          <p role="alert" className="pointer-events-none absolute inset-0 flex items-center justify-center">
            {textos.indisponivel}
          </p>
        )}
      </div>
      <p id={idDica} className="shrink-0 p-3 text-center text-sm">
        {textos.dica}
      </p>
    </div>
  );
}
