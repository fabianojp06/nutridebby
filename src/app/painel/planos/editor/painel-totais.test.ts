import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PainelTotais } from './painel-totais';

const total = { kcal: 1800, proteina: 90, carboidrato: 220, lipidio: 60, fibra: 25 } as never;
const html = (extra: Record<string, unknown>) => renderToStaticMarkup(createElement(PainelTotais, { total, meta: 2000, pesoKg: 71, mostrarGkg: true, ...extra } as never));

describe('painel de totais do editor: "(estimado)" no peso dos g/kg (Plano 21, AF-D52)', () => {
  it('com pesoEstimado, o texto dos g/kg leva o peso e a marca', () => {
    expect(html({ pesoEstimado: true })).toContain('g/kg calculados com o peso de 71,00 kg (estimado)');
  });
  it('sem a marca, nada muda em relação a hoje', () => {
    expect(html({ pesoEstimado: false })).not.toContain('(estimado)');
    expect(html({})).not.toContain('(estimado)');
  });
  it('sem peso ou sem g/kg, a marca não aparece', () => {
    expect(html({ pesoEstimado: true, pesoKg: null })).not.toContain('(estimado)');
    expect(html({ pesoEstimado: true, mostrarGkg: false })).not.toContain('(estimado)');
  });
});
