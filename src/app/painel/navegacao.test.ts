import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { classeDoItem, iniciais, ITEM_DUVIDAS, ITEM_EXAMES, ITEM_TAREFAS, ITENS_DO_MENU, itemAtual, itensDoMenu, rotuloDoItem } from './navegacao';

describe('menu do painel (D20)', () => {
  it('iniciais: duas primeiras palavras, maiúsculas', () => {
    expect(iniciais('débora  lima souza')).toBe('DL');
    expect(iniciais('Consultório')).toBe('C');
  });
  it('os itens fixos, nesta ordem (Plano 20: "Financeiro" entre "Conteúdos" e "Configurações")', () => {
    expect(ITENS_DO_MENU.map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Conteúdos', 'Financeiro', 'Configurações']);
  });
  it.each([
    ['/painel', '/painel'],
    ['/painel/pacientes/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b/exames', '/painel/pacientes'],
    ['/painel/agenda/horarios', '/painel/agenda'],
    ['/painel/whatsapp', '/painel/configuracoes'],
    ['/painel/alimentos/novo', '/painel/configuracoes'],
    ['/painel/planos/modelos', '/painel/configuracoes'],
    ['/painel/anamnese/modelos/novo', '/painel/configuracoes'],
    ['/painel/configuracoes/perfil', '/painel/configuracoes'],
    ['/painel/ajuda', null],
    ['/painel/pacientesx', null],
    ['/painel/financeiro', '/painel/financeiro'],
    ['/painel/financeiro/configuracoes', '/painel/financeiro'],
    ['/painel/financeiro/lancamentos/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b', '/painel/financeiro'],
    ['/painel/financeirox', null],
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
    expect(itensDoMenu({ exames: false }).map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Conteúdos', 'Financeiro', 'Configurações']);
    expect(itensDoMenu({ exames: true }).map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Exames recebidos', 'Conteúdos', 'Financeiro', 'Configurações']);
    expect(rotuloDoItem(ITEM_EXAMES.rotulo, 3)).toBe('Exames recebidos (3)');
    expect(rotuloDoItem(ITEM_EXAMES.rotulo, 0)).toBe('Exames recebidos');
    expect(itemAtual('/painel/exames-recebidos')).toBe('/painel/exames-recebidos');
    expect(itemAtual('/painel/exames-recebidos/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b')).toBe('/painel/exames-recebidos');
  });
  it('Plano 15 (US-175): "Dúvidas dos pacientes" entra antes de "Conteúdos" só quando pedido, com ou sem "Exames recebidos"; marca as subpáginas', () => {
    expect(itensDoMenu({ exames: false, duvidas: false }).map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Conteúdos', 'Financeiro', 'Configurações']);
    expect(itensDoMenu({ exames: false, duvidas: true }).map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Dúvidas dos pacientes', 'Conteúdos', 'Financeiro', 'Configurações']);
    expect(itensDoMenu({ exames: true, duvidas: true }).map((i) => i.rotulo)).toEqual(['Início', 'Pacientes', 'Agenda', 'Diários', 'Exames recebidos', 'Dúvidas dos pacientes', 'Conteúdos', 'Financeiro', 'Configurações']);
    expect(rotuloDoItem(ITEM_DUVIDAS.rotulo, 2)).toBe('Dúvidas dos pacientes (2)');
    expect(itemAtual('/painel/duvidas')).toBe('/painel/duvidas');
    expect(itemAtual('/painel/duvidas/123')).toBe('/painel/duvidas');
    expect(itemAtual('/painel/duvidasx')).toBeNull();
  });
  it('Plano 20 (RN-327): "Financeiro" para toda nutricionista, entre "Conteúdos" e "Configurações", em todas as combinações do menu', () => {
    for (const exames of [false, true])
      for (const duvidas of [false, true])
        for (const tarefas of [false, true]) {
          const rotulos = itensDoMenu({ exames, duvidas, tarefas }).map((i) => i.rotulo);
          expect(rotulos.indexOf('Financeiro'), `${exames}/${duvidas}/${tarefas}`).toBe(rotulos.indexOf('Conteúdos') + 1);
          expect(rotulos.at(-1)).toBe('Configurações');
          expect(rotulos.at(-2)).toBe('Financeiro');
        }
    expect(itensDoMenu({ exames: true, duvidas: true })).toHaveLength(9);
    // Plano 29 (RN-606): com "Tarefas", o máximo do menu passa de 9 (R-310 do Plano 20) a 10 — o cabeçalho quebra linha
    expect(itensDoMenu({ exames: true, duvidas: true, tarefas: true })).toHaveLength(10);
  });

  it('Plano 22 (EP-D51): as telas de /painel/exames moram no hub e marcam "Configurações"; "Exames recebidos" continua com o próprio item', () => {
    expect(itemAtual('/painel/exames/catalogo')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/exames/catalogo/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/exames/modelos/novo')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/exames-recebidos')).toBe('/painel/exames-recebidos');
    expect(itemAtual('/painel/exames-recebidos/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b')).toBe('/painel/exames-recebidos');
  });

  // Plano 29 (TN-D55, RN-606): "Tarefas" logo depois de "Agenda". As âncoras são por href, nunca por índice: com "Tarefas"
  // no índice 3, o antigo `slice(0, 4)` poria "Exames recebidos" antes de "Diários". Os testes de ordem acima continuam sem
  // Tarefas (o menu com o item desligado é o mesmo de antes); estes cobrem as combinações com ele — oito itens no menu
  // básico (os sete fixos, com "Financeiro" do Plano 20, mais "Tarefas").
  it('Plano 29: "Tarefas" logo depois de "Agenda"; oito itens no menu básico', () => {
    expect(ITEM_TAREFAS).toEqual({ href: '/painel/tarefas', rotulo: 'Tarefas' });
    expect(itensDoMenu({ exames: false, tarefas: true }).map((i) => i.rotulo)).toEqual([
      'Início', 'Pacientes', 'Agenda', 'Tarefas', 'Diários', 'Conteúdos', 'Financeiro', 'Configurações',
    ]);
    expect(itensDoMenu({ exames: false, tarefas: false }).map((i) => i.rotulo)).not.toContain('Tarefas');
  });
  it('Plano 29 (TN-D55): "Exames recebidos" logo depois de "Diários" com e sem Tarefas; "Dúvidas" antes de "Conteúdos"', () => {
    for (const tarefas of [false, true]) {
      const r = itensDoMenu({ exames: true, duvidas: true, tarefas }).map((i) => i.rotulo);
      expect(r.indexOf('Exames recebidos'), `tarefas=${tarefas}`).toBe(r.indexOf('Diários') + 1);
      expect(r.indexOf('Dúvidas dos pacientes'), `tarefas=${tarefas}`).toBe(r.indexOf('Conteúdos') - 1);
    }
    expect(itensDoMenu({ exames: true, duvidas: true, tarefas: true }).map((i) => i.rotulo)).toEqual([
      'Início', 'Pacientes', 'Agenda', 'Tarefas', 'Diários', 'Exames recebidos', 'Dúvidas dos pacientes', 'Conteúdos', 'Financeiro', 'Configurações',
    ]);
  });
  it('Plano 29 (TN-D55): a ordem vale com outra lista fixa (sem "Financeiro", ou com "Relatórios" do Plano 26 no meio)', () => {
    const semFinanceiro = ITENS_DO_MENU.filter((i) => i.href !== '/painel/financeiro');
    expect(itensDoMenu({ exames: true, duvidas: true, tarefas: true }, semFinanceiro).map((i) => i.rotulo)).toEqual([
      'Início', 'Pacientes', 'Agenda', 'Tarefas', 'Diários', 'Exames recebidos', 'Dúvidas dos pacientes', 'Conteúdos', 'Configurações',
    ]);
    const comRelatorios = [
      ...ITENS_DO_MENU.slice(0, 2),
      { href: '/painel/relatorios', rotulo: 'Relatórios' },
      ...ITENS_DO_MENU.slice(2),
    ];
    expect(itensDoMenu({ exames: true, duvidas: true, tarefas: true }, comRelatorios).map((i) => i.rotulo)).toEqual([
      'Início', 'Pacientes', 'Relatórios', 'Agenda', 'Tarefas', 'Diários', 'Exames recebidos', 'Dúvidas dos pacientes', 'Conteúdos', 'Financeiro', 'Configurações',
    ]);
  });
  it('Plano 29: "Tarefas" marca as subpáginas (Notas, nova, a tarefa) e leva o número do dia no rótulo', () => {
    for (const c of ['/painel/tarefas', '/painel/tarefas/nova', '/painel/tarefas/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b', '/painel/tarefas/notas', '/painel/tarefas/notas/0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b'])
      expect(itemAtual(c), c).toBe('/painel/tarefas');
    expect(itemAtual('/painel/tarefasx')).toBeNull();
    expect(rotuloDoItem('Tarefas', 2)).toBe('Tarefas (2)');
    expect(rotuloDoItem('Tarefas', 0)).toBe('Tarefas');
  });
});
