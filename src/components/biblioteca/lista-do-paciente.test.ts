import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PlanoNaLista } from '@/modules/biblioteca/consulta';
import { filtrarPlanos, ListaDoPaciente } from './lista-do-paciente';

// Dentro do paciente o filtro não vai à URL (condição é dado de saúde ao lado do id): é feito sobre a lista já carregada.
const base = { objetivo: 'emagrecimento', condicao: null, padrao: 'onivoro', energiaKcal: 1800, refeicoes: 5, contem: [] } as const;
const planos: PlanoNaLista[] = [
  { ...base, contem: [], id: 'id-has', codigo: 'has', titulo: 'Hipertensão 1800', descricao: 'Com menos sal.', condicao: 'hipertensao' },
  { ...base, contem: [], id: 'id-veg', codigo: 'veg', titulo: 'Vegano 1400', descricao: 'Sem produtos animais.', padrao: 'vegano', energiaKcal: 1400 },
  { ...base, contem: [], id: 'id-gan', codigo: 'gan', titulo: 'Ganho de massa', descricao: 'Mais proteína.', objetivo: 'ganho_de_massa', energiaKcal: 2400 },
];
const codigos = (f: Parameters<typeof filtrarPlanos>[1]) => filtrarPlanos(planos, f).map((p) => p.codigo);

describe('filtrarPlanos', () => {
  it('sem filtro, todos na ordem recebida', () => {
    expect(codigos({})).toEqual(['has', 'veg', 'gan']);
  });

  it('texto no título e na descrição, sem acento nem maiúscula; toda palavra tem que aparecer', () => {
    expect(codigos({ texto: 'HIPERTENSAO' })).toEqual(['has']);
    expect(codigos({ texto: 'proteína' })).toEqual(['gan']);
    expect(codigos({ texto: 'menos  sál, 1800' })).toEqual(['has']);
    expect(codigos({ texto: 'menos vegano' })).toEqual([]);
    expect(codigos({ texto: '%' })).toEqual([]);
  });

  it('objetivo, condição, padrão e energia se combinam', () => {
    expect(codigos({ objetivo: 'emagrecimento' })).toEqual(['has', 'veg']);
    expect(codigos({ objetivo: 'emagrecimento', padrao: 'vegano' })).toEqual(['veg']);
    expect(codigos({ condicao: 'hipertensao', energiaKcal: 1800, texto: 'sal' })).toEqual(['has']);
    expect(codigos({ condicao: 'hipertensao', energiaKcal: 1400 })).toEqual([]);
  });
});

describe('pacote do navegador e anúncio', () => {
  it('não importa o catálogo de telas do painel', () => {
    expect(readFileSync('src/components/biblioteca/lista-do-paciente.tsx', 'utf8')).not.toContain('@/modules/busca');
  });

  it('lista vazia: um anúncio só', () => {
    const h = renderToStaticMarkup(createElement(ListaDoPaciente, { planos: [], base: '/b' }));
    expect(h.match(/role="status"|aria-live/g)).toHaveLength(1);
    expect(h).toMatch(/<p aria-live="polite" class="sr-only">Nenhum plano encontrado com esses filtros\.<\/p>/);
  });
});

describe('ListaDoPaciente', () => {
  const h = renderToStaticMarkup(createElement(ListaDoPaciente, { planos, base: '/painel/pacientes/p1/plano-alimentar/biblioteca' }));

  it('o servidor já entrega a lista inteira; o link leva o id opaco, nunca o código (que diz a condição)', () => {
    for (const c of ['has', 'veg', 'gan']) {
      expect(h).toContain(`href="/painel/pacientes/p1/plano-alimentar/biblioteca/id-${c}"`);
      expect(h).not.toContain(`href="/painel/pacientes/p1/plano-alimentar/biblioteca/${c}"`);
    }
  });

  it('só oferece o que algum plano tem', () => {
    const opcoes = (nome: string) => [...new RegExp(`<select id="biblioteca-${nome}"[\\s\\S]*?</select>`).exec(h)![0].matchAll(/value="([^"]+)"/g)].map((m) => m[1]);
    expect(opcoes('objetivo')).toEqual(['emagrecimento', 'ganho_de_massa']);
    expect(opcoes('condicao')).toEqual(['hipertensao']);
    expect(opcoes('padrao')).toEqual(['onivoro', 'vegano']);
  });

  it('nenhum formulário nem campo com nome: nada pode ir à URL', () => {
    expect(h).not.toContain('<form');
    expect(h).not.toMatch(/ name="/);
    for (const rotulo of ['Buscar', 'Objetivo', 'Condição', 'Padrão', 'Energia']) expect(h).toContain(`>${rotulo}</label>`);
    expect(h).toContain('min-h-11');
  });

  it('títulos dos planos abaixo do h2 da tela', () => {
    expect(h).toContain('>Hipertensão 1800</h3>');
    expect(h).not.toContain('<h2');
  });
});
