import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./actions', () => ({ definirNpsAction: async () => {} }));
const { NpsSecao } = await import('./nps-secao');
const { MSG_NPS } = await import('@/modules/nps/constantes');

/** PD-135 (RN-NPS-01): a seção "Pesquisa de satisfação (NPS)" de Configurações — opt-in, com a explicação ligada à caixa. */
describe('Configurações > Pesquisa de satisfação (NPS)', () => {
  it('a caixa com o rótulo da spec, desmarcada quando desligada, a explicação em aria-describedby e "Salvar"', () => {
    const h = renderToStaticMarkup(createElement(NpsSecao, { ligado: false, salva: false }));
    expect(h).toMatch(/<h2 id="nps-titulo"[^>]*>Pesquisa de satisfação \(NPS\)<\/h2>/);
    expect(h).toMatch(/<input id="enviarNps" type="checkbox" aria-describedby="nps-explicacao"[^>]*name="enviarNps" value="on"/);
    expect(h).not.toContain('checked=""');
    expect(h).toMatch(/<label for="enviarNps">Enviar pesquisa de satisfação \(NPS\)<\/label>/);
    expect(h).toContain(`<p id="nps-explicacao" class="text-sm text-suave">${MSG_NPS.configuracao.explicacao}</p>`);
    expect(h).toContain('a recepção não vê, nada é publicado e a IA não lê');
    expect(h).toContain('data-guia="nps-config"');
    expect(h).not.toContain(MSG_NPS.configuracao.salva);
  });

  it('ligada: a caixa marcada; depois de salvar, o retorno em role="status"', () => {
    const h = renderToStaticMarkup(createElement(NpsSecao, { ligado: true, salva: true }));
    expect(h).toContain('checked=""');
    expect(h).toMatch(new RegExp(`role="status"[^>]*>${MSG_NPS.configuracao.salva}<`));
  });
});
