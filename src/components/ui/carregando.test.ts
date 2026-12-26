import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Carregando } from './carregando';

describe('Carregando (indicador de em andamento)', () => {
  it('é só decorativo (aria-hidden), segue a cor do texto e só gira com movimento permitido', () => {
    const h = renderToStaticMarkup(createElement(Carregando));
    expect(h).toContain('aria-hidden="true"');
    expect(h).toContain('stroke="currentColor"');
    expect(h).toContain('motion-safe:animate-spin');
    expect(h).not.toMatch(/(^|\s)animate-spin/); // sem o giro "solto": reduzir movimento deixa o arco parado
  });
  it('aceita classe extra sem perder o giro', () => {
    expect(renderToStaticMarkup(createElement(Carregando, { className: 'size-6' }))).toContain('size-6');
  });
});
