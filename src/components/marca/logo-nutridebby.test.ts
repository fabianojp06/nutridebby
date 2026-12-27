import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MarcaNutriDebby, SimboloNutriDebby } from './logo-nutridebby';

describe('logo do sistema (modelo 5)', () => {
  it('o símbolo é decorativo (aria-hidden, sem foco) e o nome fica em texto: NutriDeby', () => {
    const simbolo = renderToStaticMarkup(createElement(SimboloNutriDebby));
    expect(simbolo).toContain('aria-hidden="true"');
    expect(simbolo).toContain('focusable="false"');
    expect(simbolo).not.toContain('<title');
    const marca = renderToStaticMarkup(createElement(MarcaNutriDebby));
    expect(marca).toContain('>NutriDeby</span>');
  });

  it('as cores vêm de tokens do tema (sem hexadecimal nem dark: no componente) e os tokens têm os valores do modelo 5', () => {
    const html = renderToStaticMarkup(createElement(SimboloNutriDebby));
    for (const t of ['casca', 'polpa', 'semente']) expect(html).toContain(`fill-(--nd-logo-${t})`);
    expect(html).not.toMatch(/#[0-9a-f]{6}|dark:/i);
    const css = readFileSync('src/app/globals.css', 'utf8');
    // claro e impressão (volta ao claro: um logo branco sumiria no papel); escuro e "igual ao aparelho"
    expect(css.match(/--nd-logo-casca: #1f5f4a/g)).toHaveLength(2);
    expect(css.match(/--nd-logo-polpa: #e3edb4/g)).toHaveLength(2);
    expect(css.match(/--nd-logo-semente: #d9682b/g)).toHaveLength(2);
    expect(css.match(/--nd-logo-casca: #ffffff/g)).toHaveLength(2);
    expect(css.match(/--nd-logo-polpa: transparent/g)).toHaveLength(2);
    expect(css.match(/--nd-logo-semente: #f0a35e/g)).toHaveLength(2);
  });

  it('o desenho do componente é o mesmo dos SVG em public/marca', () => {
    const html = renderToStaticMarkup(createElement(SimboloNutriDebby));
    for (const arquivo of ['simbolo-cor.svg', 'simbolo-fundo-escuro.svg']) {
      const svg = readFileSync(`public/marca/${arquivo}`, 'utf8');
      for (const d of svg.match(/ d="([^"]+)"/g) ?? []) expect(html).toContain(d.trim());
    }
  });
});

describe('ícones do app e favicon', () => {
  it.each([
    ['public/icones/icone-192.png', 192],
    ['public/icones/icone-512.png', 512],
    ['public/icones/icone-maskable-512.png', 512],
    ['public/icones/apple-touch-icon.png', 180],
    ['public/icones/painel-192.png', 192],
    ['public/icones/painel-512.png', 512],
    ['public/icones/painel-maskable-512.png', 512],
    ['public/icones/painel-apple-touch-icon.png', 180],
  ])('%s é um PNG %i×%i', async (arquivo, lado) => {
    const m = await sharp(arquivo).metadata();
    expect([m.format, m.width, m.height]).toEqual(['png', lado, lado]);
  });

  it('o ícone do app do paciente é o símbolo sobre o verde da marca; o do painel, sobre o creme', async () => {
    const pixel = async (arquivo: string) => {
      const { data } = await sharp(arquivo).extract({ left: 4, top: 4, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
      return [...data].slice(0, 3);
    };
    expect(await pixel('public/icones/icone-512.png')).toEqual([0x1f, 0x5f, 0x4a]);
    expect(await pixel('public/icones/painel-512.png')).toEqual([0xf3, 0xf6, 0xec]);
  });

  it('o favicon.ico é um ICO de verdade, com imagens PNG de 16, 32 e 48 px', () => {
    const b = readFileSync('src/app/favicon.ico');
    expect([b.readUInt16LE(0), b.readUInt16LE(2), b.readUInt16LE(4)]).toEqual([0, 1, 3]);
    const lados = [0, 1, 2].map((i) => b.readUInt8(6 + 16 * i));
    expect(lados).toEqual([16, 32, 48]);
    for (let i = 0; i < 3; i++) {
      const tam = b.readUInt32LE(6 + 16 * i + 8);
      const ini = b.readUInt32LE(6 + 16 * i + 12);
      expect(b.subarray(ini, ini + 8).toString('hex')).toBe('89504e470d0a1a0a'); // assinatura PNG
      expect(ini + tam).toBeLessThanOrEqual(b.length);
    }
  });
});

describe('onde a marca aparece', () => {
  it('o login mostra a logo completa (modelo 5), com o nome no alt, e o arquivo existe', () => {
    expect(readFileSync('src/app/entrar/page.tsx', 'utf8')).toMatch(/src="\/marca\/logo-cor\.svg" alt="NutriDeby"/);
    expect(readFileSync('public/marca/logo-cor.svg', 'utf8')).toContain('aria-label="NutriDeby"');
  });
  it.each([
    ['src/app/painel/cabecalho.tsx', 'SimboloNutriDebby'],
    ['src/app/p/(portal)/perfil/page.tsx', 'MarcaNutriDebby'],
  ])('%s usa %s', (arquivo, componente) => {
    expect(readFileSync(arquivo, 'utf8')).toContain(`<${componente}`);
  });
  it('a logo de cada consultório continua no cabeçalho do painel e do app (a do NutriDebby vem junto, não no lugar)', () => {
    expect(readFileSync('src/app/painel/cabecalho.tsx', 'utf8')).toContain('marca.logoUrl');
    expect(readFileSync('src/components/portal/cabecalho-secao.tsx', 'utf8')).toContain('marca.logoUrl');
  });
});
