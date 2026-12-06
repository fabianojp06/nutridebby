import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
const { BuscaCabecalho } = await import('./busca-cabecalho');

/**
 * Plano 28 (T3, RN-594, RN-595): a marcação do campo "Buscar" no estado de repouso (o que o servidor entrega, e o que há sem
 * JS). O comportamento (digitar, setas, Esc, Ctrl+K, abort) tem o E2E em e2e/busca.spec.ts.
 */
describe('BuscaCabecalho (marcação)', () => {
  const html = renderToStaticMarkup(createElement(BuscaCabecalho));

  it('T10b: o campo da recepção diz "Pacientes e telas"; o da nutricionista, os quatro grupos', () => {
    expect(renderToStaticMarkup(createElement(BuscaCabecalho, { papel: 'recepcao' }))).toContain('placeholder="Pacientes e telas"');
    expect(html).toContain('placeholder="Pacientes, telas, conteúdos e modelos"');
  });

  it('formulário GET para /painel/busca, com o papel de busca, o campo "q" e o rótulo "Buscar" (funciona sem JS)', () => {
    expect(html).toMatch(/<form [^>]*role="search"/);
    expect(html).toMatch(/<form [^>]*action="\/painel\/busca"/);
    expect(html).toMatch(/<form [^>]*method="get"/);
    expect(html).toMatch(/<input [^>]*name="q"/);
    expect(html).toMatch(/<label [^>]*>Buscar<\/label>/);
  });

  it('combobox da ARIA 1.2: aria-expanded falso, aria-controls para a listbox, sem opção ativa; atalho só Ctrl+K / Cmd+K', () => {
    expect(html).toMatch(/<input [^>]*role="combobox"/);
    expect(html).toMatch(/<input [^>]*aria-expanded="false"/);
    expect(html).not.toContain('aria-activedescendant');
    expect(html).toMatch(/<input [^>]*aria-keyshortcuts="Control\+K Meta\+K"/);
    const controls = /aria-controls="([^"]+)"/.exec(html)?.[1];
    expect(controls).toBeTruthy();
    expect(html).toContain(`id="${controls}"`);
    expect(html).toMatch(/<ul [^>]*role="listbox"[^>]*hidden/);
  });

  it('a região viva (aria-live) fica sempre montada, vazia no repouso', () => {
    expect(html).toMatch(/<div [^>]*aria-live="polite"[^>]*data-busca-status[^>]*><\/div>/);
  });

  it('o guia acha o campo: data-guia="busca" no formulário e no link "Buscar" do celular', () => {
    expect(html.match(/data-guia="busca"/g)).toHaveLength(2);
    expect(html).toMatch(/<a [^>]*href="\/painel\/busca"[^>]*>Buscar<\/a>/);
  });
});
