import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { secoesDoPortal } from '@/app/p/navegacao';
import { NavInferior } from '@/components/portal/nav-inferior';
import type { BaseDoProgresso } from '@/modules/portal/progresso-dia-regras';
import { AtalhosDoDia, CartaoDeProgresso, PainelDoDia } from './painel-do-dia';

const base = (o: Partial<BaseDoProgresso> = {}): BaseDoProgresso => ({
  hoje: '2026-12-15',
  refeicoes: { feitas: 2, total: 4 },
  metas: { total: 2 },
  consulta: { total: 0, feita: false },
  diarioHoje: true,
  diasAnteriores: ['2026-12-14', '2026-12-13'],
  ...o,
});
const tela = (b: BaseDoProgresso, metas: { hoje: boolean | null }[] = [{ hoje: true }, { hoje: null }]) =>
  renderToStaticMarkup(createElement(PainelDoDia, { base: b, metasIniciais: metas }, createElement(Fragment, null, createElement(CartaoDeProgresso), createElement(AtalhosDoDia))));

describe('Hoje: cartão de progresso e atalhos (Proposta B)', () => {
  it('anel com role="img" e texto, sequência, 7 pontos com texto, frase do que falta e foco branco (data-sobre-marca)', () => {
    const html = tela(base());
    expect(html).toContain('data-sobre-marca=""');
    expect(html).toMatch(/<svg[^>]*role="img"[^>]*aria-label="3 de 6 tarefas do dia feitas"/);
    expect(html).toContain('3 dias seguidos');
    expect(html).toMatch(/role="img" aria-label="Últimos 7 dias: 3 dias com registro"/);
    expect((html.match(/rounded-full border-2 border-p-marco bg-p-marco/g) ?? []).length).toBe(3);
    expect(html).toContain('Falta registrar 2 refeições e marcar 1 meta.');
    expect(html).toContain('motion-safe:transition'); // prefers-reduced-motion: sem animação
    expect(html).not.toMatch(/#[0-9a-f]{3,6}\b/i); // só tokens do tema
  });
  it('atalhos: Refeições "2 de 4" com Registrar; Metas "1 de 2" com o botão para o card', () => {
    const html = tela(base());
    expect(html).toMatch(/<h2[^>]*>.*Refeições<\/h2>/);
    expect(html).toContain('de 4');
    expect(html).toContain('href="/p/diario#registrar"');
    expect(html).toContain('href="#card-metas"');
    expect(html).toContain('>Marcar<');
  });
  it('sem tarefas e sem sequência: texto neutro, sem culpa nem pressão; sem metas, "Ver metas"', () => {
    const html = tela(base({ refeicoes: { feitas: 0, total: 0 }, metas: { total: 0 }, diarioHoje: false, diasAnteriores: [] }), []);
    expect(html).toContain('aria-label="Sem tarefas hoje"');
    expect(html).toContain('Um registro hoje começa uma nova sequência');
    expect(html).toContain('Nada para marcar hoje.');
    expect(html).toContain('Sem refeições no plano hoje');
    expect(html).toContain('href="/p/metas"');
    expect(html).not.toMatch(/perdeu|perdida|falhou/i);
  });
});

describe('Hoje: barra de seções embaixo (Proposta B, RN-190)', () => {
  it('as mesmas seções, atual com aria-current, "Eu" com o gancho do tour, 4 colunas sem "Exames"', () => {
    const com = renderToStaticMarkup(createElement(NavInferior, { secoes: secoesDoPortal({ exames: true }), atual: '/p/inicio' }));
    expect(com).toContain('<nav aria-label="Seções"');
    expect((com.match(/aria-current="page"/g) ?? []).length).toBe(1);
    expect(com).toMatch(/<a [^>]*aria-current="page"[^>]*href="\/p\/inicio"|<a [^>]*href="\/p\/inicio"[^>]*aria-current="page"/);
    expect(com).toContain('data-guia="secao-eu"');
    for (const r of ['Hoje', 'Jornada', 'Plano', 'Exames', 'Eu']) expect(com).toContain(r);
    expect(com).toContain('grid-cols-5');
    const sem = renderToStaticMarkup(createElement(NavInferior, { secoes: secoesDoPortal({ exames: false }), atual: '/p/inicio' }));
    expect(sem).toContain('grid-cols-4');
    expect(sem).not.toContain('>Exames<');
  });
});
