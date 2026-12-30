import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AssinaturaForm } from './assinatura-form';

// E2-09 (revisão, rev1 nº2): numa conta do ciclo (teste, em atraso, só exportar, encerrada), o select "Situação" não pode
// cair em "Isenta" (a primeira opção): a opção "<estado> (manter)" vem selecionada, e o servidor só troca o plano.
const acao = async () => undefined;
const html = (estado: string) =>
  renderToStaticMarkup(createElement(AssinaturaForm, { tenantId: 't', acao, estado, plano: 'consultorio', desde: new Date('2027-03-01T15:00:00Z'), conta: 'Consultório' }));
const daSituacao = (h: string) => /<select id="assinatura-estado-t"[^>]*>(.*?)<\/select>/.exec(h)?.[1] ?? '';
const selecionada = (h: string) => /<option value="([^"]*)" selected="">([^<]*)<\/option>/.exec(daSituacao(h))?.slice(1, 3) ?? null;

describe('AssinaturaForm: a situação de uma conta do ciclo (E2-09)', () => {
  it.each([
    ['teste', 'Teste (manter)'],
    ['em_atraso', 'Em atraso (manter)'],
    ['so_exportar', 'Só exportar (manter)'],
    ['encerrada', 'Encerrada (manter)'],
  ])('%s: "%s" selecionada, nunca "Isenta"', (estado, rotulo) => {
    expect(selecionada(html(estado))).toEqual(['manter', rotulo]);
  });

  it('nos estados da admin, a própria situação selecionada e sem a opção de manter', () => {
    for (const [estado, nome] of [['isenta', 'Isenta'], ['ativa', 'Ativa'], ['pausada', 'Pausada']]) {
      const h = html(estado);
      expect(selecionada(h)).toEqual([estado, nome]);
      expect(h).not.toContain('(manter)');
    }
  });
});
