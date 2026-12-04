import { describe, expect, it } from 'vitest';
import { MSG_BUSCA } from '@/modules/busca/textos';
import { ehAtalhoDaBusca, organizar, proximoAtivo, termoDigitado, textoDoStatus } from './busca-logica';

const item = (rotulo: string, href: string) => ({ rotulo, detalhe: 'd', href });
const resultado = {
  pacientes: [item('Ana Souza', '/painel/pacientes/1'), item('Bia Lima', '/painel/pacientes/2')],
  telas: [item('Agenda', '/painel/agenda')],
  conteudos: [],
  modelos: [item('Modelo de ana', '/painel/planos/modelos/9')],
};

describe('organizar (Plano 28, T3, RN-594)', () => {
  it('grupos na ordem Pacientes, Telas, Conteúdos, Modelos, só os com resultado; ids de opção seguidos e "Ver todos" no fim', () => {
    const { grupos, opcoes } = organizar(resultado, 'ana');
    expect(grupos.map((g) => g.titulo)).toEqual(['Pacientes', 'Telas', 'Modelos']);
    expect(grupos.map((g) => g.tituloId)).toEqual(['busca-grupo-pacientes', 'busca-grupo-telas', 'busca-grupo-modelos']);
    expect(opcoes.map((o) => o.opcaoId)).toEqual(['busca-opcao-0', 'busca-opcao-1', 'busca-opcao-2', 'busca-opcao-3', 'busca-opcao-4']);
    expect(opcoes.at(-1)).toMatchObject({ rotulo: MSG_BUSCA.verTodos, href: '/painel/busca?q=ana', grupo: 'todos' });
  });
  it('o termo no "Ver todos" vai codificado; sem resultado, nenhuma opção (nem o "Ver todos")', () => {
    expect(organizar(resultado, 'ana & cia').opcoes.at(-1)?.href).toBe('/painel/busca?q=ana%20%26%20cia');
    expect(organizar({ pacientes: [], telas: [], conteudos: [], modelos: [] }, 'zz').opcoes).toEqual([]);
  });
});

describe('textoDoStatus (a região viva, RN-594)', () => {
  it('os cinco textos da spec §6.2', () => {
    expect(textoDoStatus('buscando', 'ana', 0)).toBe('Buscando…');
    expect(textoDoStatus('ok', 'ana', 3)).toBe('3 resultados');
    expect(textoDoStatus('ok', 'ana', 1)).toBe('1 resultado');
    expect(textoDoStatus('ok', 'ana', 0)).toBe('Nada encontrado para “ana”.');
    expect(textoDoStatus('erro', 'ana', 0)).toBe('Não foi possível buscar. Tente de novo.');
    expect(textoDoStatus('ocioso', '', 0)).toBe('');
  });
});

describe('proximoAtivo (setas, em volta)', () => {
  it('baixo e cima percorrem e voltam ao começo e ao fim; sem opção, -1', () => {
    expect(proximoAtivo(-1, 3, 'ArrowDown')).toBe(0);
    expect(proximoAtivo(-1, 3, 'ArrowUp')).toBe(2);
    expect(proximoAtivo(2, 3, 'ArrowDown')).toBe(0);
    expect(proximoAtivo(0, 3, 'ArrowUp')).toBe(2);
    expect(proximoAtivo(1, 3, 'ArrowDown')).toBe(2);
    expect(proximoAtivo(0, 0, 'ArrowDown')).toBe(-1);
  });
});

describe('ehAtalhoDaBusca (SP-D52: só Ctrl+K / Cmd+K, nenhuma tecla sozinha)', () => {
  const e = (key: string, o: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
  it('Ctrl+K e Cmd+K sim; "/" e "k" sozinhas não; com Alt ou Shift não', () => {
    expect(ehAtalhoDaBusca(e('k', { ctrlKey: true }))).toBe(true);
    expect(ehAtalhoDaBusca(e('K', { metaKey: true }))).toBe(true);
    expect(ehAtalhoDaBusca(e('/'))).toBe(false);
    expect(ehAtalhoDaBusca(e('k'))).toBe(false);
    expect(ehAtalhoDaBusca(e('k', { ctrlKey: true, altKey: true }))).toBe(false);
    expect(ehAtalhoDaBusca(e('k', { ctrlKey: true, shiftKey: true }))).toBe(false);
  });
});

describe('termoDigitado (RN-588 no cliente)', () => {
  it('2 ou mais caracteres depois do trim; espaços repetidos viram um', () => {
    expect(termoDigitado(' a ')).toBeNull();
    expect(termoDigitado('')).toBeNull();
    expect(termoDigitado('  ana   souza ')).toBe('ana souza');
    expect(termoDigitado('🙂🙂')).toBe('🙂🙂');
  });
});
