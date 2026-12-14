import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GraficoEmpilhado } from './grafico-empilhado';

const render = (pontos: { data: string; magra: number; gorda: number }[]) =>
  renderToStaticMarkup(createElement(GraficoEmpilhado, { id: 'emp', titulo: 'Massa magra e massa gorda', unidade: 'kg', casas: 1, rotuloMagra: 'Massa magra', rotuloGorda: 'Massa gorda', rotuloSoma: 'Soma', pontos }));
const duas = [
  { data: '2026-09-01', magra: 47.5, gorda: 20.1 },
  { data: '2026-06-01', magra: 46, gorda: 24.3 },
];

describe('GraficoEmpilhado (composição corporal)', () => {
  it('SVG acessível: título, descrição, dica por barra (dd/mm/aaaa) e tabela com os mesmos dados, em ordem cronológica', () => {
    const html = render(duas);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-labelledby="emp-titulo emp-desc"');
    expect(html).toContain('<title id="emp-titulo">Massa magra e massa gorda (kg)</title>');
    expect(html).toContain('2 avaliações, de 01/06/2026 a 01/09/2026.');
    expect(html).toContain('<title>01/06/2026: Massa magra 46,0 kg; Massa gorda 24,3 kg</title>');
    expect(html.indexOf('01/06/2026: Massa magra')).toBeLessThan(html.indexOf('01/09/2026: Massa magra'));
    expect(html).toContain('<caption class="sr-only">Massa magra e massa gorda (kg)</caption>');
    expect((html.match(/<tr>/g) ?? []).length).toBe(3);
    expect(html).toContain('<td>70,3 kg</td>'); // soma de 01/06: 46 + 24,3
    expect(html).toContain('<summary');
  });

  it('só tokens de tema, formas distintas (preenchida × contorno) e legenda; sem cor fixa, dark: nem NaN', () => {
    const html = render(duas);
    expect(html).toContain('class="fill-marca"');
    expect(html).toContain('class="fill-cartao stroke-marca"');
    expect(html).toContain('class="space-y-2 text-suave"');
    expect(html).not.toMatch(/emerald|dark:|stroke-white|bg-white|#[0-9a-f]{3,6}\b/i);
    expect(html).not.toContain('NaN');
    expect(html).toContain('aria-hidden="true"');
  });

  it('muitas avaliações: só a primeira e a última data no eixo (as outras ficam na dica e na tabela)', () => {
    const muitas = Array.from({ length: 9 }, (_, i) => ({ data: `2026-0${i + 1}-01`, magra: 45 + i, gorda: 25 - i }));
    const html = render(muitas);
    expect((html.match(/<text [^>]*textAnchor="middle"/g) ?? []).length + (html.match(/text-anchor="middle"/g) ?? []).length).toBe(2);
    expect((html.match(/<tr>/g) ?? []).length).toBe(10);
  });

  it('sem pontos, nada; um ponto só não quebra a escala', () => {
    expect(render([])).toBe('');
    expect(render([{ data: '2026-06-01', magra: 40, gorda: 20 }])).not.toContain('NaN');
  });
});
