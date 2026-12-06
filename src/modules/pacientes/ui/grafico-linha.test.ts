import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GraficoLinha } from './grafico-linha';

const render = (pontos: { data: string; valor: number }[], titulo = 'Glicemia de jejum') =>
  renderToStaticMarkup(createElement(GraficoLinha, { id: 'glicemia', titulo, unidade: 'mg/dL', casas: 0, pontos }));

describe('GraficoLinha', () => {
  it('SVG acessível: título, dica por ponto (dd/mm/aaaa: valor unidade) e tabela com os dados', () => {
    const html = render([{ data: '2026-09-01', valor: 95 }, { data: '2026-06-01', valor: 110 }]);
    expect(html).toContain('role="img"');
    expect(html).toContain('<title id="glicemia-titulo">Glicemia de jejum (mg/dL)</title>');
    expect(html).toContain('<title>01/06/2026: 110 mg/dL</title>');
    expect(html).toContain('<title>01/09/2026: 95 mg/dL</title>');
    // pontos em ordem cronológica: o de junho vem antes na linha
    expect(html.indexOf('01/06/2026: 110')).toBeLessThan(html.indexOf('01/09/2026: 95'));
    expect(html).toContain('<caption');
    expect((html.match(/<tr>/g) ?? []).length).toBe(3); // cabeçalho + 2 linhas
  });
  it('cores por token (D24): segue o tema da usuária, sem cor fixa nem dark:', () => {
    const html = render([{ data: '2026-06-01', valor: 1 }, { data: '2026-07-01', valor: 2 }]);
    expect(html).toContain('class="space-y-2 text-suave"');
    expect(html).toContain('class="stroke-marca"');
    expect(html).toContain('class="fill-marca stroke-cartao"');
    expect(html).not.toMatch(/emerald|dark:|stroke-white/);
  });
  it('valores iguais não quebram a escala (sem divisão por zero)', () => {
    const html = render([{ data: '2026-06-01', valor: 100 }, { data: '2026-09-01', valor: 100 }]);
    expect(html).not.toContain('NaN');
    expect(html).not.toContain('Infinity');
  });
  it('texto do título é escapado e série vazia não quebra', () => {
    const html = render([{ data: '2026-06-01', valor: 1 }, { data: '2026-07-01', valor: 2 }], '<script>x</script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(render([])).toBe('');
  });
});

describe('GraficoLinha: marcas do eixo', () => {
  const rotulosY = (html: string) => [...html.matchAll(/<text x="[\d.]+" y="[\d.]+" text-anchor="end"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).filter((t) => !t.includes('/'));
  it('valores iguais: uma única marca no eixo y', () => {
    const html = render([{ data: '2026-06-01', valor: 100 }, { data: '2026-07-01', valor: 100 }, { data: '2026-08-01', valor: 100 }]);
    expect(rotulosY(html)).toEqual(['100']);
  });
  it('faixa estreita com 0 casas (95–96): sem rótulo repetido', () => {
    const r = rotulosY(render([{ data: '2026-06-01', valor: 95 }, { data: '2026-07-01', valor: 96 }]));
    expect(new Set(r).size).toBe(r.length);
  });
  it('sem console.error (chaves duplicadas) e sem data repetida quando as datas coincidem', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const html = render([{ data: '2026-06-01', valor: 100 }, { data: '2026-06-01', valor: 100 }]);
    render([{ data: '2026-06-01', valor: 95 }, { data: '2026-07-01', valor: 96 }]);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect((html.match(/text-anchor="middle"[^>]*>01\/06\/2026</g) ?? []).length).toBe(1);
  });
});

/**
 * Plano 21 (RN-355): o markup de hoje, gravado ANTES de `marca` existir (commit 1b209f7). Sem `marca`, a saída tem de ser
 * idêntica — as chamadas do portal e da Jornada não mudam.
 */
const SEM_MARCA_ANTES_DO_PLANO_21 =
  '<figure class="space-y-2 text-suave"><svg viewBox="0 0 640 220" role="img" aria-labelledby="peso-titulo peso-desc" class="h-auto w-full max-w-2xl"><title id="peso-titulo">Peso (kg)</title><desc id="peso-desc">3 registros, de 01/06/2026 a 01/09/2026.</desc><g><line x1="46" x2="624" y1="173.66666666666634" y2="173.66666666666634" stroke="currentColor" stroke-opacity="0.15"></line><text x="38" y="177.66666666666634" text-anchor="end" font-size="12" fill="currentColor">69,2</text></g><g><line x1="46" x2="624" y1="102" y2="102" stroke="currentColor" stroke-opacity="0.15"></line><text x="38" y="106" text-anchor="end" font-size="12" fill="currentColor">70,8</text></g><g><line x1="46" x2="624" y1="30.333333333333016" y2="30.333333333333016" stroke="currentColor" stroke-opacity="0.15"></line><text x="38" y="34.333333333333016" text-anchor="end" font-size="12" fill="currentColor">72,4</text></g><text x="46" y="212" text-anchor="start" font-size="12" fill="currentColor">01/06/2026</text><text x="624" y="212" text-anchor="end" font-size="12" fill="currentColor">01/09/2026</text><polyline points="46,30.333333333333016 322.4347826086957,99.7604166666668 624,173.66666666666634" fill="none" stroke-width="2" stroke-linejoin="round" class="stroke-marca"></polyline><g><circle cx="46" cy="30.333333333333016" r="4" stroke-width="2" class="fill-marca stroke-cartao"></circle><circle cx="46" cy="30.333333333333016" r="12" fill="transparent"><title>01/06/2026: 72,4 kg</title></circle></g><g><circle cx="322.4347826086957" cy="99.7604166666668" r="4" stroke-width="2" class="fill-marca stroke-cartao"></circle><circle cx="322.4347826086957" cy="99.7604166666668" r="12" fill="transparent"><title>15/07/2026: 70,9 kg</title></circle></g><g><circle cx="624" cy="173.66666666666634" r="4" stroke-width="2" class="fill-marca stroke-cartao"></circle><circle cx="624" cy="173.66666666666634" r="12" fill="transparent"><title>01/09/2026: 69,2 kg</title></circle></g></svg><details><summary class="cursor-pointer text-sm">Ver os dados em tabela</summary><table class="mt-2 text-left text-sm"><caption class="sr-only">Peso (kg)</caption><thead><tr><th scope="col">Data</th><th scope="col">Valor</th></tr></thead><tbody><tr><td>01/06/2026</td><td>72,4 kg</td></tr><tr><td>15/07/2026</td><td>70,9 kg</td></tr><tr><td>01/09/2026</td><td>69,2 kg</td></tr></tbody></table></details></figure>';

describe('GraficoLinha: marca por ponto (Plano 21, RN-355)', () => {
  const pontos = [{ data: '2026-09-01', valor: 69.2 }, { data: '2026-06-01', valor: 72.4 }, { data: '2026-07-15', valor: 70.85 }];
  const peso = (p: { data: string; valor: number; marca?: string }[]) => renderToStaticMarkup(createElement(GraficoLinha, { id: 'peso', titulo: 'Peso', unidade: 'kg', casas: 1, pontos: p }));
  it('sem marca, o HTML é idêntico ao de antes do Plano 21', () => {
    expect(peso(pontos)).toBe(SEM_MARCA_ANTES_DO_PLANO_21);
  });
  it('com marca: forma distinta (não só cor), o texto no <title> do ponto e a coluna "Observação" na tabela', () => {
    const html = peso([pontos[0], { ...pontos[1], marca: 'Gestante' }, { ...pontos[2], marca: 'estimado' }]);
    // os pontos sem marca continuam círculos; os marcados, losangos vazados
    expect((html.match(/<circle [^>]*r="4"/g) ?? []).length).toBe(1);
    expect((html.match(/<rect [^>]*transform="rotate\(45 /g) ?? []).length).toBe(2);
    expect(html).toContain('<title>01/06/2026: 72,4 kg (Gestante)</title>');
    expect(html).toContain('<title>15/07/2026: 70,9 kg (estimado)</title>');
    expect(html).toContain('<title>01/09/2026: 69,2 kg</title>');
    expect(html).toContain('<th scope="col">Data</th><th scope="col">Valor</th><th scope="col">Observação</th>');
    expect(html).toContain('<tr><td>01/06/2026</td><td>72,4 kg</td><td>Gestante</td></tr>');
    expect(html).toContain('<tr><td>15/07/2026</td><td>70,9 kg</td><td>estimado</td></tr>');
    expect(html).toContain('<tr><td>01/09/2026</td><td>69,2 kg</td><td></td></tr>');
  });
});
