import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { secoesDoPortal } from '@/app/p/navegacao';
import { BarraDeAcoes } from './barra-de-acoes';
import { CabecalhoDetalhe } from './cabecalho-detalhe';
import { CabecalhoSecao } from './cabecalho-secao';
import { NavInferior } from './nav-inferior';

const MARCA = { nome: 'Consultório Debby', cor: '#1d6b5a', corNoEscuro: '#6fcfb2', logoUrl: '/api/arquivos?x=1' };

describe('moldura do portal (Plano 16, §4.2)', () => {
  it('cabeçalho da seção: marca, h1 da seção, sem a lista de seções (que mora na barra de baixo) e sem faixa colorida', () => {
    const html = renderToStaticMarkup(createElement(CabecalhoSecao, { marca: MARCA, titulo: 'Plano de hoje', mensagens: null }));
    // (o React 19 põe um <link rel="preload"> do logo antes: sem âncora no começo)
    expect(html).toMatch(/<header class="[^"]*\bflex\b/);
    expect(html).not.toContain('bg-faixa');
    expect(html).toContain('Acompanhamento com Consultório Debby');
    expect(html).toContain('alt="Logo de Consultório Debby"');
    expect(html).toMatch(/<h1[^>]*>Plano de hoje<\/h1>/);
    expect(html).not.toContain('<nav');
    expect(html).toMatch(/<\/header><p role="status"/); // o SeloOffline logo depois do cabeçalho (região viva sempre montada)
  });

  it('cabeçalho de Hoje (com a data): a data por extenso acima do h1 e o data-guia="faixa" do tour, só nele', () => {
    const hoje = renderToStaticMarkup(createElement(CabecalhoSecao, { marca: MARCA, titulo: 'Bom dia, Paula', mensagens: 2, data: 'domingo, 13 de dezembro' }));
    expect(hoje).toContain('data-guia="faixa"');
    expect(hoje).toMatch(/domingo, 13 de dezembro<\/p><h1/);
    expect(renderToStaticMarkup(createElement(CabecalhoSecao, { marca: MARCA, titulo: 'Plano', mensagens: null }))).not.toContain('data-guia');
  });

  it('barra de seções fixa: nav "Seções" com a atual marcada (aria-current + pílula), grade de 5 colunas e data-guia da seção Eu', () => {
    const html = renderToStaticMarkup(createElement(NavInferior, { secoes: secoesDoPortal({ exames: true }), atual: '/p/plano' }));
    expect(html).toContain('<nav aria-label="Seções"');
    expect(html).toContain('data-nav-inferior=""');
    expect(html).toMatch(/<nav [^>]*class="[^"]*\bsticky\b[^"]*\bbottom-0\b/);
    expect(html).toMatch(/<ul class="[^"]*\bgrid-cols-5\b/);
    expect(html).toMatch(/<a [^>]*aria-current="page"[^>]*href="\/p\/plano"|<a [^>]*href="\/p\/plano"[^>]*aria-current="page"/);
    expect((html.match(/aria-current="page"/g) ?? []).length).toBe(1);
    expect(html).toContain('data-guia="secao-eu"');
  });

  it('quatro seções sem "Exames" (RN-192): grade de 4 colunas', () => {
    const html = renderToStaticMarkup(createElement(NavInferior, { secoes: secoesDoPortal({ exames: false }), atual: '/p/perfil' }));
    expect(html).toMatch(/<ul class="[^"]*\bgrid-cols-4\b/);
    expect(html).not.toContain('>Exames<');
  });

  it('tela de detalhe: "Voltar" de 44 px com nome acessível e o h1 focável, sem a lista de seções', () => {
    const html = renderToStaticMarkup(createElement(CabecalhoDetalhe, { titulo: 'Minhas consultas', voltar: { href: '/p/jornada', secao: 'Jornada' } }));
    expect(html).toMatch(/<a [^>]*aria-label="Voltar para Jornada"/);
    expect(html).toContain('href="/p/jornada"');
    expect(html).toMatch(/<a [^>]*class="[^"]*\bsize-11\b/);
    expect(html).toMatch(/<h1 id="titulo-da-tela" tabindex="-1"[^>]*>Minhas consultas<\/h1>/);
    expect(html).not.toContain('aria-label="Seções"');
  });

  it('tela de detalhe no layout B: cabeçalho claro e fixo (sem faixa colorida nem foco branco), h1 visível', () => {
    const html = renderToStaticMarkup(createElement(CabecalhoDetalhe, { titulo: 'Minhas consultas', voltar: { href: '/p/jornada', secao: 'Jornada' } }));
    const cabecalho = /<header class="([^"]*)"/.exec(html)?.[1].split(' ') ?? [];
    for (const c of ['sticky', 'top-0', 'z-10', 'border-b', 'border-borda', 'bg-fundo', 'text-texto']) expect(cabecalho).toContain(c);
    expect(html).not.toContain('bg-faixa');
    expect(html).toContain('data-cabecalho-fixo=""'); // o globals.css dá scroll-padding-top por ele (WCAG 2.4.11)
    expect(html).not.toContain('data-sobre-marca');
    expect(html).not.toContain('text-white');
    expect(html).not.toMatch(/<h1[^>]*sr-only/);
  });

  it('barra de ações (só em Hoje): "Enviar exame" só com o recebimento ligado (RN-215); "Agendar" leva a Minhas consultas no teto', () => {
    const com = renderToStaticMarkup(createElement(BarraDeAcoes, { exames: true, podeAgendar: true }));
    expect(com).toContain('<nav aria-label="Ações" data-guia="acoes"');
    expect(com).toMatch(/href="\/p\/diario\?foto=1#registrar"[^>]*>.*Foto da refeição/);
    expect(com).toMatch(/href="\/p\/exames#enviar"[^>]*>.*Enviar exame/);
    expect(com).toMatch(/href="\/p\/agenda\/nova"[^>]*>.*Agendar/);
    const sem = renderToStaticMarkup(createElement(BarraDeAcoes, { exames: false, podeAgendar: false }));
    expect(sem).not.toContain('Enviar exame');
    expect(sem).toMatch(/href="\/p\/agenda"[^>]*>.*Agendar/);
  });
});
