import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MSG_MENSAGENS } from '@/modules/mensagens/constantes';
import { diaEHora, FotoNoBalao } from './foto-no-balao';
import { VisualizadorDeFoto } from './visualizador-de-foto';

const SRC = '/api/p/mensagens/anexos/abc/foto';
// 12/12/2026 13:30 UTC = 10:30 em Brasília (UTC-3)
const QUANDO = new Date('2026-12-12T13:30:00Z');
const html = () => renderToStaticMarkup(<FotoNoBalao src={SRC} autor="Você" criadaEm={QUANDO} className="bg-linha" />);

describe('FotoNoBalao (HTML do servidor)', () => {
  it('é um botão com popup de diálogo e nome acessível com autor, dia e hora do fuso do consultório', () => {
    const h = html();
    expect(h).toMatch(/<button[^>]*type="button"/);
    expect(h).toContain('aria-haspopup="dialog"');
    expect(h).toContain('alt="Ver foto enviada por Você em 12/12 às 10:30"');
    expect(h).not.toContain('aria-label="Ver foto');
  });
  it('a miniatura é um <img> com lazy, async, no-referrer, sem arrastar, na caixa fixa com object-cover', () => {
    const h = html();
    expect(h).toContain(`src="${SRC}"`);
    expect(h).toContain('loading="lazy"');
    expect(h).toContain('decoding="async"');
    expect(h).toMatch(/referrerPolicy="no-referrer"|referrerpolicy="no-referrer"/);
    expect(h).toContain('draggable="false"');
    expect(h).toContain('object-cover');
    expect(h).toContain('h-[150px]');
    expect(h).toContain('w-[210px]');
    expect(h).toContain('rounded-[15px]');
    expect(h).toContain('class="relative block h-[150px] min-h-11');
  });
  it('sem link: nada de download, target nem href, e sem <a>', () => {
    const h = html();
    expect(h).not.toMatch(/\bdownload\b/i);
    expect(h).not.toMatch(/\btarget=/i);
    expect(h).not.toMatch(/\bhref=/i);
    expect(h).not.toContain('<a ');
  });
  it('o visualizador fechado não monta a foto de novo: a URL aparece uma vez só', () => {
    expect(html().split(SRC).length - 1).toBe(1);
  });
  it('o visualizador fechado traz o <dialog> nomeado e a região viva, sem botões de baixar ou compartilhar', () => {
    const h = html();
    expect(h).toContain('<dialog');
    expect(h).toMatch(/aria-labelledby="[^"]+"/);
    expect(h).toMatch(/<p(?=[^>]*role="status")[^>]*><\/p>/); // a região viva sempre montada, vazia
    expect(h).toContain('Foto enviada por Você em 12/12 às 10:30</h2>');
    expect(h).not.toMatch(/baixar|compartilhar|download/i);
  });
  it('data-sobre-marca só quando pedido', () => {
    expect(html()).not.toContain('data-sobre-marca');
    expect(renderToStaticMarkup(<FotoNoBalao src={SRC} autor="Dra. Ana" criadaEm={QUANDO} sobreMarca />)).toContain('data-sobre-marca=""');
  });
  it('textos por prop', () => {
    const textos = { ...MSG_MENSAGENS.foto, verFoto: (a: string) => `Abrir ${a}` };
    expect(renderToStaticMarkup(<FotoNoBalao src={SRC} autor="Ana" criadaEm={QUANDO} textos={textos} />)).toContain('alt="Abrir Ana"');
  });
  it('fuso do consultório, não o do servidor', () => {
    expect(diaEHora(QUANDO, 'America/Sao_Paulo')).toEqual({ dia: '12/12', hora: '10:30' });
    expect(diaEHora('2026-12-12T01:30:00Z', 'America/Sao_Paulo')).toEqual({ dia: '11/12', hora: '22:30' });
    expect(diaEHora(QUANDO, 'America/Manaus')).toEqual({ dia: '12/12', hora: '09:30' });
  });
});

describe('VisualizadorDeFoto fechado (HTML do servidor)', () => {
  const h = renderToStaticMarkup(<VisualizadorDeFoto aberto={false} src={SRC} titulo="Foto X" aoFechar={() => {}} />);
  it('só o <dialog> e o título: nada de <img>, botões nem a região viva fora do uso', () => {
    expect(h).toContain('<dialog');
    expect(h).not.toContain('<img');
    expect(h).not.toContain('<button');
  });
  it('tela cheia, fundo ~95% preto, overscroll contido, sem toque longo', () => {
    expect(h).toContain('h-dvh');
    expect(h).toContain('w-dvw');
    expect(h).toContain('bg-[rgb(0_0_0/0.95)]');
    expect(h).toContain('overscroll-contain');
    expect(h).toContain('[-webkit-touch-callout:none]');
    expect(h).toContain('select-none');
  });
});

describe('guardas dos componentes de mensagens', () => {
  const pasta = path.resolve('src/components/mensagens');
  const fontes = readdirSync(pasta).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  it('nenhum next/image (a URL é a rota /foto, que redireciona)', () => {
    expect(fontes.length).toBeGreaterThan(3);
    for (const f of fontes) expect(readFileSync(path.join(pasta, f), 'utf8'), f).not.toMatch(/from\s+['"]next\/image['"]/);
  });
  it('o visualizador não tem baixar, compartilhar, download nem link', () => {
    const fonte = readFileSync(path.join(pasta, 'visualizador-de-foto.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(fonte).not.toMatch(/\bdownload\b|navigator\.share|<a[\s>]|href=|target=/);
  });
  it('o visualizador cuida dos gestos, da rolagem e do movimento reduzido', () => {
    const fonte = readFileSync(path.join(pasta, 'visualizador-de-foto.tsx'), 'utf8');
    for (const trecho of ['touch-none', 'gesturestart', 'gesturechange', 'translate3d', 'motion-reduce:transition-none', 'role="status"', 'onContextMenu', 'draggable={false}', "style.overflow = 'hidden'"]) {
      expect(fonte, trecho).toContain(trecho);
    }
  });
  it('os textos ficam num lugar só (MSG_MENSAGENS.foto)', () => {
    expect(Object.keys(MSG_MENSAGENS.foto).sort()).toEqual(['alt', 'ajustar', 'ampliar', 'carregando', 'dica', 'fechar', 'indisponivel', 'reduzir', 'verFoto', 'zoom'].sort());
    expect(MSG_MENSAGENS.foto.zoom(250)).toBe('Zoom 250%');
  });
});
