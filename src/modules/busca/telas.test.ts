import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { itensDoMenu } from '@/app/painel/navegacao';
import { secoesPermitidas } from '@/modules/relatorios/acesso';
import { ROTAS_DA_RECEPCAO } from '@/app/painel/rotas-da-recepcao';
import { FORA_DA_BUSCA, hrefsSemDecisao, semAcento, TELAS_DA_RECEPCAO, TELAS_DO_PAINEL, telasDaBusca } from './telas';

const TODAS = { exames: true, duvidas: true, biblioteca: true };
const NENHUMA = { exames: false, duvidas: false, biblioteca: false };
const achar = (termo: string, ligadas = TODAS, limite = 20) => telasDaBusca(termo, { papel: 'nutri', ligadas, limite });

/** `/painel/x` → `src/app/painel/x/page.tsx` (o painel não tem grupos de rota; `/conta/seguranca` mora fora dele). */
const pagina = (href: string) => `src/app${href}/page.tsx`;

/**
 * SP-D71: os destinos do menu, do hub (`DO_HUB`) e dos cartões de Configurações (`CARTOES`). `DO_HUB` não é exportado e
 * `CARTOES` mora num arquivo de página (que não pode exportar constante): os dois são lidos do fonte, sem mexer nos
 * arquivos disputados.
 */
function hrefsDoFonte(arquivo: string, constante: string, padrao: RegExp): string[] {
  const fonte = readFileSync(arquivo, 'utf8');
  const inicio = fonte.indexOf(`const ${constante} = [`);
  expect(inicio, `${constante} em ${arquivo}`).toBeGreaterThanOrEqual(0);
  const bloco = fonte.slice(inicio, fonte.indexOf('];', inicio));
  return [...bloco.matchAll(padrao)].map((m) => m[1]);
}
const DO_HUB = () => hrefsDoFonte('src/app/painel/navegacao.ts', 'DO_HUB', /'(\/[^']*)'/g);
const CARTOES = () => hrefsDoFonte('src/app/painel/configuracoes/page.tsx', 'CARTOES', /href:\s*'(\/[^']*)'/g);

describe('TELAS_DO_PAINEL (RN-590, SP-D35)', () => {
  it('todo href existe como page.tsx (sem link morto) e não leva query nem âncora', () => {
    expect(TELAS_DO_PAINEL.length).toBeGreaterThan(15);
    for (const t of TELAS_DO_PAINEL) {
      expect(t.href, t.rotulo).toMatch(/^\/(painel|conta)(\/[a-z0-9-]+)*$/);
      expect(existsSync(pagina(t.href)), `${t.href} (${t.rotulo})`).toBe(true);
    }
  });

  it('rótulos e hrefs únicos; caminho e sinônimos preenchidos; papéis: a nutricionista em todas, a recepção só nas de TELAS_DA_RECEPCAO', () => {
    const rotulos = TELAS_DO_PAINEL.map((t) => semAcento(t.rotulo));
    expect(new Set(rotulos).size).toBe(rotulos.length);
    const hrefs = TELAS_DO_PAINEL.map((t) => t.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const t of TELAS_DO_PAINEL) {
      expect(t.caminho.trim().length, t.rotulo).toBeGreaterThan(0);
      expect(t.sinonimos.length, t.rotulo).toBeGreaterThan(0);
      expect(t.papeis, t.rotulo).toEqual(TELAS_DA_RECEPCAO.includes(t.href) ? ['nutri', 'recepcao'] : ['nutri']);
    }
  });

  it('"horário" acha "Horários de atendimento" com "Configurações › Horários de atendimento"', () => {
    expect(achar('horário')).toContainEqual({ rotulo: 'Horários de atendimento', detalhe: 'Configurações › Horários de atendimento', href: '/painel/agenda/horarios' });
    expect(achar('HORARIO').map((i) => i.rotulo)).toContain('Horários de atendimento');
  });

  it('"logo" acha "Perfil e marca" pelo sinônimo; "crn" e "fuso" também', () => {
    for (const termo of ['logo', 'crn', 'fuso', 'cor']) {
      expect(achar(termo).map((i) => i.rotulo), termo).toContain('Perfil e marca');
    }
    expect(achar('logo')[0]).toEqual({ rotulo: 'Perfil e marca', detalhe: 'Configurações › Perfil e marca', href: '/painel/configuracoes/perfil' });
  });

  it('o Financeiro e as telas de exames do Plano 22 (já na main) estão no catálogo, com sinônimos', () => {
    expect(achar('caixa').map((i) => i.href)).toContain('/painel/financeiro');
    expect(achar('lançamentos').map((i) => i.href)).toContain('/painel/financeiro/lancamentos');
    expect(achar('a receber').map((i) => i.href)).toContain('/painel/financeiro/pendencias');
    expect(achar('valor da consulta').map((i) => i.href)).toContain('/painel/financeiro/configuracoes');
    expect(achar('hemograma').map((i) => i.href)).toContain('/painel/exames/catalogo');
    expect(achar('pedido de exames').map((i) => i.href)).toContain('/painel/exames/modelos');
  });

  it('o rótulo que começa com o termo vem antes do que contém, e este antes do sinônimo', () => {
    const r = achar('modelos').map((i) => i.rotulo);
    expect(r.slice(0, 3)).toEqual(['Modelos de plano', 'Modelos de anamnese', 'Modelos de solicitação']);
    // "configurações": o rótulo exato primeiro; o hub inteiro não aparece só por estar no caminho
    expect(achar('configurações')[0].rotulo).toBe('Configurações');
  });

  it('a Biblioteca NutriDeby só com plano no ar', () => {
    expect(achar('biblioteca', NENHUMA).map((i) => i.href)).not.toContain('/painel/planos/biblioteca');
    expect(achar('planos prontos').map((i) => i.href)).toContain('/painel/planos/biblioteca');
  });

  it('condições como itensDoMenu: "Exames recebidos" e "Dúvidas dos pacientes" só ligadas', () => {
    expect(achar('exames recebidos', NENHUMA).map((i) => i.href)).not.toContain('/painel/exames-recebidos');
    expect(achar('exames recebidos', { exames: true, duvidas: false, biblioteca: false }).map((i) => i.href)).toContain('/painel/exames-recebidos');
    expect(achar('dúvidas', NENHUMA).map((i) => i.href)).not.toContain('/painel/duvidas');
    expect(achar('dúvidas', { exames: false, duvidas: true, biblioteca: false }).map((i) => i.href)).toContain('/painel/duvidas');
    const comCondicao = TELAS_DO_PAINEL.filter((t) => t.condicao).map((t) => [t.href, t.condicao]);
    expect(comCondicao).toEqual([['/painel/exames-recebidos', 'exames'], ['/painel/duvidas', 'duvidas'], ['/painel/planos/biblioteca', 'biblioteca']]);
  });

  it('limite e termo sem nada', () => {
    expect(achar('a', TODAS, 5)).toHaveLength(5);
    expect(achar('xyz')).toEqual([]);
    // cada item só com rótulo, detalhe e href (sem id: a tela não é linha do banco)
    for (const i of achar('agenda')) expect(Object.keys(i).sort()).toEqual(['detalhe', 'href', 'rotulo']);
  });
});

describe('guarda inversa do catálogo (SP-D71)', () => {
  it('lê os destinos do menu, do DO_HUB e dos CARTOES', () => {
    expect(itensDoMenu({ exames: true, mensagens: true, tarefas: true }).map((i) => i.href)).toEqual(expect.arrayContaining(['/painel/exames-recebidos', '/painel/mensagens', '/painel/tarefas', '/painel/financeiro']));
    expect(DO_HUB()).toEqual(expect.arrayContaining(['/painel/configuracoes', '/painel/whatsapp', '/painel/exames']));
    expect(CARTOES()).toEqual(expect.arrayContaining(['/painel/configuracoes/perfil', '/conta/seguranca', '/painel/exames/catalogo']));
  });

  it('todo href do menu (todas as condições ligadas), do DO_HUB e dos CARTOES está no catálogo ou em FORA_DA_BUSCA', () => {
    const destinos = [...itensDoMenu({ exames: true, mensagens: true, tarefas: true }).map((i) => i.href), ...DO_HUB(), ...CARTOES()];
    expect(hrefsSemDecisao(destinos)).toEqual([]);
  });

  it('FORA_DA_BUSCA: motivo não vazio e nada que também esteja no catálogo', () => {
    const noCatalogo = new Set(TELAS_DO_PAINEL.map((t) => t.href));
    for (const [href, motivo] of Object.entries(FORA_DA_BUSCA)) {
      expect(motivo.trim().length, href).toBeGreaterThan(10);
      expect(noCatalogo.has(href), href).toBe(false);
    }
  });

  it('controle positivo: um destino novo, fora dos dois, quebra a guarda', () => {
    expect(hrefsSemDecisao(['/painel/pacientes', '/painel/rascunho-de-tela-nova'])).toEqual(['/painel/rascunho-de-tela-nova']);
  });
});

describe('telas da recepção (T10b, RN-596, RE-D15)', () => {
  const daRecepcao = (termo: string, financeiro?: boolean) => telasDaBusca(termo, { papel: 'recepcao', ligadas: NENHUMA, limite: 20, financeiro }).map((i) => i.href);

  it('toda tela com `recepcao` em papeis tem o href em ROTAS_DA_RECEPCAO (e a lista de telas está toda no catálogo)', () => {
    const comRecepcao = TELAS_DO_PAINEL.filter((t) => t.papeis.includes('recepcao')).map((t) => t.href);
    expect(comRecepcao.sort()).toEqual([...TELAS_DA_RECEPCAO].sort());
    for (const href of comRecepcao) expect(ROTAS_DA_RECEPCAO, href).toContain(href);
  });

  it('guarda inversa: toda página estática de ROTAS_DA_RECEPCAO que está no catálogo é achada pela recepção (a tela nova não fica de fora por esquecimento)', () => {
    const noCatalogo = new Map(TELAS_DO_PAINEL.map((t) => [t.href, t]));
    // as abas dos Relatórios compartilham a rota, mas a seção decide (RN-480): a recepção só tem as de `secoesPermitidas`
    const secoes = secoesPermitidas({ papel: 'recepcao', financeiro: true });
    for (const rota of ROTAS_DA_RECEPCAO) {
      const t = noCatalogo.get(rota);
      const secao = /^\/painel\/relatorios\/([a-z]+)$/.exec(rota)?.[1];
      const deveTer = secao === undefined || secoes.includes(secao as never);
      if (t) expect(t.papeis.includes('recepcao'), rota).toBe(deveTer);
    }
  });

  it('o catálogo da recepção é só do menu dela, do cadastro e da agenda (nada de Configurações, Site, Conteúdos, Mensagens, Tarefas)', () => {
    for (const q of ['configurações', 'site', 'conteúdos', 'mensagens', 'tarefas', 'alimentos', 'whatsapp', 'segurança', 'exames', 'diários', 'prescrição', 'metas', 'questionários', 'locais', 'aniversariantes']) {
      expect(daRecepcao(q, true), q).toEqual([]);
    }
    expect(daRecepcao('pacientes')).toContain('/painel/pacientes');
    expect(daRecepcao('relatórios')).toContain('/painel/relatorios');
  });

  it('o Financeiro só com a permissão (ausente = sem); a nutricionista acha sempre', () => {
    expect(daRecepcao('financeiro').filter((h) => h.startsWith('/painel/financeiro'))).toEqual([]);
    expect(daRecepcao('financeiro', false)).not.toContain('/painel/financeiro');
    expect(daRecepcao('financeiro', true)).toContain('/painel/financeiro');
    expect(telasDaBusca('financeiro', { papel: 'nutri', ligadas: TODAS, limite: 20 }).map((i) => i.href)).toContain('/painel/financeiro');
    expect(TELAS_DO_PAINEL.filter((t) => t.exigeFinanceiro).map((t) => t.href).sort()).toEqual(['/painel/financeiro', '/painel/financeiro/lancamentos', '/painel/financeiro/pendencias', '/painel/financeiro/relatorios', '/painel/relatorios/financeiro']);
  });

  it('o menu da recepção (com a permissão) está todo no catálogo dela', () => {
    for (const i of itensDoMenu({ exames: false, papel: 'recepcao', financeiro: true })) expect(daRecepcao(i.rotulo, true), i.rotulo).toContain(i.href);
  });
});

/** Toda `page.tsx` estática de `src/app/painel` (sem segmento dinâmico), como rota. */
function paginasDoPainel(dir = 'src/app/painel'): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return nome.startsWith('[') ? [] : paginasDoPainel(caminho);
    return nome === 'page.tsx' ? [`/${dir.replace(/^src\/app\//, '')}`] : [];
  });
}

describe('guarda de página do catálogo (T10d)', () => {
  it('toda página estática do painel está no catálogo ou em FORA_DA_BUSCA, salvo as de criação (`/novo`, `/nova`), que se alcançam pela lista (telas e abas novas não ficam de fora por esquecimento)', () => {
    const paginas = paginasDoPainel();
    expect(paginas.length).toBeGreaterThan(40);
    const decididas = new Set([...TELAS_DO_PAINEL.map((t) => t.href), ...Object.keys(FORA_DA_BUSCA)]);
    const semDecisao = paginas.filter((p) => !/\/(novo|nova)$/.test(p) && !decididas.has(p));
    expect(semDecisao).toEqual([]);
  });

  it('controle positivo: a guarda enxerga as páginas que entraram depois do PR 1 (aba de relatórios, impressão da agenda, nova conversa)', () => {
    const paginas = paginasDoPainel();
    expect(paginas).toEqual(expect.arrayContaining(['/painel/relatorios/agenda', '/painel/agenda/imprimir', '/painel/mensagens/nova']));
    for (const href of ['/painel/relatorios/agenda', '/painel/agenda/imprimir', '/painel/mensagens/nova', '/painel/site/previa']) {
      expect(TELAS_DO_PAINEL.map((t) => t.href), href).toContain(href);
    }
  });

  it('as abas dos Relatórios: a recepção acha a da Agenda (e a de receitas só com o Financeiro); Atendimentos, Planos e Ranking são só da nutricionista', () => {
    const rec = (q: string, financeiro?: boolean) => telasDaBusca(q, { papel: 'recepcao', ligadas: NENHUMA, limite: 20, financeiro }).map((i) => i.href);
    expect(rec('faltas')).toContain('/painel/relatorios/agenda');
    expect(rec('receita por período')).toEqual([]);
    expect(rec('receita por período', true)).toContain('/painel/relatorios/financeiro');
    for (const q of ['atendimentos', 'planos alimentares', 'ranking', 'nps', 'pesquisa de satisfação']) expect(rec(q, true), q).not.toEqual(expect.arrayContaining(['/painel/relatorios/atendimentos', '/painel/relatorios/planos', '/painel/relatorios/ranking', '/painel/relatorios/nps']));
    for (const href of ['/painel/relatorios/atendimentos', '/painel/relatorios/planos', '/painel/relatorios/ranking', '/painel/relatorios/nps']) expect(TELAS_DO_PAINEL.find((t) => t.href === href)?.papeis, href).toEqual(['nutri']);
    expect(achar('ranking').map((i) => i.href)).toContain('/painel/relatorios/ranking');
    // PD-135: a nutricionista acha a Satisfação (NPS); a recepção, nunca (nem com o Financeiro)
    expect(achar('pesquisa de satisfação').map((i) => i.href)).toContain('/painel/relatorios/nps');
    expect(rec('nps', true)).not.toContain('/painel/relatorios/nps');
    expect(rec('imprimir')).toContain('/painel/agenda/imprimir');
  });
  it('revisão da Fase B: os sinônimos de prontuário, ficha, convite do app, cobrança e ranking não levam a recepção a tela nenhuma; a nutricionista os acha', () => {
    const rec = (q: string) => telasDaBusca(q, { papel: 'recepcao', ligadas: NENHUMA, limite: 20, financeiro: true }).map((i) => i.href);
    expect(rec('prontuário')).not.toContain('/painel/pacientes');
    expect(rec('ficha')).not.toContain('/painel/pacientes');
    expect(rec('convidar paciente')).not.toContain('/painel/pacientes/novo');
    expect(rec('cobrança')).not.toContain('/painel/financeiro/pendencias');
    expect(rec('ranking')).not.toContain('/painel/relatorios');
    const nutri = (q: string) => telasDaBusca(q, { papel: 'nutri', ligadas: NENHUMA, limite: 20 }).map((i) => i.href);
    expect(nutri('prontuário')).toContain('/painel/pacientes');
    expect(nutri('convidar paciente')).toContain('/painel/pacientes/novo');
    expect(nutri('cobrança')).toContain('/painel/financeiro/pendencias');
    expect(nutri('ranking')).toContain('/painel/relatorios');
    // o que a recepção faz continua achando as mesmas telas
    expect(rec('lista de pacientes')).toContain('/painel/pacientes');
    expect(rec('cadastrar paciente')).toContain('/painel/pacientes/novo');
    expect(rec('a receber')).toContain('/painel/financeiro/pendencias');
  });
});
