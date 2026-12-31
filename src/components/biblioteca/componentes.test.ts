import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PlanoNaLista, PreviaBiblioteca } from '@/modules/biblioteca/consulta';
import { filtroDaUrl } from './filtros';
import { ListaBiblioteca } from './lista';
import { PreviaDoPlano } from './previa';

// As duas telas (modelos e, depois, o paciente) usam os mesmos componentes: base dos links, conteúdo extra e ações.
const BASE = '/painel/pacientes/p1/plano-alimentar/biblioteca';
const plano: PlanoNaLista = { codigo: 'x-1', titulo: 'Plano X', objetivo: 'emagrecimento', condicao: null, padrao: 'vegano', energiaKcal: 1800, refeicoes: 1, contem: [] };
const semKcal = {
  nome: 'Alimento sem energia', fonte: 'taco' as const, quantidadeG: 30, medidaCaseiraTxt: null,
  porCem: { kcal: null, proteinaG: 1, carboidratoG: 1, lipidioG: 1, fibraG: null },
  totais: { kcal: 0, proteinaG: 0.3, carboidratoG: 0.3, lipidioG: 0.3, fibraG: 0 },
  semValor: ['kcal' as const, 'fibraG' as const],
};
const totais = { kcal: 100, proteinaG: 1, carboidratoG: 2, lipidioG: 3, fibraG: 4 };
const previa: PreviaBiblioteca = {
  ...plano, descricao: 'Descrição.', orientacoes: '', fontes: ['Guia fictício'], versao: 1, revisadoEm: '2000-01-02',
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

describe('lista e prévia reaproveitáveis', () => {
  it('os links usam a base dada e o cartão aceita conteúdo extra; sem alergênico, não afirma nada', () => {
    const h = renderToStaticMarkup(createElement(ListaBiblioteca, { planos: [plano], base: BASE, extra: (p: PlanoNaLista) => createElement('span', null, `extra ${p.codigo}`) }));
    expect(h).toContain(`href="${BASE}/x-1"`);
    expect(h).toContain('aria-label="Ver prévia de Plano X"');
    expect(h).toContain('extra x-1');
    expect(h).toContain('Emagrecimento · Vegano · 1 refeição');
    expect(h).not.toContain('Contém');
  });

  it('a prévia recebe o voltar, o extra antes das refeições e as ações; valor ausente como no editor, não como zero', () => {
    const h = renderToStaticMarkup(createElement(PreviaDoPlano, { previa, voltarHref: BASE, extra: createElement('p', null, 'AVISO EXTRA'), acoes: createElement('button', null, 'AÇÃO') }));
    expect(h).toContain(`href="${BASE}"`);
    expect(h.indexOf('AVISO EXTRA')).toBeGreaterThan(0);
    expect(h.indexOf('AVISO EXTRA')).toBeLessThan(h.indexOf('>Almoço'));
    expect(h).toContain('<button>AÇÃO</button>');
    expect(h).toContain('Sem valor na TACO');
    expect(h).not.toContain('0 kcal</span>');
    expect(h).toContain('02/01/2000');
    expect(h).not.toContain('Orientações');
  });
});
