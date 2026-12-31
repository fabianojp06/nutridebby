/**
 * Biblioteca NutriDeby: busca e prévia. As tabelas são da plataforma (sem `tenant_id`) e os alimentos são os públicos
 * (`taco_leitura`), então a leitura vale sem contexto de consultório; quem chama confere a sessão (só a nutricionista). Sem IA.
 */
import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { bibliotecaItens, bibliotecaPlanos, bibliotecaRefeicoes, foods, type MedidaDoItem } from '@/db/schema';
import { literal, palavrasDaBusca, type Nutrientes100 } from '@/modules/alimentos/busca';
import type { Fonte } from '@/modules/alimentos/fontes';
import { textoMedida } from '@/modules/alimentos/medidas-constantes';
import { nutrientesDoItem, totalDoDia, totalDosItens, type ItemCalculo, type Nutrientes } from '@/modules/plano-alimentar/calculo';
import { CONDICOES, OBJETIVOS, PADROES, type Alergenico, type Condicao, type Objetivo, type Padrao } from './ficha';

export type FiltroBiblioteca = { texto?: string; objetivo?: Objetivo; condicao?: Condicao; padrao?: Padrao; energiaKcal?: number };
export type PlanoNaLista = {
  id: string;
  codigo: string;
  titulo: string;
  descricao: string;
  objetivo: Objetivo;
  condicao: Condicao | null;
  padrao: Padrao;
  energiaKcal: number;
  refeicoes: number;
  contem: Alergenico[];
};

export type ItemDaPrevia = {
  nome: string;
  fonte: Fonte;
  quantidadeG: number;
  medidaCaseiraTxt: string | null;
  porCem: Nutrientes100;
  totais: Nutrientes;
  /** O que a fonte não informa: conta 0 nos totais e nunca aparece como valor medido (RN-02). */
  semValor: (keyof Nutrientes)[];
};
export type RefeicaoDaPrevia = {
  nome: string;
  horario: string;
  observacao: string;
  itens: (ItemDaPrevia & { substituicoes: ItemDaPrevia[] })[];
  /** Só os itens principais (RN-02), como no editor. */
  totais: Nutrientes;
};
export type PreviaBiblioteca = Omit<PlanoNaLista, 'refeicoes'> & {
  orientacoes: string;
  fontes: string[];
  versao: number;
  /** AAAA-MM-DD da aprovação. O nome e o CRN de quem revisou não saem daqui. */
  revisadoEm: string;
  refeicoes: RefeicaoDaPrevia[];
  totais: Nutrientes;
};

const CODIGO = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** O código, ou `{ id }` onde ele não pode aparecer (rota do paciente: o código diz a condição de saúde). */
export type ChaveDoPlano = string | { id: string };
const noAr = isNull(bibliotecaPlanos.retiradoEm);

/** A biblioteca só aparece nas telas com pelo menos um plano no ar. */
export async function bibliotecaAberta(db: Db | Tx = getDb()): Promise<boolean> {
  const r = await db.select({ id: bibliotecaPlanos.id }).from(bibliotecaPlanos).where(noAr).limit(1);
  return r.length > 0;
}

/**
 * Ordem: mais usados (as duas ações), título e energia. Com a meta do paciente, antes disso a energia mais próxima: ela só
 * ordena, nunca esconde plano.
 */
export async function buscarNaBiblioteca(f: FiltroBiblioteca, o: { metaKcal?: number | null } = {}, db: Db = getDb()): Promise<PlanoNaLista[]> {
  const onde: SQL[] = [noAr];
  for (const palavra of palavrasDaBusca(f.texto)) {
    onde.push(sql`app_unaccent(lower(${bibliotecaPlanos.titulo} || ' ' || ${bibliotecaPlanos.descricao})) like '%' || ${literal(palavra)} || '%'`);
  }
  // o filtro vem da URL: valor fora da lista fechada não filtra
  if (OBJETIVOS.includes(f.objetivo!)) onde.push(eq(bibliotecaPlanos.objetivo, f.objetivo!));
  if (CONDICOES.includes(f.condicao!)) onde.push(eq(bibliotecaPlanos.condicao, f.condicao!));
  if (PADROES.includes(f.padrao!)) onde.push(eq(bibliotecaPlanos.padrao, f.padrao!));
  if (Number.isInteger(f.energiaKcal)) onde.push(eq(bibliotecaPlanos.energiaKcal, f.energiaKcal!));

  const meta = Number.isInteger(o.metaKcal) ? o.metaKcal! : null;
  const r = await db
    .select({
      id: bibliotecaPlanos.id,
      codigo: bibliotecaPlanos.codigo,
      titulo: bibliotecaPlanos.titulo,
      descricao: bibliotecaPlanos.descricao,
      objetivo: bibliotecaPlanos.objetivo,
      condicao: bibliotecaPlanos.condicao,
      padrao: bibliotecaPlanos.padrao,
      energiaKcal: bibliotecaPlanos.energiaKcal,
      refeicoes: sql<number>`(select count(*)::int from biblioteca_refeicoes r where r.plano_id = biblioteca_planos.id)`,
      contem: bibliotecaPlanos.contem,
    })
    .from(bibliotecaPlanos)
    .where(and(...onde))
    .orderBy(
      ...(meta === null ? [] : [sql`abs(${bibliotecaPlanos.energiaKcal} - ${meta}::int)`]),
      sql`(select coalesce(sum(u.total), 0) from biblioteca_usos u where u.plano_id = biblioteca_planos.id) desc`,
      sql`app_unaccent(lower(${bibliotecaPlanos.titulo}))`,
      asc(bibliotecaPlanos.energiaKcal),
      asc(bibliotecaPlanos.codigo),
    );
  return r as PlanoNaLista[];
}

/**
 * O plano no ar com refeições, itens e alimentos, numa instrução só: a app não pode travar linha dessas tabelas (sem
 * UPDATE), e uma carga que termine no meio não mistura duas versões. Retirado ou inexistente → null.
 */
export async function lerDaBiblioteca(db: Db | Tx, chave: ChaveDoPlano) {
  // as duas formas são conferidas antes da consulta (um uuid também passaria pelo formato de código: nunca se adivinha)
  const porCodigo = typeof chave === 'string';
  if (porCodigo ? !CODIGO.test(chave) : !UUID.test(chave.id)) return null;
  const linhas = await db
    .select({
      plano: bibliotecaPlanos,
      refeicao: bibliotecaRefeicoes,
      item: bibliotecaItens,
      alimento: { nome: foods.nome, fonte: foods.fonte, kcal: foods.kcal, proteinaG: foods.proteinaG, carboidratoG: foods.carboidratoG, lipidioG: foods.lipidioG, fibraG: foods.fibraG },
    })
    .from(bibliotecaPlanos)
    .innerJoin(bibliotecaRefeicoes, eq(bibliotecaRefeicoes.planoId, bibliotecaPlanos.id))
    .innerJoin(bibliotecaItens, eq(bibliotecaItens.refeicaoId, bibliotecaRefeicoes.id))
    .innerJoin(foods, eq(foods.id, bibliotecaItens.foodId))
    .where(and(porCodigo ? eq(bibliotecaPlanos.codigo, chave) : eq(bibliotecaPlanos.id, chave.id), noAr))
    .orderBy(asc(bibliotecaRefeicoes.ordem), asc(bibliotecaItens.ordem));
  if (!linhas.length) return null;
  const refeicoes = new Map(linhas.map((l) => [l.refeicao.id, { ...l.refeicao, itens: [] as (typeof bibliotecaItens.$inferSelect & { alimento: (typeof linhas)[number]['alimento'] })[] }]));
  for (const l of linhas) refeicoes.get(l.refeicao.id)!.itens.push({ ...l.item, alimento: l.alimento });
  return { plano: linhas[0].plano, refeicoes: [...refeicoes.values()] };
}

const textoDaMedida = (m: MedidaDoItem | null) => (m ? textoMedida(m.qtd, m) : null);

export async function previaDaBiblioteca(chave: ChaveDoPlano, db: Db = getDb()): Promise<PreviaBiblioteca | null> {
  const lido = await lerDaBiblioteca(db, chave);
  if (!lido) return null;
  const { plano: p } = lido;
  const calculo = (itens: (typeof lido.refeicoes)[number]['itens']): ItemCalculo[] =>
    itens.map((i) => ({ id: i.id, quantidadeG: i.quantidadeG, porCem: i.alimento, substituiItemId: i.substituiItemId }));
  const item = (i: (typeof lido.refeicoes)[number]['itens'][number]): ItemDaPrevia => {
    const { nome, fonte, ...porCem } = i.alimento;
    const { semValor, ...totais } = nutrientesDoItem(porCem, i.quantidadeG);
    return { nome, fonte: fonte as Fonte, quantidadeG: i.quantidadeG, medidaCaseiraTxt: textoDaMedida(i.medida), porCem, totais, semValor };
  };
  return {
    id: p.id,
    codigo: p.codigo,
    titulo: p.titulo,
    descricao: p.descricao,
    objetivo: p.objetivo as Objetivo,
    condicao: p.condicao as Condicao | null,
    padrao: p.padrao as Padrao,
    energiaKcal: p.energiaKcal,
    contem: p.contem as Alergenico[],
    orientacoes: p.orientacoes,
    fontes: p.fontes,
    versao: p.versao,
    revisadoEm: p.revisadoEm,
    refeicoes: lido.refeicoes.map((r) => ({
      nome: r.nome,
      horario: r.horario.slice(0, 5),
      observacao: r.observacao,
      itens: r.itens.filter((i) => i.substituiItemId === null).map((i) => ({ ...item(i), substituicoes: r.itens.filter((s) => s.substituiItemId === i.id).map(item) })),
      totais: totalDosItens(calculo(r.itens)),
    })),
    totais: totalDoDia(lido.refeicoes.map((r) => ({ itens: calculo(r.itens) }))),
  };
}
