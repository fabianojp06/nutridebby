import { createElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PlanoNaLista, PreviaBiblioteca } from '@/modules/biblioteca/consulta';
import { FiltrosBiblioteca, filtroDaUrl, queryDoFiltro } from './filtros';
import { ListaBiblioteca } from './lista';
import { PreviaDoPlano } from './previa';

// As duas telas (modelos e, depois, o paciente) usam os mesmos componentes: base dos links, conteúdo extra e ações.
const BASE = '/painel/pacientes/p1/plano-alimentar/biblioteca';
const plano: PlanoNaLista = { id: '00000000-0000-4000-8000-000000000001', codigo: 'x-1', titulo: 'Plano X', descricao: 'Descrição.', objetivo: 'emagrecimento', condicao: null, padrao: 'vegano', energiaKcal: 1800, refeicoes: 1, contem: [] };
const semKcal = {
  nome: 'Alimento sem energia', fonte: 'taco' as const, quantidadeG: 30, medidaCaseiraTxt: null,
  porCem: { kcal: null, proteinaG: 1, carboidratoG: 1, lipidioG: 1, fibraG: null },
  totais: { kcal: 0, proteinaG: 0.3, carboidratoG: 0.3, lipidioG: 0.3, fibraG: 0 },
  semValor: ['kcal' as const, 'fibraG' as const],
};
const totais = { kcal: 100, proteinaG: 1, carboidratoG: 2, lipidioG: 3, fibraG: 4 };
const previa: PreviaBiblioteca = {
  ...plano, orientacoes: '', fontes: ['Guia fictício'], versao: 1, revisadoEm: '2000-01-02',
  refeicoes: [{ nome: 'Almoço', horario: '12:00', observacao: '', itens: [{ ...semKcal, substituicoes: [] }], totais }],
  totais,
};

describe('filtroDaUrl', () => {
  it('só valores das listas fechadas e energia que existe', () => {
    expect(filtroDaUrl({ texto: ' sal ', objetivo: 'emagrecimento', condicao: 'hipertensao', padrao: 'vegano', energia: '1800' }, [1800])).toEqual({ texto: 'sal', objetivo: 'emagrecimento', condicao: 'hipertensao', padrao: 'vegano', energiaKcal: 1800 });
    expect(filtroDaUrl({ texto: ['a'], objetivo: 'x', condicao: '', padrao: undefined, energia: '1800.0' }, [1800])).toEqual({});
    expect(filtroDaUrl({ texto: 'a'.repeat(500) }, []).texto).toHaveLength(100);
  });
});

describe('queryDoFiltro', () => {
  it('leva só o filtro já validado; sem filtro, nada', () => {
    expect(queryDoFiltro({})).toBe('');
    expect(queryDoFiltro({ texto: 'sal & pimenta', padrao: 'vegano', energiaKcal: 1800 })).toBe('?texto=sal+%26+pimenta&padrao=vegano&energia=1800');
    const h = renderToStaticMarkup(createElement(ListaBiblioteca, { planos: [plano], base: BASE, query: '?padrao=vegano' }));
    expect(h).toContain(`href="${BASE}/x-1?padrao=vegano"`);
  });
});

const render = (p: PreviaBiblioteca, extra: Partial<Parameters<typeof PreviaDoPlano>[0]> = {}) =>
  renderToStaticMarkup(createElement(PreviaDoPlano, { previa: p, voltarHref: BASE, acoes: null, ...extra }));
const texto = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const item = (semValor: (keyof typeof totais)[]) => ({ ...semKcal, semValor, substituicoes: [] });
const com = (...itens: ReturnType<typeof item>[]): PreviaBiblioteca => ({ ...previa, refeicoes: [{ nome: 'Almoço', horario: '12:00', observacao: '', itens, totais }] });

describe('o aviso de que o plano precisa ser adaptado', () => {
  it('é da interface: aparece junto das ações, antes das refeições, mesmo sem orientações', () => {
    const h = render(previa, { acoes: createElement('button', null, 'AÇÃO') });
    const aviso = h.indexOf('Este plano é um ponto de partida: adapte ao paciente antes de publicar.');
    expect(aviso).toBeGreaterThan(0);
    expect(aviso).toBeLessThan(h.indexOf('>AÇÃO<'));
    expect(h.indexOf('>AÇÃO<')).toBeLessThan(h.indexOf('>Almoço'));
  });
});

describe('FiltrosBiblioteca', () => {
  const planos: PlanoNaLista[] = [plano, { ...plano, codigo: 'x-2', objetivo: 'ganho_de_massa', condicao: 'hipertensao', padrao: 'onivoro', energiaKcal: 2400 }];
  const opcoes = (h: string, nome: string) => [...new RegExp(`<select[^>]*name="${nome}"[\\s\\S]*?</select>`).exec(h)![0].matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
  const filtros = (filtro = {}) => renderToStaticMarkup(createElement(FiltrosBiblioteca, { base: BASE, filtro, planos }));

  it('só oferece o que algum plano carregado tem, na ordem das listas fechadas', () => {
    const h = filtros();
    expect(opcoes(h, 'objetivo')).toEqual(['emagrecimento', 'ganho_de_massa']);
    expect(opcoes(h, 'condicao')).toEqual(['hipertensao']);
    expect(opcoes(h, 'padrao')).toEqual(['onivoro', 'vegano']);
    expect(opcoes(h, 'energia')).toEqual(['1800', '2400']);
  });

  it('valor válido da URL sem nenhum plano continua escolhido no campo', () => {
    const h = filtros({ objetivo: 'manutencao' });
    expect(opcoes(h, 'objetivo')).toEqual(['emagrecimento', 'ganho_de_massa', 'manutencao']);
    expect(h).toMatch(/<option value="manutencao" selected="">/);
  });

  it('"Limpar filtros" não é remontado quando a URL muda (o foco fica nele); os campos são', () => {
    type El = ReactElement<{ children?: ReactNode; href?: string }>;
    const caminho = (no: ReactNode, acima: El[] = []): El[] | null => {
      if (Array.isArray(no)) return no.reduce<El[] | null>((r, f) => r ?? caminho(f, acima), null);
      if (!no || typeof no !== 'object') return null;
      const el = no as El;
      return el.props.href === BASE ? [...acima, el] : caminho(el.props.children, [...acima, el]);
    };
    const arvore = FiltrosBiblioteca({ base: BASE, filtro: { condicao: 'hipertensao' }, planos });
    expect(caminho(arvore)!.map((e) => e.key)).toEqual(caminho(arvore)!.map(() => null));
    const chaves = (no: ReactNode): (string | null)[] =>
      Array.isArray(no) ? no.flatMap(chaves) : no && typeof no === 'object' ? [(no as El).key, ...chaves((no as El).props.children)] : [];
    expect(chaves(arvore)).toContain(JSON.stringify({ condicao: 'hipertensao' }));
  });
});

describe('totais com valor que a tabela não tem', () => {
  it('nenhum item principal com o valor: "sem valor na tabela", nunca zero; na refeição e no dia', () => {
    const t = texto(render(com(item(['fibraG']), item(['fibraG']))));
    expect(t.match(/Fibra: sem valor na tabela/g)).toHaveLength(2);
    expect(t).not.toMatch(/Fibra \d/);
    expect(t).not.toContain('fica fora da soma');
    expect(t).toContain('Proteína 1,0 g');
  });

  it('só alguns sem o valor: a soma parcial e o aviso com o nome do nutriente, na refeição e no dia', () => {
    const t = texto(render(com(item(['fibraG', 'kcal']), item([]))));
    expect(t.match(/Fibra 4,0 g/g)).toHaveLength(2);
    expect(t.match(/Alimento sem valor de fibra na tabela fica fora da soma\./g)).toHaveLength(2);
    expect(t.match(/Alimento sem valor de energia na tabela fica fora da soma\./g)).toHaveLength(2);
    expect(t).not.toContain('sem valor de proteína');
  });

  it('a substituição sem valor não conta: só os itens principais somam', () => {
    const t = texto(render(com({ ...item([]), substituicoes: [item(['fibraG'])] } as never)));
    expect(t).not.toContain('fica fora da soma');
    expect(t).not.toContain('Fibra: sem valor');
  });
});

describe('energia, alergênicos e nível dos títulos', () => {
  it('a prévia mostra a energia do plano no resumo', () => {
    expect(texto(render(previa))).toContain('Emagrecimento · Vegano · 1800 kcal · 1 refeição');
  });

  it('sem alergênico marcado: diz o que foi conferido e que o resto não é; com marcado, "Contém"', () => {
    expect(texto(render(previa))).toContain(
      'Nenhum destes foi marcado nos itens e nas substituições: leite, glúten, ovo, amendoim, castanhas, soja, peixe, crustáceos. Outros alergênicos não são conferidos.',
    );
    const t = texto(render({ ...previa, contem: ['leite', 'ovo'] }));
    expect(t).toContain('Contém: Leite, Ovo');
    expect(t).not.toContain('Nenhum destes');
  });

  it('título h1 e refeições h2 por padrão; com nivelDoTitulo 2, um nível abaixo', () => {
    expect(render(previa)).toMatch(/<h1 [^>]*>Plano X<\/h1>[\s\S]*<h2 [^>]*>Almoço/);
    const h = render(previa, { nivelDoTitulo: 2 });
    expect(h).not.toContain('<h1');
    expect(h).toMatch(/<h2 [^>]*>Plano X<\/h2>[\s\S]*<h3 [^>]*>Almoço[\s\S]*<h3 [^>]*>Fontes<\/h3>/);
  });
});

describe('lista e prévia reaproveitáveis', () => {
  it('os links usam a base dada e o cartão aceita conteúdo extra; sem alergênico, não afirma nada', () => {
    const h = renderToStaticMarkup(createElement(ListaBiblioteca, { planos: [plano], base: BASE, extra: (p: PlanoNaLista) => createElement('span', null, `extra ${p.codigo}`) }));
    expect(h).toContain(`href="${BASE}/x-1"`);
    // o título dos planos reais já traz a energia: o nome do link não a repete
    expect(h).toContain('aria-label="Ver prévia de Plano X"');
    expect(h).toContain('extra x-1');
    expect(h).toContain('Emagrecimento · Vegano · 1800 kcal · 1 refeição');
    expect(h).toContain('Nenhum dos 8 alergênicos conferidos foi marcado');
    expect(h).not.toContain('Contém');
  });

  it('a prévia recebe o voltar, o extra antes das refeições e as ações; valor ausente como no editor, não como zero', () => {
    const h = renderToStaticMarkup(createElement(PreviaDoPlano, { previa, voltarHref: BASE, extra: createElement('p', null, 'AVISO EXTRA'), acoes: createElement('button', null, 'AÇÃO') }));
    expect(h).toContain(`href="${BASE}"`);
    expect(h.indexOf('AVISO EXTRA')).toBeGreaterThan(0);
    expect(h.indexOf('AVISO EXTRA')).toBeLessThan(h.indexOf('>Almoço'));
    expect(h).toContain('<button>AÇÃO</button>');
    expect(h).toContain('Sem valor na TACO');
    expect(h).not.toMatch(/>0 kcal</);
    expect(h).toContain('02/01/2000');
    expect(h).not.toContain('Orientações');
  });
});
