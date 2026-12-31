/** O conteúdo real de `conteudo/biblioteca/`: os 20 planos do primeiro lote (spec §5.1). */
import { describe, expect, it } from 'vitest';
import { lerBase, lerFichas, lerPlanos } from '../../../scripts/biblioteca/arquivos';
import { aprovacaoValida, avaliarCriterios, conferirPlano, hashDoConteudo } from './conferencia';
import type { FichaDeCriterios, ItemConteudo, PlanoConteudo } from './ficha';

const LOTE: Record<string, [number, number]> = {
  reeducacao: [1800, 2000],
  emagrecimento: [1500, 1800],
  'ganho-de-massa': [2500, 2800],
  'diabetes-2': [1500, 1800],
  hipertensao: [1800, 2000],
  colesterol: [1800, 2000],
  vegetariano: [1800, 2000],
  vegano: [1800, 2000],
  'sem-lactose': [1800, 2000],
  'sem-gluten': [1800, 2000],
};

const base = lerBase();
const arquivos = lerPlanos();
const fichas = lerFichas().flatMap((f) => (f.conteudo ? [f.conteudo] : []));
const planos = arquivos.flatMap((a) => (a.conteudo ? [a.conteudo] : []));
const fichaDe = (p: PlanoConteudo) => fichas.find((f) => f.tipo === p.tipo);

const alimentoDe = (i: Pick<ItemConteudo, 'alimento'>) => `${i.alimento.fonte}:${i.alimento.ref}`;
const sodioDe = (i: Pick<ItemConteudo, 'alimento' | 'gramas'>) => ((base.get(alimentoDe(i))?.micros.sodio_mg ?? 0) * i.gramas) / 100;

/** O mesmo plano com cada item trocado por uma das suas substituições, uma troca por vez. */
const comUmaTroca = (p: PlanoConteudo) =>
  p.refeicoes.flatMap((r, iR) =>
    r.itens.flatMap((item, iI) =>
      item.substituicoes.map((s) => ({
        troca: `${r.nome}: ${alimentoDe(item)} por ${alimentoDe(s)}`,
        plano: { ...p, refeicoes: p.refeicoes.map((x, i) => (i === iR ? { ...x, itens: x.itens.map((y, j) => (j === iI ? { ...y, ...s } : y)) } : x)) },
      })),
    ),
  );

/** Selênio: a castanha-do-Brasil fica em até 8 g por dia, contando a troca. */
const CASTANHA_DO_BRASIL = 'taco:589';
const MAX_CASTANHA_DO_BRASIL_G = 8;

/** Planos aprovados cuja ficha de critérios não tem aprovação válida. */
const aprovadosSemFicha = (lista: PlanoConteudo[], disponiveis: FichaDeCriterios[]) =>
  lista.filter((p) => {
    const ficha = disponiveis.find((f) => f.tipo === p.tipo);
    return aprovacaoValida(p) && !(ficha && aprovacaoValida(ficha));
  });

const aprovado = <T extends PlanoConteudo | FichaDeCriterios>(c: T): T => ({
  ...c,
  aprovacao: { por: 'Pessoa Fictícia', crn: 'CRN-0 0000', em: '2026-01-01', hash: hashDoConteudo(c) },
});

describe('conteúdo da biblioteca', () => {
  it('todo arquivo de plano é lido sem erro de formato', () => {
    expect(arquivos.flatMap((a) => a.erros.map((e) => `${a.arquivo}: ${e}`))).toEqual([]);
  });

  it('tem exatamente os pares tipo × faixa da spec, com códigos únicos', () => {
    const esperado = Object.entries(LOTE).flatMap(([tipo, faixas]) => faixas.map((kcal) => `${tipo}-${kcal}`));
    expect(planos.map((p) => `${p.tipo}-${p.energiaKcal}`).sort()).toEqual([...esperado].sort());
    expect(new Set(planos.map((p) => p.codigo)).size).toBe(planos.length);
  });

  it.each(planos.map((p) => [p.codigo, p] as const))('%s passa na conferência', (_codigo, p) => {
    const ficha = fichaDe(p);
    expect(ficha).toBeDefined();
    expect(conferirPlano(p, ficha!, base).erros).toEqual([]);
  });

  it.each(planos.map((p) => [p.codigo, p] as const))('%s continua nos critérios com qualquer troca isolada', (_codigo, p) => {
    const fora = comUmaTroca(p).flatMap(({ troca, plano }) =>
      avaliarCriterios(plano, fichaDe(p)!, base)
        .filter((c) => c.situacao === 'fora')
        .map((c) => `${troca}: ${c.nutriente}`),
    );
    expect(fora).toEqual([]);
  });

  it.each(planos.map((p) => [p.codigo, p] as const))('%s respeita o sódio com as opções mais salgadas e o limite de castanha-do-Brasil', (_codigo, p) => {
    const itens = p.refeicoes.flatMap((r) => r.itens.map((i) => [i, ...i.substituicoes]));
    const maior = (valor: (i: (typeof itens)[number][number]) => number) => itens.reduce((t, opcoes) => t + Math.max(...opcoes.map(valor)), 0);
    const maxSodio = fichaDe(p)!.criterios.find((c) => c.nutriente === 'sodio_mg')!.max!;
    expect(maior(sodioDe)).toBeLessThanOrEqual(maxSodio);
    expect(maior((i) => (alimentoDe(i) === CASTANHA_DO_BRASIL ? i.gramas : 0))).toBeLessThanOrEqual(MAX_CASTANHA_DO_BRASIL_G);
  });

  it('nenhum plano aprovado usa ficha de critérios sem aprovação válida', () => {
    expect(aprovadosSemFicha(planos, fichas).map((p) => p.codigo)).toEqual([]);
  });

  it('a regra acima acusa um plano aprovado sobre ficha pendente', () => {
    const plano = aprovado(planos[0]);
    const ficha = fichaDe(plano)!;
    expect(aprovadosSemFicha([plano], [{ ...ficha, aprovacao: null }])).toHaveLength(1);
    expect(aprovadosSemFicha([plano], [aprovado(ficha)])).toEqual([]);
  });
});
