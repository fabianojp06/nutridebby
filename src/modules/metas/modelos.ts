import { and, asc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { metasModelos, type CategoriaMeta, type LembreteSugerido } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { idValido } from '@/modules/pacientes/base';
import { CATEGORIAS_META, COMO_FAZER_MAX, LEMBRETES_SUGERIDOS, MSG_METAS, TITULO_META } from './constantes';
import { SUGESTOES_DE_METAS } from './sugestoes';

/**
 * Plano 27, Tarefa 7a (US-527, RN-545): a biblioteca de metas do consultório (`metas_modelos`, STAFF_ONLY, sem paciente e
 * sem auditoria). Arquivar é `arquivado_em` (sem DELETE). A meta do paciente é uma cópia (T7b): mudar ou arquivar o modelo
 * não a muda.
 */
const M = MSG_METAS.modelos;

/** Erros por campo do editor (`titulo`, `comoFazer`, `categoria`, `lembreteSugerido`) ou `geral`. */
export class ModeloMetaError extends Error {
  override name = 'ModeloMetaError';
  constructor(readonly erros: Record<string, string>) {
    super('Modelo de meta inválido');
  }
}

export type ModeloMetaResumo = { id: string; titulo: string; comoFazer: string | null; categoria: CategoriaMeta; lembreteSugerido: LembreteSugerido | null };
type ModeloMetaValido = Omit<ModeloMetaResumo, 'id'>;

const ATIVO = isNull(metasModelos.arquivadoEm);
const COLUNAS = {
  id: metasModelos.id,
  titulo: metasModelos.titulo,
  comoFazer: metasModelos.comoFazer,
  categoria: metasModelos.categoria,
  lembreteSugerido: metasModelos.lembreteSugerido,
};

/** Spec §3: só a nutricionista cuida da biblioteca; conferido antes de abrir a transação. */
function soNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('metas: só a sessão nutri');
}

/**
 * Uma escrita da biblioteca por vez em cada consultório: a conferência do título repetido (e a de "nenhum modelo" do
 * "Incluir sugestões") e o INSERT/UPDATE ficam sob a mesma trava, e o índice único `metas_modelos_titulo_unico` nunca
 * recusa (nenhum 23505 chega ao Postgres: a mensagem levaria o título ao log, regra 3).
 */
const travarBiblioteca = (tx: Tx, tenantId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('metas_modelos'), hashtext(${tenantId}))`);

/** `\r\n` (do FormData) vira `\n`; aparado. O tamanho conta como o `char_length` do Postgres: code points, não UTF-16. */
const limpar = (v: unknown): string | null => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : null);
const tamanho = (s: string) => Array.from(s).length;

/**
 * US-527: todos os campos conferidos antes de qualquer gravação, com os textos da spec (nenhum 23514 chega ao Postgres).
 * O NUL não cabe num `text` do Postgres (22021): recusado como texto fora da regra. Lembrete vazio = "Nenhum" (nulo).
 */
export function validarModeloMeta(input: { titulo?: unknown; comoFazer?: unknown; categoria?: unknown; lembreteSugerido?: unknown }): ModeloMetaValido {
  const erros: Record<string, string> = {};
  const titulo = limpar(input.titulo);
  if (!titulo || titulo.includes('\0') || tamanho(titulo) < TITULO_META.min || tamanho(titulo) > TITULO_META.max) erros.titulo = M.erros.titulo;
  const comoFazer = limpar(input.comoFazer) || null;
  if (input.comoFazer !== undefined && input.comoFazer !== null && typeof input.comoFazer !== 'string') erros.comoFazer = M.erros.comoFazer;
  else if (comoFazer && (comoFazer.includes('\0') || tamanho(comoFazer) > COMO_FAZER_MAX)) erros.comoFazer = M.erros.comoFazer;
  const categoria = (CATEGORIAS_META as readonly unknown[]).includes(input.categoria) ? (input.categoria as CategoriaMeta) : null;
  if (!categoria) erros.categoria = M.erros.categoria;
  const lembreteBruto = input.lembreteSugerido ?? '';
  const lembreteSugerido = lembreteBruto === '' ? null : (LEMBRETES_SUGERIDOS as readonly unknown[]).includes(lembreteBruto) ? (lembreteBruto as LembreteSugerido) : undefined;
  if (lembreteSugerido === undefined) erros.lembreteSugerido = M.erros.lembrete;
  if (Object.keys(erros).length) throw new ModeloMetaError(erros);
  return { titulo: titulo!, comoFazer, categoria: categoria!, lembreteSugerido: lembreteSugerido! };
}

/** RN-545: o consultório já teve algum modelo (ativo ou arquivado)? Então "Incluir sugestões" não aparece mais. */
async function teveModelo(tx: Tx): Promise<boolean> {
  const [m] = await tx.select({ id: metasModelos.id }).from(metasModelos).limit(1);
  return !!m;
}

/** US-527: os modelos ativos (em ordem alfabética, sem diferença de maiúsculas) e se "Incluir sugestões" aparece. */
export async function listarModelosMeta(ctx: TenantContext, db: Db = getDb()): Promise<{ modelos: ModeloMetaResumo[]; podeIncluirSugestoes: boolean }> {
  soNutri(ctx);
  return withTenant(
    ctx,
    async (tx) => {
      const modelos = await tx.select(COLUNAS).from(metasModelos).where(ATIVO).orderBy(asc(sql`lower(${metasModelos.titulo})`), asc(metasModelos.id));
      return { modelos, podeIncluirSugestoes: modelos.length === 0 && !(await teveModelo(tx)) };
    },
    db,
  );
}

/** O modelo ativo para o editor; arquivado, de outro consultório ou id inválido → null (404). */
export async function buscarModeloMeta(ctx: TenantContext, id: string, db: Db = getDb()): Promise<ModeloMetaResumo | null> {
  soNutri(ctx);
  if (!idValido(id)) return null;
  const [m] = await withTenant(ctx, (tx) => tx.select(COLUNAS).from(metasModelos).where(and(eq(metasModelos.id, id), ATIVO)), db);
  return m ?? null;
}

/**
 * RN-545: insere as 6 sugestões da §6.3 **uma vez**, só se o consultório nunca teve modelo (ativo ou arquivado). Dois cliques
 * ao mesmo tempo se enfileiram pela trava da biblioteca; o segundo vê os modelos e não grava. Devolve se incluiu.
 */
export async function incluirSugestoes(ctx: TenantContext, db: Db = getDb()): Promise<boolean> {
  soNutri(ctx);
  return withTenant(
    ctx,
    async (tx) => {
      await travarBiblioteca(tx, ctx.tenantId);
      if (await teveModelo(tx)) return false;
      await tx.insert(metasModelos).values(SUGESTOES_DE_METAS.map((s) => ({ tenantId: ctx.tenantId, titulo: s.titulo, categoria: s.categoria, lembreteSugerido: s.lembreteSugerido })));
      return true;
    },
    db,
  );
}

/**
 * US-527: cria (`id` nulo) ou altera um modelo ativo. O título repetido entre os não arquivados (sem diferença de maiúsculas,
 * como o índice `lower(titulo)`) é conferido sob a trava da biblioteca, antes do INSERT/UPDATE: "Já existe um modelo com
 * este título." O próprio modelo pode trocar só as maiúsculas.
 */
export async function salvarModeloMeta(
  ctx: TenantContext,
  id: string | null,
  input: { titulo?: unknown; comoFazer?: unknown; categoria?: unknown; lembreteSugerido?: unknown },
  db: Db = getDb(),
): Promise<string> {
  soNutri(ctx);
  const v = validarModeloMeta(input);
  if (id !== null && !idValido(id)) throw new ModeloMetaError({ geral: M.naoEncontrado });
  return withTenant(
    ctx,
    async (tx) => {
      await travarBiblioteca(tx, ctx.tenantId);
      if (id) {
        // a linha travada: um "Arquivar" ao mesmo tempo espera, e o UPDATE abaixo sempre a encontra
        const [atual] = await tx.select({ id: metasModelos.id }).from(metasModelos).where(and(eq(metasModelos.id, id), ATIVO)).for('update');
        if (!atual) throw new ModeloMetaError({ geral: M.naoEncontrado });
      }
      const outro: SQL | undefined = id ? ne(metasModelos.id, id) : undefined;
      const [repetido] = await tx
        .select({ id: metasModelos.id })
        .from(metasModelos)
        .where(and(ATIVO, sql`lower(${metasModelos.titulo}) = lower(${v.titulo})`, outro))
        .limit(1);
      if (repetido) throw new ModeloMetaError({ titulo: M.tituloRepetido });
      if (!id) {
        const [m] = await tx.insert(metasModelos).values({ tenantId: ctx.tenantId, ...v }).returning({ id: metasModelos.id });
        return m.id;
      }
      await tx
        .update(metasModelos)
        .set({ ...v, updatedAt: new Date() })
        .where(and(eq(metasModelos.id, id), ATIVO));
      return id;
    },
    db,
  );
}

/**
 * US-527 "Arquivar": o modelo sai da lista e do seletor "Nova meta"; as metas já atribuídas não mudam (são cópias). Devolve
 * se arquivou algum (já arquivado, de outro consultório ou id inválido → false: a tela não diz "Modelo arquivado.").
 */
export async function arquivarModeloMeta(ctx: TenantContext, id: string, db: Db = getDb()): Promise<boolean> {
  soNutri(ctx);
  if (!idValido(id)) return false;
  const agora = new Date();
  const r = await withTenant(ctx, (tx) => tx.update(metasModelos).set({ arquivadoEm: agora, updatedAt: agora }).where(and(eq(metasModelos.id, id), ATIVO)).returning({ id: metasModelos.id }), db);
  return r.length > 0;
}
