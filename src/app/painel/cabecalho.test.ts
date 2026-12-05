import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Plano 29: o menu desenhado de verdade (o caminho atual vem do usePathname); o tema e a conta não interessam aqui
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), usePathname: () => '/painel/tarefas' }));
vi.mock('./alternar-tema', () => ({ AlternarTema: () => null }));
vi.mock('./menu-conta', () => ({ MenuConta: () => null }));
const { CabecalhoPainel } = await import('./cabecalho');
const { MenuPainel } = await import('./menu-painel');
import { ROTAS_DA_RECEPCAO } from './rotas-da-recepcao';

// Plano 08 (T14): o cabeçalho do painel é desenhado SÓ pelo layout (src/app/painel/layout.tsx). Nenhuma página nem layout
// interno desenha outro (menu em dobro). O layout não é barreira: toda página continua conferindo a sessão.
const RAIZ = path.resolve('src/app/painel');
const TSX = readdirSync(RAIZ, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile() && d.name.endsWith('.tsx'))
  .map((d) => path.relative(RAIZ, path.join(d.parentPath, d.name)).split(path.sep).join('/'))
  .sort();
const PAGINAS = TSX.filter((f) => f.endsWith('page.tsx'));
const ler = (f: string) => readFileSync(path.join(RAIZ, f), 'utf8');

describe('cabeçalho do painel (D20)', () => {
  it('o layout do painel desenha o CabecalhoPainel e lê a sessão com o DPA pendente permitido', () => {
    const s = ler('layout.tsx');
    expect(s).toMatch(/<CabecalhoPainel[\s/>]/);
    // Plano 26 (T6): o layout abre também para a recepção (as telas de aviso dela ficam dentro do painel)
    expect(s).toMatch(/requireEquipe\([^)]*permitirDpaPendente:\s*true/);
    expect(s).not.toMatch(/requireNutri\(/);
    expect(s).toMatch(/data-tema=/);
  });
  it('o link da marca tem o alvo de 44 px e o logo é decorativo (o nome do consultório já está no link)', () => {
    const s = ler('cabecalho.tsx');
    expect(s).toMatch(/<Link href="\/painel" className="[^"]*\bmin-h-11\b/);
    expect(s).toMatch(/<img src=\{marca\.logoUrl\} alt="" /);
  });
  it('o contêiner do layout não é flex: o <main className="mx-auto max-w-*"> das telas ocupa a largura até o máximo', () => {
    // num flex em coluna, item com margens laterais auto não estica: 17 telas ficariam com a largura do próprio conteúdo
    // className="…" ou className={`${FONTES_DO_PAINEL} …`} (P08-13: as fontes do painel com preload)
    const m = /<div data-tema=\{tema\}[^>]*className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(ler('layout.tsx'));
    const conteiner = m?.[1] ?? m?.[2];
    expect(conteiner).toBeDefined();
    expect(conteiner).not.toMatch(/(^|\s)(inline-)?(flex|grid)(\s|$)/);
  });
  it('o menu da conta fecha ao navegar, com Esc e com clique fora (o layout fica montado; o open do <details> é do DOM)', () => {
    expect(ler('menu-conta.tsx')).toMatch(/<DetalhesDaConta>[\s\S]*<summary[\s\S]*<\/DetalhesDaConta>/);
    const d = ler('detalhes-da-conta.tsx');
    expect(d).toMatch(/^'use client';/);
    expect(d).toMatch(/<details ref=\{ref\}[^>]*data-guia="conta"/);
    expect(d).toMatch(/usePathname\(\)/);
    expect(d).toMatch(/\[caminho\]/);
    expect(d).toContain("'Escape'");
    expect(d).toContain("'pointerdown'");
    expect(d).toContain("closest('a')");
  });
  it.each(TSX.filter((f) => !['layout.tsx', 'cabecalho.tsx'].includes(f)))('%s não desenha cabeçalho próprio', (f) => {
    const s = ler(f);
    expect(s).not.toMatch(/<Cabecalho(Painel)?[\s/>]/);
    expect(s).not.toMatch(/from '(\.\.\/)+cabecalho'|from '\.\/cabecalho'/);
  });
  // Plano 26 (RN-513): requireEquipe só nas páginas de ROTAS_DA_RECEPCAO (a guarda completa, com as actions e as rotas da
  // API, é a de rotas-da-recepcao.test.ts). Plano 22 (R22-11): acessoComDocumentos é requireNutri + o interruptor de documentos.
  it.each(PAGINAS)('%s confere a sessão (requireNutri, carregarProntuario ou acessoComDocumentos; requireEquipe só em ROTAS_DA_RECEPCAO)', (f) => {
    const rota = `/painel${f === 'page.tsx' ? '' : `/${f.replace(/\/page\.tsx$/, '')}`}`;
    expect(ler(f)).toMatch(ROTAS_DA_RECEPCAO.includes(rota) ? /requireEquipe\(|carregarCadastro\(/ : /requireNutri\(|carregarProntuario\(|acessoComDocumentos\(/);
  });

  // Plano 29 (RN-606): o número do dia chega como prop `tarefas` do layout → CabecalhoPainel → MenuPainel
  describe('contador de Tarefas (RN-606)', () => {
    const NENHUM = { mostrar: false, pendentes: 0 };
    const marca = { nome: 'Consultório Debby', cor: '#2f6f4e', corNoEscuro: '#7fc4a0', logoUrl: null } as never;
    const menu = (h: string) => /<nav aria-label="Menu do painel"[^>]*>([\s\S]*?)<\/nav>/.exec(h)?.[1] ?? '';
    const rotulos = (h: string) => [...menu(h).matchAll(/<a [^>]*>([^<]+)<\/a>/g)].map((m) => m[1]);
    const cabecalho = (tarefas?: { mostrar: boolean; pendentes: number }) =>
      renderToStaticMarkup(
        createElement(CabecalhoPainel, { marca, nome: 'Debby Silva', email: 'debby@ex.com', tema: 'claro', completo: true, progresso: null, exames: NENHUM, mensagens: NENHUM, tarefas }),
      );

    it('com a prop: "Tarefas (2)" logo depois de "Agenda", marcado em /painel/tarefas (aria-current)', () => {
      const h = cabecalho({ mostrar: true, pendentes: 2 });
      expect(rotulos(h)).toEqual(['Início', 'Pacientes', 'Agenda', 'Tarefas (2)', 'Diários', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
      const tag = /<a ([^>]*)>Tarefas \(2\)<\/a>/.exec(menu(h))?.[1] ?? '';
      expect(tag).toContain('href="/painel/tarefas"');
      expect(tag).toContain('aria-current="page"');
      expect(menu(h).match(/aria-current/g)).toHaveLength(1);
    });
    it('sem pendentes, só "Tarefas" (sem número); sem a prop, o menu fica como antes', () => {
      expect(rotulos(cabecalho({ mostrar: true, pendentes: 0 }))).toContain('Tarefas');
      expect(rotulos(cabecalho())).not.toContain('Tarefas');
      expect(rotulos(renderToStaticMarkup(createElement(MenuPainel, {})))).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
    });
    it('o layout passa o contador ao cabeçalho, e o cabeçalho ao menu', () => {
      expect(ler('layout.tsx')).toMatch(/<CabecalhoPainel[^>]*\btarefas=\{tarefas\}/);
      expect(ler('cabecalho.tsx')).toMatch(/<MenuPainel[^>]*\btarefas=\{tarefas\}/);
    });
  });
});
