import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CarregandoTela } from './carregando-tela';

describe('CarregandoTela (o que aparece ao navegar entre telas)', () => {
  it('texto visível, arco decorativo, aria-busy e nenhum role=status (o e2e procura por esse papel)', () => {
    const h = renderToStaticMarkup(createElement(CarregandoTela));
    expect(h).toContain('aria-busy="true"');
    expect(h).toContain('<svg aria-hidden="true"');
    expect(h).toContain('<span>Carregando…</span>');
    expect(h).not.toMatch(/role="(status|alert)"/);
  });
  it('aceita outro texto', () => {
    expect(renderToStaticMarkup(createElement(CarregandoTela, { texto: 'Abrindo o plano…' }))).toContain('Abrindo o plano…');
  });
  it('o painel e o portal do paciente têm o loading.tsx que usa o componente', () => {
    for (const f of ['src/app/painel/loading.tsx', 'src/app/p/(portal)/loading.tsx']) {
      const c = readFileSync(f, 'utf8');
      expect(c, f).toContain("from '@/components/carregando-tela'");
      expect(c, f).toContain('export default function');
    }
  });
});
