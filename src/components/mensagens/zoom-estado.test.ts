import { describe, expect, it } from 'vitest';
import {
  ESCALA_DO_DUPLO,
  ESCALA_MAX,
  ESCALA_MIN,
  ESTADO_INICIAL,
  PASSO_DA_ESCALA,
  PASSO_DA_SETA,
  alternarDuplo,
  ampliarEm,
  ampliarUmPasso,
  aoRolarComCtrl,
  aoTeclar,
  arrastar,
  dedosDe,
  foraDaImagem,
  limitarDeslocamento,
  limitarEscala,
  pinca,
  porcentagem,
  reduzirUmPasso,
  retanguloDaImagem,
  semZoom,
} from './zoom-estado';

const caixa = { largura: 400, altura: 300 };
const centro = { x: 0, y: 0 };

/** O ponto da imagem (relativo ao centro, sem zoom) que está sob `p` na tela. */
const pontoDaImagem = (e: { escala: number; x: number; y: number }, p: { x: number; y: number }) => ({ x: (p.x - e.x) / e.escala, y: (p.y - e.y) / e.escala });

describe('escala de 1x a 4x', () => {
  it('limita a escala', () => {
    expect(limitarEscala(0.2)).toBe(ESCALA_MIN);
    expect(limitarEscala(9)).toBe(ESCALA_MAX);
    expect(limitarEscala(2)).toBe(2);
    expect(limitarEscala(Number.NaN)).toBe(ESCALA_MIN);
  });
  it('ampliar além de 4x fica em 4x; reduzir abaixo de 1x volta ao estado inicial', () => {
    expect(ampliarEm(ESTADO_INICIAL, 10, centro, caixa).escala).toBe(ESCALA_MAX);
    expect(ampliarEm({ escala: 2, x: 30, y: 10 }, 0.3, { x: 50, y: 50 }, caixa)).toEqual(ESTADO_INICIAL);
  });
  it('porcentagem inteira para o anúncio "Zoom 250%"', () => {
    expect(porcentagem(2.5)).toBe(250);
    expect(porcentagem(1)).toBe(100);
    expect(porcentagem(1.3333)).toBe(133);
  });
});

describe('ponto focal', () => {
  it('o ponto sob o foco continua sob o foco depois de ampliar', () => {
    const foco = { x: 60, y: -40 };
    const antes = pontoDaImagem(ESTADO_INICIAL, foco);
    const depois = ampliarEm(ESTADO_INICIAL, 2, foco, caixa);
    expect(depois.escala).toBe(2);
    expect(pontoDaImagem(depois, foco).x).toBeCloseTo(antes.x);
    expect(pontoDaImagem(depois, foco).y).toBeCloseTo(antes.y);
  });
  it('vale também a partir de um estado já ampliado e deslocado', () => {
    const base = { escala: 2, x: -50, y: 20 };
    const foco = { x: 30, y: 10 };
    const antes = pontoDaImagem(base, foco);
    const depois = ampliarEm(base, 3, foco, caixa);
    expect(pontoDaImagem(depois, foco).x).toBeCloseTo(antes.x);
    expect(pontoDaImagem(depois, foco).y).toBeCloseTo(antes.y);
  });
  it('foco no centro não desloca', () => {
    expect(ampliarEm(ESTADO_INICIAL, 2, centro, caixa)).toEqual({ escala: 2, x: 0, y: 0 });
  });
  it('foco perto da borda é limitado pelas bordas, sem mostrar vazio', () => {
    const e = ampliarEm(ESTADO_INICIAL, 2, { x: 200, y: 150 }, caixa);
    expect(e.x).toBe(-200); // x = -largura*(s-1)/2 = -200 (o canto da imagem encosta no canto do palco)
    expect(e.y).toBe(-150);
  });
});

describe('bordas', () => {
  it('em 1x o deslocamento é zero', () => {
    expect(limitarDeslocamento({ escala: 1, x: 80, y: -80 }, caixa)).toEqual({ escala: 1, x: 0, y: 0 });
  });
  it('em 2x o limite é metade do palco; em 4x, um palco e meio', () => {
    expect(limitarDeslocamento({ escala: 2, x: 999, y: -999 }, caixa)).toEqual({ escala: 2, x: 200, y: -150 });
    expect(limitarDeslocamento({ escala: 4, x: -999, y: 999 }, caixa)).toEqual({ escala: 4, x: -600, y: 450 });
  });
  it('arrastar anda dentro das bordas e não faz nada em 1x', () => {
    expect(arrastar(ESTADO_INICIAL, 50, 50, caixa)).toBe(ESTADO_INICIAL);
    expect(arrastar({ escala: 2, x: 190, y: 0 }, 50, 20, caixa)).toEqual({ escala: 2, x: 200, y: 20 });
  });
  it('reduzir o zoom reenquadra o deslocamento', () => {
    const e = reduzirUmPasso({ escala: 2, x: 200, y: 150 }, caixa);
    expect(e.escala).toBe(1.5);
    expect(e.x).toBe(100);
    expect(e.y).toBe(75);
  });
  it('NaN e -0 não vazam para o transform', () => {
    const e = limitarDeslocamento({ escala: 2, x: Number.NaN, y: -0 }, caixa);
    expect(Object.is(e.x, 0)).toBe(true);
    expect(Object.is(e.y, 0)).toBe(true);
  });
});

describe('toque ou clique duplo', () => {
  it('de 1x vai a 2,5x em volta do ponto', () => {
    const foco = { x: 40, y: 30 };
    const e = alternarDuplo(ESTADO_INICIAL, foco, caixa);
    expect(e.escala).toBe(ESCALA_DO_DUPLO);
    expect(pontoDaImagem(e, foco)).toEqual({ x: 40, y: 30 });
  });
  it('com qualquer zoom volta a 1x, no centro', () => {
    expect(alternarDuplo({ escala: 2.5, x: 10, y: 10 }, centro, caixa)).toEqual(ESTADO_INICIAL);
    expect(alternarDuplo({ escala: 4, x: 10, y: 10 }, centro, caixa)).toEqual(ESTADO_INICIAL);
  });
  it('dois toques seguidos voltam ao começo', () => {
    const e = alternarDuplo(alternarDuplo(ESTADO_INICIAL, { x: 20, y: 20 }, caixa), { x: 20, y: 20 }, caixa);
    expect(semZoom(e)).toBe(true);
  });
});

describe('pinça', () => {
  const inicio = dedosDe({ x: -50, y: 0 }, { x: 50, y: 0 });
  it('o dedo médio é o ponto focal e a distância dobrada dobra a escala', () => {
    expect(inicio).toEqual({ distancia: 100, meio: { x: 0, y: 0 } });
    const agora = dedosDe({ x: -100, y: 0 }, { x: 100, y: 0 });
    expect(pinca(ESTADO_INICIAL, inicio, agora, caixa)).toEqual({ escala: 2, x: 0, y: 0 });
  });
  it('mantém o ponto médio parado quando ele não anda', () => {
    const ini = dedosDe({ x: 20, y: 10 }, { x: 120, y: 10 });
    const agora = dedosDe({ x: -30, y: 10 }, { x: 170, y: 10 });
    const e = pinca(ESTADO_INICIAL, ini, agora, caixa);
    expect(e.escala).toBe(2);
    expect(pontoDaImagem(e, ini.meio).x).toBeCloseTo(ini.meio.x);
    expect(pontoDaImagem(e, ini.meio).y).toBeCloseTo(ini.meio.y);
  });
  it('acompanha o movimento do ponto médio (a pinça também arrasta)', () => {
    const base = { escala: 2, x: 0, y: 0 };
    const agora = dedosDe({ x: -40, y: 20 }, { x: 60, y: 20 }); // mesma distância, meio em (10, 20)
    expect(pinca(base, inicio, agora, caixa)).toEqual({ escala: 2, x: 10, y: 20 });
  });
  it('respeita 1x e 4x e as bordas', () => {
    expect(pinca({ escala: 2, x: 50, y: 0 }, inicio, dedosDe({ x: -10, y: 0 }, { x: 10, y: 0 }), caixa)).toEqual(ESTADO_INICIAL);
    expect(pinca(ESTADO_INICIAL, inicio, dedosDe({ x: -900, y: 0 }, { x: 900, y: 0 }), caixa).escala).toBe(ESCALA_MAX);
    const e = pinca(ESTADO_INICIAL, dedosDe({ x: 150, y: 100 }, { x: 190, y: 140 }), dedosDe({ x: 100, y: 50 }, { x: 240, y: 190 }), caixa);
    expect(Math.abs(e.x)).toBeLessThanOrEqual((caixa.largura * (e.escala - 1)) / 2);
    expect(Math.abs(e.y)).toBeLessThanOrEqual((caixa.altura * (e.escala - 1)) / 2);
  });
  it('dedos na mesma posição (distância 0) não quebram', () => {
    expect(pinca(ESTADO_INICIAL, dedosDe(centro, centro), dedosDe({ x: -5, y: 0 }, { x: 5, y: 0 }), caixa)).toEqual(ESTADO_INICIAL);
  });
});

describe('roda com Ctrl ou Cmd', () => {
  it('para cima amplia, para baixo reduz, sempre dentro de 1x–4x', () => {
    expect(aoRolarComCtrl(ESTADO_INICIAL, -50, centro, caixa).escala).toBeGreaterThan(1);
    expect(aoRolarComCtrl({ escala: 2, x: 0, y: 0 }, 50, centro, caixa).escala).toBeLessThan(2);
    expect(aoRolarComCtrl(ESTADO_INICIAL, 5000, centro, caixa)).toEqual(ESTADO_INICIAL);
    expect(aoRolarComCtrl({ escala: 3.9, x: 0, y: 0 }, -5000, centro, caixa).escala).toBe(ESCALA_MAX);
  });
});

describe('teclado e botões', () => {
  it('+ e = ampliam um passo; - reduz um passo; 0 ajusta', () => {
    expect(aoTeclar(ESTADO_INICIAL, '+', caixa)?.escala).toBe(1 + PASSO_DA_ESCALA);
    expect(aoTeclar(ESTADO_INICIAL, '=', caixa)?.escala).toBe(1 + PASSO_DA_ESCALA);
    expect(aoTeclar({ escala: 2, x: 0, y: 0 }, '-', caixa)?.escala).toBe(2 - PASSO_DA_ESCALA);
    expect(aoTeclar({ escala: 3, x: 80, y: 20 }, '0', caixa)).toEqual(ESTADO_INICIAL);
  });
  it('os passos chegam a 4x e a 1x e param', () => {
    let e = ESTADO_INICIAL;
    for (let i = 0; i < 20; i++) e = ampliarUmPasso(e, caixa);
    expect(e.escala).toBe(ESCALA_MAX);
    for (let i = 0; i < 20; i++) e = reduzirUmPasso(e, caixa);
    expect(e).toEqual(ESTADO_INICIAL);
  });
  it('setas deslocam como a rolagem, só com zoom', () => {
    const base = { escala: 2, x: 0, y: 0 };
    expect(aoTeclar(base, 'ArrowRight', caixa)).toEqual({ escala: 2, x: -PASSO_DA_SETA, y: 0 });
    expect(aoTeclar(base, 'ArrowLeft', caixa)).toEqual({ escala: 2, x: PASSO_DA_SETA, y: 0 });
    expect(aoTeclar(base, 'ArrowDown', caixa)).toEqual({ escala: 2, x: 0, y: -PASSO_DA_SETA });
    expect(aoTeclar(base, 'ArrowUp', caixa)).toEqual({ escala: 2, x: 0, y: PASSO_DA_SETA });
    expect(aoTeclar(ESTADO_INICIAL, 'ArrowRight', caixa)).toEqual(ESTADO_INICIAL);
  });
  it('setas respeitam as bordas', () => {
    expect(aoTeclar({ escala: 2, x: -190, y: 0 }, 'ArrowRight', caixa)?.x).toBe(-200);
  });
  it('outra tecla não é do zoom (null)', () => {
    expect(aoTeclar(ESTADO_INICIAL, 'a', caixa)).toBeNull();
    expect(aoTeclar(ESTADO_INICIAL, 'Enter', caixa)).toBeNull();
  });
});

describe('toque no fundo (fora da imagem em 1x)', () => {
  const retrato = { largura: 600, altura: 1200 }; // em um palco 400x300, a imagem fica 150x300, centrada
  it('calcula o retângulo do object-contain', () => {
    expect(retanguloDaImagem(caixa, retrato)).toEqual({ x: 125, y: 0, largura: 150, altura: 300 });
    expect(retanguloDaImagem(caixa, { largura: 800, altura: 600 })).toEqual({ x: 0, y: 0, largura: 400, altura: 300 });
  });
  it('dentro e fora', () => {
    expect(foraDaImagem({ x: 200, y: 150 }, caixa, retrato)).toBe(false);
    expect(foraDaImagem({ x: 20, y: 150 }, caixa, retrato)).toBe(true);
    expect(foraDaImagem({ x: 390, y: 10 }, caixa, retrato)).toBe(true);
  });
  it('sem tamanho natural (ainda carregando), o palco inteiro conta como imagem', () => {
    expect(foraDaImagem({ x: 5, y: 5 }, caixa, { largura: 0, altura: 0 })).toBe(false);
  });
});
