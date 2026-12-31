import { sql } from 'drizzle-orm';
import { check, date, foreignKey, index, integer, numeric, pgTable, primaryKey, smallint, text, time, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { ALERGENICOS, CONDICOES, OBJETIVOS, PADROES } from '../../modules/biblioteca/ficha'; // relativo: o drizzle-kit não resolve o alias @/
import { jsonbSeguro } from '../jsonb-seguro';
import { foods } from './alimentos';
import type { MedidaDoItem } from './plano-alimentar';

/**
 * Biblioteca NutriDeby: planos prontos da plataforma, iguais para todos os consultórios (sem `tenant_id`, fora da RLS, como
 * a TACO). A aplicação só lê o conteúdo; quem grava é a migration de carga (`pnpm seed:biblioteca`), e o plano sai do ar
 * por `retirado_em`, nunca apagado. Não confundir com `biblioteca-plano.ts`, a biblioteca de cada consultório.
 */

const listaSql = (vs: readonly string[]) => sql.raw(vs.map((v) => `'${v}'`).join(', '));

export const bibliotecaPlanos = pgTable(
  'biblioteca_planos',
  {
    id: uuid('id').primaryKey(),
    codigo: text('codigo').notNull().unique('biblioteca_planos_codigo_unique'),
    tipo: text('tipo').notNull(),
    titulo: text('titulo').notNull(),
    descricao: text('descricao').notNull(),
    objetivo: text('objetivo').notNull(),
    condicao: text('condicao'),
    padrao: text('padrao').notNull(),
    publico: text('publico').notNull(),
    energiaKcal: integer('energia_kcal').notNull(),
    contem: text('contem').array().notNull(),
    orientacoes: text('orientacoes').notNull(),
    fontes: text('fontes').array().notNull(),
    versao: integer('versao').notNull(),
    revisadoEm: date('revisado_em').notNull(),
    revisadoPor: text('revisado_por').notNull(),
    crn: text('crn').notNull(),
    hash: text('hash').notNull(),
    retiradoEm: timestamp('retirado_em', { withTimezone: true }),
  },
  (t) => [
    check('biblioteca_planos_objetivo_valido', sql`${t.objetivo} in (${listaSql(OBJETIVOS)})`),
    check('biblioteca_planos_condicao_valida', sql`${t.condicao} is null or ${t.condicao} in (${listaSql(CONDICOES)})`),
    check('biblioteca_planos_padrao_valido', sql`${t.padrao} in (${listaSql(PADROES)})`),
    check('biblioteca_planos_publico_valido', sql`${t.publico} = 'adulto'`),
    check('biblioteca_planos_contem_valido', sql`${t.contem} <@ array[${listaSql(ALERGENICOS)}]::text[]`),
    // título e orientações vão para `meal_plans`, que tem estes limites
    check('biblioteca_planos_textos_tamanho', sql`char_length(${t.titulo}) between 1 and 120 and char_length(${t.orientacoes}) <= 2000`),
    check('biblioteca_planos_energia_faixa', sql`${t.energiaKcal} between 500 and 10000`),
    check('biblioteca_planos_versao_valida', sql`${t.versao} >= 1`),
  ],
);

export const bibliotecaRefeicoes = pgTable(
  'biblioteca_refeicoes',
  {
    id: uuid('id').primaryKey(),
    planoId: uuid('plano_id').notNull().references(() => bibliotecaPlanos.id, { onDelete: 'cascade' }),
    ordem: smallint('ordem').notNull(),
    nome: text('nome').notNull(),
    horario: time('horario').notNull(),
    observacao: text('observacao').notNull().default(''),
  },
  (t) => [
    check('biblioteca_refeicoes_textos_tamanho', sql`char_length(${t.nome}) between 1 and 60 and char_length(${t.observacao}) <= 2000`),
    index('biblioteca_refeicoes_plano_idx').on(t.planoId, t.ordem),
  ],
);

export const bibliotecaItens = pgTable(
  'biblioteca_itens',
  {
    id: uuid('id').primaryKey(),
    refeicaoId: uuid('refeicao_id').notNull().references(() => bibliotecaRefeicoes.id, { onDelete: 'cascade' }),
    ordem: smallint('ordem').notNull(),
    foodId: uuid('food_id').notNull().references(() => foods.id, { onDelete: 'restrict' }),
    quantidadeG: numeric('quantidade_g', { precision: 7, scale: 2, mode: 'number' }).notNull(),
    medida: jsonbSeguro('medida').$type<MedidaDoItem>(),
    /** Item principal que esta substituição troca (mesma refeição). Nulo = item principal. */
    substituiItemId: uuid('substitui_item_id'),
  },
  (t) => [
    check('biblioteca_itens_quantidade_faixa', sql`${t.quantidadeG} between 0.1 and 5000`),
    unique('biblioteca_itens_refeicao_id_unique').on(t.refeicaoId, t.id),
    // CASCADE, como `meal_items`: a carga apaga os itens do plano num DELETE só
    foreignKey({ columns: [t.refeicaoId, t.substituiItemId], foreignColumns: [t.refeicaoId, t.id], name: 'biblioteca_itens_principal_fk' }).onDelete('cascade'),
    index('biblioteca_itens_refeicao_idx').on(t.refeicaoId, t.ordem),
  ],
);

/** Contador de uso por plano, dia (horário de Brasília) e ação. Sem consultório, usuária ou paciente. */
export const bibliotecaUsos = pgTable(
  'biblioteca_usos',
  {
    planoId: uuid('plano_id').notNull().references(() => bibliotecaPlanos.id, { onDelete: 'restrict' }),
    dia: date('dia').notNull(),
    acao: text('acao').$type<'paciente' | 'modelo'>().notNull(),
    total: integer('total').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.planoId, t.dia, t.acao], name: 'biblioteca_usos_pk' }),
    check('biblioteca_usos_acao_valida', sql`${t.acao} in ('paciente', 'modelo')`),
    check('biblioteca_usos_total_positivo', sql`${t.total} >= 1`),
  ],
);
