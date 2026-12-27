import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Envio do logo: enquanto o upload corre, o botão mostra o indicador e "Enviando…". Sem DOM: o estado "enviando" vem de um mock.
const estado = vi.hoisted(() => ({ enviando: false }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  return { ...real, useState: (inicial: unknown) => [inicial === false && estado.enviando ? true : inicial, () => undefined] };
});

const { LogoForm } = await import('./logo-form');
const html = () => renderToStaticMarkup(createElement(LogoForm));

describe('LogoForm: o indicador de envio', () => {
  beforeEach(() => { estado.enviando = false; });

  it('parado: rótulo de sempre, sem indicador', () => {
    const h = html();
    expect(h).toContain('Enviar logo</button>');
    expect(h).not.toContain('<svg');
    expect(h).not.toContain('aria-busy');
  });

  it('enviando: indicador, "Enviando…", desligado e ocupado', () => {
    estado.enviando = true;
    const h = html();
    expect(h).toContain('<svg aria-hidden="true"');
    expect(h).toContain('Enviando…</button>');
    expect(h).toMatch(/<button[^>]*disabled=""/);
    expect(h).toContain('aria-busy="true"');
  });
});
