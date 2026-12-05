import { readFileSync } from 'node:fs';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AgendarForm } from './agendar-form';

/**
 * Plano 28 (RN-570, §7.2, SP-D73): o formulário de agendamento público dentro do site. As cores saem dos tokens
 * (`src/app/painel/cores.test.ts`, com `src/app/n` em `PASTAS`); dentro do site, os links das semanas voltam à seção
 * "Agendar consulta" (`#agendar`) e os títulos descem um nível (`nivelTitulo="h3"`). Sem as props novas, a página de
 * agendamento de hoje não muda. `.test.ts` com `createElement`: o Vitest só inclui `*.test.ts`.
 */
type Props = ComponentProps<typeof AgendarForm>;
const BASE: Props = {
  slug: 'debby',
  siteKey: 'k',
  locais: [],
  localInicial: null,
  semana: { rotulo: '12/10/2026 a 18/10/2026', anterior: '2026-10-05', proxima: '2026-10-19' },
  horarios: [],
  termo: { titulo: 'Termo de uso', paragrafos: ['Parágrafo.'], rotulo: 'Li e aceito', versao: '1.0' },
};
const html = (extra: Partial<Props> = {}) => renderToStaticMarkup(createElement(AgendarForm, { ...BASE, ...extra }));
const hrefs = (h: string) => [...h.matchAll(/<a [^>]*href="([^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));

describe('AgendarForm (RN-570, SP-D73)', () => {
  it('sem as props novas: a saída de hoje — h2 "Escolha o horário" e "Seus dados", h3 do termo, semanas sem âncora', () => {
    const h = html();
    expect(h).toContain('<h2 id="horario"');
    expect(h).toContain('<h2 id="dados"');
    expect(h).toContain('<h3 id="termo-titulo"');
    expect(hrefs(h)).toEqual(['/n/debby?semana=2026-10-05', '/n/debby?semana=2026-10-19']);
  });

  it('dentroDoSite: os links das semanas terminam em #agendar (voltam à seção, não ao topo)', () => {
    expect(hrefs(html({ dentroDoSite: true }))).toEqual([
      '/n/debby?semana=2026-10-05#agendar',
      '/n/debby?semana=2026-10-19#agendar',
    ]);
  });

  it('nivelTitulo="h3": os títulos descem um nível (h3 e, no termo, h4) e nenhum h2 sobra', () => {
    const h = html({ nivelTitulo: 'h3' });
    expect(h).toContain('<h3 id="horario"');
    expect(h).toContain('<h3 id="dados"');
    expect(h).toContain('<h4 id="termo-titulo"');
    expect(h).not.toMatch(/<h2[\s>]/);
  });

  it('tokens: botão de components/ui (alvo de 44 px) e campos com border-campo', () => {
    const h = html();
    expect(h).toMatch(/<button[^>]*class="[^"]*\bmin-h-11\b[^"]*\bbg-destaque\b/);
    for (const m of h.matchAll(/<input [^>]*id="(nome|email|telefone)"[^>]*class="([^"]*)"/g)) expect(m[2]).toMatch(/\bborder-campo\b/);
    expect(h).toMatch(/id="termo-titulo"/);
    expect(h).toMatch(/<section aria-labelledby="termo-titulo" class="[^"]*\bborder-campo\b/);
  });

  it('320 px e 200% do texto: a navegação das semanas quebra linha e os links têm alvo de 44 px (T6b, I2)', () => {
    const h = html();
    const nav = h.match(/<nav aria-label="Semana" class="([^"]*)"/);
    expect(nav?.[1]).toMatch(/\bflex-wrap\b/);
    const links = [...h.matchAll(/<a [^>]*class="([^"]*)"[^>]*>(Semana anterior|Próxima semana)<\/a>/g)];
    expect(links).toHaveLength(2);
    for (const m of links) expect(m[1]).toMatch(/\binline-flex\b.*\bmin-h-11\b.*\bitems-center\b/);
  });

  it('mensagens do formulário pelo Aviso de components/ui: erro (alert) e "agendada" (status), nunca cor fixa', () => {
    // as duas só aparecem depois de uma resposta da API (estado do cliente): conferidas no fonte, como tema.test.ts
    const src = readFileSync('src/app/n/[slug]/agendar-form.tsx', 'utf8');
    expect(src).toMatch(/import \{ Aviso \} from '@\/components\/ui\/aviso'/);
    expect(src).toMatch(/<Aviso tipo="erro">\{erro\}<\/Aviso>/);
    expect(src).toMatch(/<Aviso tipo="ok">\{MSG_PUBLICO\.agendada\(quando\)\}<\/Aviso>/);
  });
});
