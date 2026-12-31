import { describe, expect, it } from 'vitest';
import { aprovar, baseDeTeste, fichaFicticia, planoFicticioB } from '../../../test/biblioteca';
import { CABECALHO_DA_CARGA, sqlSeedBiblioteca } from './conferencia';
import type { FichaDeCriterios, PlanoConteudo } from './ficha';
import { selecionarParaCarga, temCargaAnterior } from './selecao';

const base = baseDeTeste();
const arquivo = <T>(conteudo: T | null, erros: string[] = []) => ({ arquivo: 'x.json', conteudo, erros });
const plano = (n: number) => ({ ...planoFicticioB(), codigo: `ficticio-${n}` });
const aprovados = (n: number) => Array.from({ length: n }, (_, i) => arquivo(aprovar(plano(i))));
const fichas = [arquivo<FichaDeCriterios>(aprovar(fichaFicticia()))];
const selecionar = (planos: ReturnType<typeof arquivo<PlanoConteudo>>[], opcoes = { primeira: false, temCargaAnterior: true }, f = fichas) =>
  selecionarParaCarga(planos, f, base, opcoes);

describe('selecionarParaCarga', () => {
  it('plano sem aprovação fica fora e é listado', () => {
    const r = selecionar([...aprovados(2), arquivo(plano(9))]);
    expect(r.aprovados.map((p) => p.codigo)).toEqual(['ficticio-0', 'ficticio-1']);
    expect(r.fora).toEqual(['ficticio-9']);
  });

  it('sem carga anterior, exige 10 aprovados com ou sem --primeira', () => {
    for (const primeira of [false, true]) {
      expect(() => selecionar(aprovados(9), { primeira, temCargaAnterior: false })).toThrow('10 planos aprovados (há 9)');
      expect(selecionar(aprovados(10), { primeira, temCargaAnterior: false }).aprovados).toHaveLength(10);
    }
  });

  it('com carga anterior, aceita menos de 10, salvo com --primeira', () => {
    expect(selecionar(aprovados(1)).aprovados).toHaveLength(1);
    expect(() => selecionar(aprovados(1), { primeira: true, temCargaAnterior: true })).toThrow('10 planos');
  });

  it('plano sem aprovação não conta para o mínimo', () => {
    expect(() => selecionar([...aprovados(9), arquivo(plano(9))], { primeira: false, temCargaAnterior: false })).toThrow('há 9');
  });

  it('a ficha de critérios precisa existir e estar aprovada', () => {
    expect(() => selecionar(aprovados(1), undefined, [arquivo(fichaFicticia())])).toThrow(/ficticio-0.*ficha/);
    expect(() => selecionar(aprovados(1), undefined, [])).toThrow(/ficticio-0.*ficha/);
  });

  it('plano aprovado com erro, ou arquivo com formato errado, aborta a carga', () => {
    const ruim = aprovar({ ...plano(1), energiaKcal: 3000 });
    expect(() => selecionar([...aprovados(1), arquivo(ruim)])).toThrow(/ficticio-1.*Energia/);
    expect(() => selecionar([...aprovados(1), arquivo<PlanoConteudo>(null, ['Formato: titulo'])])).toThrow('Formato: titulo');
  });
});

describe('temCargaAnterior', () => {
  const carga = sqlSeedBiblioteca([aprovar(plano(0))]);

  it('reconhece a carga pelo cabeçalho gerado, não pelo nome, e ignora o próprio destino', () => {
    expect(carga.startsWith(CABECALHO_DA_CARGA)).toBe(true);
    expect(temCargaAnterior([{ arquivo: 'drizzle/0200_qualquer.sql', conteudo: carga }], 'drizzle/0201_seed_biblioteca.sql')).toBe(true);
    expect(temCargaAnterior([{ arquivo: 'drizzle/0201_seed_biblioteca.sql', conteudo: carga }], './drizzle/0201_seed_biblioteca.sql')).toBe(false);
    expect(temCargaAnterior([{ arquivo: 'drizzle/0199_seed_biblioteca.sql', conteudo: '-- Custom SQL migration file\n' }], 'm.sql')).toBe(false);
  });
});
