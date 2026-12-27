import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// 26/12/2026: "Mostrar/Retirar do app" mostra o arco e "Aguarde…" enquanto a action corre. Sem DOM: o useTransition vem de um mock.
const estado = vi.hoisted(() => ({ pendente: false }));
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useTransition: () => [estado.pendente, () => undefined] }));
vi.mock('./actions', () => ({}));

const { NoAppDoExame } = await import('./no-app');
const html = (noApp: boolean) => renderToStaticMarkup(createElement(NoAppDoExame, { patientId: 'p1', exameId: 'e1', noApp }));

describe('NoAppDoExame: indicador de espera', () => {
  beforeEach(() => { estado.pendente = false; });

  it('parado: rótulo de sempre, sem arco nem aria-busy', () => {
    const h = html(true);
    expect(h).not.toContain('<svg');
    expect(h).not.toContain('aria-busy');
  });

  it('pendente: arco, "Aguarde…", aria-disabled e aria-busy no botão, sem role novo', () => {
    estado.pendente = true;
    const h = html(true);
    expect(h).toContain('<svg aria-hidden="true"');
    expect(h).toContain('Aguarde…</button>');
    expect(h).toMatch(/<button[^>]*aria-disabled="true"/);
    expect(h).toMatch(/<button[^>]*aria-busy="true"/);
    expect((h.match(/role="status"/g) ?? []).length).toBe(1);
  });
});
