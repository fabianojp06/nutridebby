/**
 * Foto aberta na conversa: o estado do zoom do visualizador (src/components/mensagens/visualizador-de-foto.tsx), em
 * funções puras (sem DOM, testadas em zoom-estado.test.ts).
 *
 * Modelo: a imagem ocupa o palco inteiro (`object-contain`) e recebe `translate3d(x, y, 0) scale(escala)` com a origem no
 * CENTRO do palco. `x` e `y` são em pixels de tela; os pontos (focal, dedos) são em pixels relativos ao CENTRO do palco.
 */

export type Estado = { escala: number; x: number; y: number };
/** O palco (a caixa da imagem em 1x), em pixels. */
export type Caixa = { largura: number; altura: number };
export type Ponto = { x: number; y: number };

export const ESCALA_MIN = 1;
export const ESCALA_MAX = 4;
/** O toque ou clique duplo alterna entre 1x e este valor. */
export const ESCALA_DO_DUPLO = 2.5;
/** Cada `+` ou `-` (e cada botão) muda a escala por este tanto. */
export const PASSO_DA_ESCALA = 0.5;
/** Cada seta desloca a imagem por este tanto de pixels (com zoom acima de 1x). */
export const PASSO_DA_SETA = 64;
/** A escala de 1x ainda conta como "sem zoom" (erro de ponto flutuante depois de uma pinça). */
const FOLGA = 0.001;

export const ESTADO_INICIAL: Estado = { escala: ESCALA_MIN, x: 0, y: 0 };

export const limitarEscala = (escala: number): number => (Number.isFinite(escala) ? Math.min(ESCALA_MAX, Math.max(ESCALA_MIN, escala)) : ESCALA_MIN);

/** Sem zoom: o toque no fundo fecha e o arrastar não move. */
export const semZoom = (e: Estado): boolean => e.escala <= ESCALA_MIN + FOLGA;

/** "Zoom 250%": a escala em porcentagem inteira. */
export const porcentagem = (escala: number): number => Math.round(escala * 100);

/** O deslocamento fica dentro das bordas: com a escala `s`, a imagem passa do palco em `largura*(s-1)/2` de cada lado. */
export function limitarDeslocamento(e: Estado, caixa: Caixa): Estado {
  const mx = (caixa.largura * (e.escala - 1)) / 2;
  const my = (caixa.altura * (e.escala - 1)) / 2;
  const trava = (v: number, m: number) => (Number.isFinite(v) ? Math.min(m, Math.max(-m, v)) : 0) + 0; // +0: sem "-0"
  return { escala: e.escala, x: trava(e.x, mx), y: trava(e.y, my) };
}

/**
 * Muda a escala mantendo parado o ponto da imagem que está sob `foco`: com `t' = f - (s'/s)(f - t)`, o ponto
 * `q = (f - t)/s` continua em `f`. Escala limitada a 1x–4x; deslocamento limitado às bordas (1x volta ao centro).
 */
export function ampliarEm(e: Estado, novaEscala: number, foco: Ponto, caixa: Caixa): Estado {
  const s = limitarEscala(novaEscala);
  if (s <= ESCALA_MIN + FOLGA) return ESTADO_INICIAL;
  const r = s / e.escala;
  return limitarDeslocamento({ escala: s, x: foco.x - r * (foco.x - e.x), y: foco.y - r * (foco.y - e.y) }, caixa);
}

/** Arrastar com um dedo ou o mouse: só com zoom, e dentro das bordas. */
export function arrastar(e: Estado, dx: number, dy: number, caixa: Caixa): Estado {
  if (semZoom(e)) return e;
  return limitarDeslocamento({ escala: e.escala, x: e.x + dx, y: e.y + dy }, caixa);
}

/** Toque ou clique duplo: de 1x vai a 2,5x em volta do ponto; com qualquer zoom, volta a 1x. */
export function alternarDuplo(e: Estado, foco: Ponto, caixa: Caixa): Estado {
  return semZoom(e) ? ampliarEm(e, ESCALA_DO_DUPLO, foco, caixa) : ESTADO_INICIAL;
}

/** Os dois dedos da pinça: a distância entre eles e o ponto médio (relativo ao centro do palco). */
export type Dedos = { distancia: number; meio: Ponto };

export function dedosDe(a: Ponto, b: Ponto): Dedos {
  return { distancia: Math.hypot(b.x - a.x, b.y - a.y), meio: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
}

/**
 * Pinça: `base` é o estado no instante em que o segundo dedo encostou, `inicio` os dedos nesse instante, `agora` os dedos
 * agora. Amplia em volta do ponto médio inicial e acompanha o movimento do ponto médio (a pinça também arrasta).
 */
export function pinca(base: Estado, inicio: Dedos, agora: Dedos, caixa: Caixa): Estado {
  if (!(inicio.distancia > 0)) return base;
  const s = limitarEscala((base.escala * agora.distancia) / inicio.distancia);
  if (s <= ESCALA_MIN + FOLGA) return ESTADO_INICIAL;
  const r = s / base.escala;
  return limitarDeslocamento(
    {
      escala: s,
      x: inicio.meio.x - r * (inicio.meio.x - base.x) + (agora.meio.x - inicio.meio.x),
      y: inicio.meio.y - r * (inicio.meio.y - base.y) + (agora.meio.y - inicio.meio.y),
    },
    caixa,
  );
}

/** Ctrl ou Cmd com a roda: `deltaY` negativo (para cima) amplia. Em volta do ponteiro. */
export function aoRolarComCtrl(e: Estado, deltaY: number, foco: Ponto, caixa: Caixa): Estado {
  return ampliarEm(e, e.escala * Math.exp(-deltaY * 0.01), foco, caixa);
}

/**
 * Teclado: `+`/`=` amplia, `-`/`_` reduz, `0` ajusta (volta a 1x), setas deslocam (só com zoom). `null` = a tecla não é
 * do zoom (o chamador não deve dar `preventDefault`). Os passos ampliam em volta do centro do palco.
 */
export function aoTeclar(e: Estado, tecla: string, caixa: Caixa): Estado | null {
  const centro = { x: 0, y: 0 };
  switch (tecla) {
    case '+':
    case '=':
      return ampliarEm(e, e.escala + PASSO_DA_ESCALA, centro, caixa);
    case '-':
    case '_':
      return ampliarEm(e, e.escala - PASSO_DA_ESCALA, centro, caixa);
    case '0':
      return ESTADO_INICIAL;
    // como a rolagem: a seta para a direita mostra o que está à direita, então a imagem anda para a esquerda
    case 'ArrowRight':
      return arrastar(e, -PASSO_DA_SETA, 0, caixa);
    case 'ArrowLeft':
      return arrastar(e, PASSO_DA_SETA, 0, caixa);
    case 'ArrowDown':
      return arrastar(e, 0, -PASSO_DA_SETA, caixa);
    case 'ArrowUp':
      return arrastar(e, 0, PASSO_DA_SETA, caixa);
    default:
      return null;
  }
}

/** Botões Ampliar e Reduzir (mesmo passo do teclado, em volta do centro). */
export const ampliarUmPasso = (e: Estado, caixa: Caixa): Estado => ampliarEm(e, e.escala + PASSO_DA_ESCALA, { x: 0, y: 0 }, caixa);
export const reduzirUmPasso = (e: Estado, caixa: Caixa): Estado => ampliarEm(e, e.escala - PASSO_DA_ESCALA, { x: 0, y: 0 }, caixa);

/**
 * Onde a imagem aparece dentro do palco em 1x (`object-contain`): o retângulo centrado, em pixels do palco. Serve para
 * saber se um toque caiu fora da imagem (toque no fundo fecha, só com 1x).
 */
export function retanguloDaImagem(caixa: Caixa, natural: { largura: number; altura: number }): { x: number; y: number; largura: number; altura: number } {
  if (!(natural.largura > 0 && natural.altura > 0)) return { x: 0, y: 0, largura: caixa.largura, altura: caixa.altura };
  const f = Math.min(caixa.largura / natural.largura, caixa.altura / natural.altura);
  const largura = natural.largura * f;
  const altura = natural.altura * f;
  return { x: (caixa.largura - largura) / 2, y: (caixa.altura - altura) / 2, largura, altura };
}

/** O ponto (em pixels do palco, canto superior esquerdo como origem) está fora da imagem em 1x? */
export function foraDaImagem(ponto: Ponto, caixa: Caixa, natural: { largura: number; altura: number }): boolean {
  const r = retanguloDaImagem(caixa, natural);
  return ponto.x < r.x || ponto.x > r.x + r.largura || ponto.y < r.y || ponto.y > r.y + r.altura;
}
