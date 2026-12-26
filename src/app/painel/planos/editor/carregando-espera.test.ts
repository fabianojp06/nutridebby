import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../refeicoes/actions', () => ({}));
vi.mock('./ligados-actions', () => ({}));

const { ConteudoDoBotao, ESPERA_MINHAS_REFEICOES } = await import('./minhas-refeicoes');
const { Ligar, ESPERA_LIGADOS } = await import('./ligado-ao-plano');
const { Resultados } = await import('./dialogo-busca');
const { Buscando, MSG_BUSCANDO } = await import('@/app/painel/alimentos/busca-alimento');

const resultados = (carregando: boolean, lista: [] | null) =>
  renderToStaticMarkup(createElement(Resultados, { id: 'x', erro: false, carregando, lista, rotulo: () => '', detalhe: () => '', acao: () => null }));
const ligar = (pendente: boolean) =>
  renderToStaticMarkup(createElement(Ligar, { rotulo: 'Ligar', campo: 'Lista', opcoes: [{ id: 'a', texto: 'A' }], cheio: false, pendente, erro: '', aoLigar: async () => true }));

describe('esperas do editor de planos', () => {
  it('botões de salvar e carregar refeição: arco e texto só com pendente', () => {
    const parado = renderToStaticMarkup(createElement(ConteudoDoBotao, { pendente: false, espera: ESPERA_MINHAS_REFEICOES.salvando, children: 'Salvar' }));
    expect(parado).toBe('Salvar');
    const salvando = renderToStaticMarkup(createElement(ConteudoDoBotao, { pendente: true, espera: ESPERA_MINHAS_REFEICOES.salvando, children: 'Salvar' }));
    expect(salvando).toContain('<svg aria-hidden="true"');
    expect(salvando).toContain('Salvando…');
    expect(renderToStaticMarkup(createElement(ConteudoDoBotao, { pendente: true, espera: ESPERA_MINHAS_REFEICOES.carregando, children: 'Carregar' }))).toContain('Carregando…');
  });

  it('Ligar: com pendente mostra "Ligando…", aria-busy e botão desligado', () => {
    const h = ligar(true);
    expect(h).toContain(ESPERA_LIGADOS.ligando);
    expect(h).toContain('aria-busy="true"');
    expect(h).toContain('<svg aria-hidden="true"');
    expect(ligar(false)).not.toContain('aria-busy');
    expect(ligar(false)).not.toContain('Ligando');
  });

  it('Resultados do diálogo de busca: "Buscando…" só enquanto carrega sem lista', () => {
    expect(resultados(true, null)).toContain('Buscando…');
    expect(resultados(true, null)).toContain('<svg aria-hidden="true"');
    expect(resultados(false, null)).not.toContain('Buscando');
    expect(resultados(true, [])).not.toContain('Buscando');
  });

  it('BuscaAlimento: linha de espera sem role', () => {
    const h = renderToStaticMarkup(createElement(Buscando, { ativo: true }));
    expect(h).toContain(MSG_BUSCANDO);
    expect(h).toContain('aria-live="polite"');
    expect(h).not.toContain('role=');
    expect(renderToStaticMarkup(createElement(Buscando, { ativo: false }))).not.toContain('Buscando');
  });
});
