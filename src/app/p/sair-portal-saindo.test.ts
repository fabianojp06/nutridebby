import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// O estado "saindo" do useState vem de um mock (o repo não testa com DOM).
const estado = vi.hoisted(() => ({ saindo: false }));
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useState: () => [estado.saindo, () => undefined] }));

const { SairPortal } = await import('./sair-portal');
const html = () => renderToStaticMarkup(createElement(SairPortal));

describe('"Sair" do portal: o indicador de saída', () => {
  beforeEach(() => { estado.saindo = false; });

  it('parado: "Sair" simples, sem indicador', () => {
    const h = html();
    expect(h).toContain('>Sair</button>');
    expect(h).not.toContain('<svg');
    expect(h).not.toContain('aria-busy="true"');
  });

  it('saindo: arco, "Saindo…", botão desligado e ocupado, sem arco duplicado do mecanismo global', () => {
    estado.saindo = true;
    const h = html();
    expect(h).toContain('<svg aria-hidden="true"');
    expect(h).toContain('Saindo…</button>');
    expect(h).toMatch(/<button[^>]*disabled=""/);
    expect(h).toContain('aria-busy="true"');
    expect(h).toContain('data-carga-propria');
    expect(h).toContain('data-sair');
  });
});
