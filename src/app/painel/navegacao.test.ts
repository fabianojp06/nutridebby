import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { classeDoItem, iniciais, ITEM_EXAMES, ITEM_MENSAGENS, ITEM_TAREFAS, ITENS_DO_MENU, itemAtual, itensDoMenu, rotuloDoItem } from './navegacao';

const caminho = vi.hoisted(() => ({ atual: '/painel' }));
vi.mock('next/navigation', () => ({ usePathname: () => caminho.atual }));
const { MenuPainel } = await import('./menu-painel');
import { MSG_METAS } from '@/modules/metas/constantes';

describe('menu do painel (D20)', () => {
  it('iniciais: duas primeiras palavras, maiúsculas', () => {
    expect(iniciais('débora  lima souza')).toBe('DL');
    expect(iniciais('Consultório')).toBe('C');
  });
  it('os itens fixos, nesta ordem (Plano 20: "Financeiro" entre "Conteúdos" e "Configurações")', () => {
    expect(ITENS_DO_MENU.map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
  });
  it.each([
    ['/painel', '/painel'],
    ['/painel/pacientes/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b/exames', '/painel/pacientes'],
    ['/painel/agenda/horarios', '/painel/agenda'],
    ['/painel/whatsapp', '/painel/configuracoes'],
    ['/painel/alimentos/novo', '/painel/configuracoes'],
    ['/painel/planos/modelos', '/painel/configuracoes'],
    ['/painel/planos/biblioteca/has-1800', '/painel/configuracoes'],
    ['/painel/anamnese/modelos/novo', '/painel/configuracoes'],
    ['/painel/configuracoes/perfil', '/painel/configuracoes'],
    ['/painel/ajuda', null],
    ['/painel/pacientesx', null],
    ['/painel/financeiro', '/painel/financeiro'],
    ['/painel/financeiro/configuracoes', '/painel/financeiro'],
    ['/painel/financeiro/lancamentos/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b', '/painel/financeiro'],
    ['/painel/financeirox', null],
    // Plano 28 (§4.1): as telas do site profissional marcam "Configurações"
    ['/painel/site', '/painel/configuracoes'],
    ['/painel/site/opinioes', '/painel/configuracoes'],
    ['/painel/site/previa', '/painel/configuracoes'],
    ['/painel/sitex', null],
  ])('%s → %s', (caminho, item) => expect(itemAtual(caminho)).toBe(item));
  it('o item ativo se distingue por algo além da cor (WCAG 1.4.1): no escuro a pílula some contra o cartão', () => {
    const ativo = classeDoItem(true).split(/\s+/);
    const outro = classeDoItem(false).split(/\s+/);
    for (const c of ['font-semibold', 'underline', 'decoration-2']) {
      expect(ativo).toContain(c);
      expect(outro).not.toContain(c);
    }
    expect(ativo).toContain('bg-destaque');
    expect(readFileSync('src/app/painel/menu-painel.tsx', 'utf8')).toMatch(/className=\{classeDoItem\(atual === i\.href\)\}/);
  });
  it('Plano 12 (D11): "Exames recebidos" entra depois de "Diários" só quando pedido, com o contador no rótulo; marca as subpáginas', () => {
    expect(itensDoMenu({ exames: false, mensagens: false }).map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
    expect(itensDoMenu({ exames: true, mensagens: false }).map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Exames recebidos', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
    expect(rotuloDoItem(ITEM_EXAMES.rotulo, 3)).toBe('Exames recebidos (3)');
    expect(rotuloDoItem(ITEM_EXAMES.rotulo, 0)).toBe('Exames recebidos');
    expect(itemAtual('/painel/exames-recebidos')).toBe('/painel/exames-recebidos');
    expect(itemAtual('/painel/exames-recebidos/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b')).toBe('/painel/exames-recebidos');
  });
  it('Plano 25 (CH-D14): "Mensagens" no lugar de "Dúvidas dos pacientes", antes de "Conteúdos", com ou sem "Exames recebidos"; marca a caixa, a conversa e a fila /painel/duvidas', () => {
    expect(ITEM_MENSAGENS).toEqual({ href: '/painel/mensagens', rotulo: 'Mensagens' });
    expect(itensDoMenu({ exames: false, mensagens: true }).map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Mensagens', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
    expect(itensDoMenu({ exames: true, mensagens: true }).map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Exames recebidos', 'Mensagens', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
    for (const exames of [false, true]) for (const mensagens of [false, true]) expect(itensDoMenu({ exames, mensagens }).map((i) => i.rotulo)).not.toContain('Dúvidas dos pacientes');
    expect(rotuloDoItem(ITEM_MENSAGENS.rotulo, 2)).toBe('Mensagens (2)');
    expect(itemAtual('/painel/mensagens')).toBe('/painel/mensagens');
    expect(itemAtual('/painel/mensagens/nova')).toBe('/painel/mensagens');
    expect(itemAtual('/painel/mensagens/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b')).toBe('/painel/mensagens');
    expect(itemAtual('/painel/duvidas')).toBe('/painel/mensagens');
    expect(itemAtual('/painel/duvidas/123')).toBe('/painel/mensagens');
    expect(itemAtual('/painel/duvidasx')).toBeNull();
    expect(itemAtual('/painel/mensagensx')).toBeNull();
  });
  it('Plano 20 (RN-327): "Financeiro" para toda nutricionista, entre "Conteúdos" e "Configurações", em todas as combinações do menu', () => {
    for (const exames of [false, true])
      for (const mensagens of [false, true]) {
        const rotulos = itensDoMenu({ exames, mensagens }).map((i) => i.rotulo);
        expect(rotulos.indexOf('Financeiro'), `${exames}/${mensagens}`).toBe(rotulos.indexOf('Conteúdos') + 1);
        expect(rotulos.at(-1)).toBe('Configurações');
        expect(rotulos.at(-3)).toBe('Financeiro'); // Plano 26: "Relatórios" entre os dois
      }
    expect(itensDoMenu({ exames: true, mensagens: true })).toHaveLength(10); // R-310: o máximo do menu (10 com "Relatórios", Plano 26)
  });
  it('Plano 26 (§4.1): "Relatórios" entre "Financeiro" e "Configurações", em todas as combinações do menu; marca as seções', () => {
    expect(ITENS_DO_MENU.map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
    for (const exames of [false, true])
      for (const mensagens of [false, true]) {
        const rotulos = itensDoMenu({ exames, mensagens }).map((i) => i.rotulo);
        expect(rotulos.slice(-3), `${exames}/${mensagens}`).toEqual(['Financeiro', 'Relatórios', 'Configurações']);
      }
    for (const caminho of ['/painel/relatorios', '/painel/relatorios/agenda', '/painel/relatorios/ranking', '/painel/relatorios/imprimir'])
      expect(itemAtual(caminho), caminho).toBe('/painel/relatorios');
    expect(itemAtual('/painel/relatoriosx')).toBeNull();
  });
});

describe('Plano 25 (RN-459): o item "Mensagens" do menu', () => {
  const menu = (n: number, onde = '/painel') => {
    caminho.atual = onde;
    return renderToStaticMarkup(createElement(MenuPainel, { exames: { mostrar: false, pendentes: 0 }, mensagens: { mostrar: true, pendentes: n } }));
  };
  const linkDeMensagens = (html: string) => /<a [^>]*href="\/painel\/mensagens"[^>]*>[^<]*<\/a>/.exec(html)?.[0] ?? '';
  it('sem pendentes: só "Mensagens", sem aria-label; nunca "Dúvidas dos pacientes"', () => {
    const h = menu(0);
    expect(linkDeMensagens(h)).toMatch(/>Mensagens<\/a>$/);
    expect(linkDeMensagens(h)).not.toContain('aria-label');
    expect(h).not.toContain('Dúvidas dos pacientes');
    expect(h).not.toContain('/painel/duvidas');
  });
  it('com pendentes: "Mensagens ({n})" e o aria-label no singular e no plural', () => {
    expect(linkDeMensagens(menu(1))).toContain('aria-label="Mensagens, 1 não lida"');
    expect(linkDeMensagens(menu(1))).toMatch(/>Mensagens \(1\)<\/a>$/);
    expect(linkDeMensagens(menu(3))).toContain('aria-label="Mensagens, 3 não lidas"');
    expect(linkDeMensagens(menu(3))).toMatch(/>Mensagens \(3\)<\/a>$/);
  });
  it('marcado (aria-current) na caixa e na fila de dúvidas', () => {
    expect(linkDeMensagens(menu(0, '/painel/duvidas'))).toContain('aria-current="page"');
    expect(linkDeMensagens(menu(0, '/painel/mensagens/nova'))).toContain('aria-current="page"');
    expect(linkDeMensagens(menu(0, '/painel/agenda'))).not.toContain('aria-current');
  });

  it('Plano 22 (EP-D51): as telas de /painel/exames moram no hub e marcam "Configurações"; "Exames recebidos" continua com o próprio item', () => {
    expect(itemAtual('/painel/exames/catalogo')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/exames/catalogo/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/exames/modelos/novo')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/exames-recebidos')).toBe('/painel/exames-recebidos');
    expect(itemAtual('/painel/exames-recebidos/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b')).toBe('/painel/exames-recebidos');
  });

  it('Plano 26 (RN-514, US-490): o menu da recepção é só Início, Pacientes, Agenda e Relatórios; com a permissão, + Financeiro', () => {
    const rotulos = (o: Parameters<typeof itensDoMenu>[0]) => itensDoMenu(o).map((i) => i.rotulo);
    expect(rotulos({ exames: false, papel: 'recepcao', financeiro: false })).toEqual(['Início', 'Pacientes', 'Agenda', 'Relatórios']);
    expect(rotulos({ exames: false, papel: 'recepcao', financeiro: true })).toEqual(['Início', 'Pacientes', 'Agenda', 'Financeiro', 'Relatórios']);
    // os itens clínicos e as Configurações nunca entram no dela, nem com o contador ligado (o layout nem lê os contadores)
    for (const exames of [false, true])
      for (const mensagens of [false, true])
        for (const financeiro of [false, true])
          expect(rotulos({ exames, mensagens, papel: 'recepcao', financeiro }).filter((r) => /^(Diários|Exames recebidos|Dúvidas dos pacientes|Mensagens|Conteúdos|Configurações)$/.test(r)), `${exames}/${mensagens}/${financeiro}`).toEqual([]);
  });
  it('Plano 26: o menu da nutricionista não muda com o papel explícito (a permissão do Financeiro não se aplica a ela)', () => {
    for (const exames of [false, true])
      for (const mensagens of [false, true])
        for (const financeiro of [false, true])
          expect(itensDoMenu({ exames, mensagens, papel: 'nutri', financeiro }), `${exames}/${mensagens}/${financeiro}`).toEqual(itensDoMenu({ exames, mensagens }));
  });
  it('Plano 26 (§4.1): o cadastro da recepção (/painel/cadastro/{id}) marca "Pacientes"', () => {
    for (const caminho of ['/painel/cadastro/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b', '/painel/cadastro/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b/consultas'])
      expect(itemAtual(caminho), caminho).toBe('/painel/pacientes');
    expect(itemAtual('/painel/cadastrox')).toBeNull();
  });

  it('Plano 22 (T10b, EP-D51): as telas de /painel/prescricao moram no hub e marcam "Configurações"', () => {
    expect(itemAtual('/painel/prescricao/itens')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/prescricao/itens/novo')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/prescricao/itens/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/prescricao/modelos/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/prescricaox')).toBeNull();
  });
  it('Plano 27 (spec §4.1): "Questionários pré-consulta" mora no hub Configurações; o menu não ganha item', () => {
    for (const caminho of ['/painel/questionarios', '/painel/questionarios/novo', '/painel/questionarios/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b'])
      expect(itemAtual(caminho), caminho).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/questionariosx')).toBeNull();
    expect(itensDoMenu({ exames: true, mensagens: true }).map((i) => i.href)).not.toContain('/painel/questionarios');
  });
  it('Plano 27 (QP-D63): os cartões "Questionários pré-consulta" e "Modelos de metas" no fim do hub, nessa ordem', () => {
    const pagina = readFileSync('src/app/painel/configuracoes/page.tsx', 'utf8');
    const cartoes = /const CARTOES = \[([\s\S]*?)\n\];/.exec(pagina)?.[1] ?? '';
    const hrefs = [...cartoes.matchAll(/href: '([^']+)'/g)].map((m) => m[1]);
    expect(hrefs.slice(-7, -5)).toEqual(['/painel/questionarios', '/painel/metas']); // Plano 28: "Site profissional" e, no Plano 29, "Formulários" vêm depois; depois "Google Agenda"; Planos e Cobrança (E1-06): "Plano e cobrança"; E2-06: "Exportação completa" fecha a lista
    expect(cartoes).toContain('titulo: MSG_QUESTIONARIO.titulo, texto: MSG_QUESTIONARIO.cartaoConfiguracoes');
    expect(cartoes).toContain("{ href: '/painel/metas', titulo: MSG_METAS.configuracoes.titulo, texto: MSG_METAS.configuracoes.texto }");
    expect(MSG_METAS.configuracoes).toEqual({ titulo: 'Modelos de metas', texto: 'Metas prontas para dar aos pacientes.' });
  });
  it('Plano 27 (spec §4.1, T7a): "Modelos de metas" mora no hub Configurações; o menu não ganha item', () => {
    for (const caminho of ['/painel/metas', '/painel/metas/novo', '/painel/metas/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b'])
      expect(itemAtual(caminho), caminho).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/metasx')).toBeNull();
    expect(itensDoMenu({ exames: true, mensagens: true }).map((i) => i.href)).not.toContain('/painel/metas');
  });
});

describe('Plano 29 (TN-D55, RN-606): o item "Tarefas" do menu', () => {
  const rotulos = (o: Parameters<typeof itensDoMenu>[0], fixos?: Parameters<typeof itensDoMenu>[1]) => itensDoMenu(o, fixos).map((i) => i.rotulo);
  it('"Tarefas" logo depois de "Agenda"; sem ele o menu é o de antes', () => {
    expect(ITEM_TAREFAS).toEqual({ href: '/painel/tarefas', rotulo: 'Tarefas' });
    expect(rotulos({ exames: false, tarefas: true })).toEqual(['Início', 'Pacientes', 'Agenda', 'Tarefas', 'Diários', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações']);
    expect(rotulos({ exames: false, tarefas: false })).not.toContain('Tarefas');
  });
  it('as âncoras são por href, nunca por índice: "Exames recebidos" logo depois de "Diários" e "Mensagens" antes de "Conteúdos", com e sem Tarefas', () => {
    for (const tarefas of [false, true]) {
      const r = rotulos({ exames: true, mensagens: true, tarefas });
      expect(r.indexOf('Exames recebidos'), `tarefas=${tarefas}`).toBe(r.indexOf('Diários') + 1);
      expect(r.indexOf('Mensagens'), `tarefas=${tarefas}`).toBe(r.indexOf('Conteúdos') - 1);
    }
    expect(rotulos({ exames: true, mensagens: true, tarefas: true })).toEqual([
      'Início', 'Pacientes', 'Agenda', 'Tarefas', 'Diários', 'Exames recebidos', 'Mensagens', 'Conteúdos', 'Financeiro', 'Relatórios', 'Configurações',
    ]);
  });
  it('a ordem vale com outra lista fixa (sem "Financeiro")', () => {
    const semFinanceiro = ITENS_DO_MENU.filter((i) => i.href !== '/painel/financeiro');
    expect(rotulos({ exames: true, mensagens: true, tarefas: true }, semFinanceiro)).toEqual([
      'Início', 'Pacientes', 'Agenda', 'Tarefas', 'Diários', 'Exames recebidos', 'Mensagens', 'Conteúdos', 'Relatórios', 'Configurações',
    ]);
  });
  it('a recepção nunca vê "Tarefas"; a tela e as subpáginas marcam o item e o rótulo leva o número do dia', () => {
    for (const financeiro of [false, true]) expect(rotulos({ exames: true, mensagens: true, tarefas: true, papel: 'recepcao', financeiro })).not.toContain('Tarefas');
    for (const c of ['/painel/tarefas', '/painel/tarefas/nova', '/painel/tarefas/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b', '/painel/tarefas/notas', '/painel/tarefas/notas/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b'])
      expect(itemAtual(c), c).toBe('/painel/tarefas');
    expect(itemAtual('/painel/tarefasx')).toBeNull();
    expect(rotuloDoItem('Tarefas', 2)).toBe('Tarefas (2)');
    expect(rotuloDoItem('Tarefas', 0)).toBe('Tarefas');
  });
});
