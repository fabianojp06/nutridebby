import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BotoesDoDia } from './registro-do-dia';

const botoes = (valor: boolean | null, pendente?: boolean) => renderToStaticMarkup(createElement(BotoesDoDia, { valor, aoTocar: () => undefined, pendente }));

describe('BotoesDoDia: gravação em curso', () => {
  it('sem pendência: sem arco nem aria-busy', () => {
    const h = botoes(true);
    expect(h).not.toContain('aria-busy');
    expect(h).not.toContain('animate-spin');
  });
  it('pendente: só o botão marcado fica ocupado e mostra o arco; não é desabilitado nem ganha role', () => {
    const h = botoes(true, true);
    expect(h.match(/aria-busy="true"/g)).toHaveLength(1);
    expect(h.match(/<svg aria-hidden="true"[^>]*animate-spin/g)).toHaveLength(1);
    expect(h).not.toContain('disabled');
    expect(h).not.toContain('role=');
    expect(h).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-busy="true"/);
  });
});
