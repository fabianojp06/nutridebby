import { and, count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Db, type Tx } from '@/db/client';
import { DbError } from '@/db/errors';
import { notas } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { idValido } from '@/modules/pacientes/base';
import { MSG_NOTAS, NOTA_PREVIA_MAX, NOTA_TEXTO_MAX, NOTA_TITULO_MAX, NOTAS_FIXADAS_MAX } from './constantes';

/**
 * Plano 29 (spec §4.2, §9.2, US-602, RN-600, RN-610, TN-D20, TN-D58): as notas gerais do consultório. Sem paciente (sem
 * coluna), sem auditoria, fora da exportação e da anonimização. Só a sessão `nutri` (conferido antes de abrir a transação);
 * toda consulta por `withTenant`. `criada_por` e `atualizada_por` vêm do gatilho notas_regras (a usuária da sessão). Título
 * e texto nunca vão para log nem para mensagem de erro (regra 3, RNF-606): os erros levam só os textos de `MSG_NOTAS`.
 */

type Deps = { db?: Db; agora?: Date };
type CampoDaNota = 'titulo' | 'texto' | 'fixar' | 'geral';
const M = MSG_NOTAS;

export type NotaNaLista = {
  id: string;
  titulo: string;
  /** Os primeiros `NOTA_PREVIA_MAX` caracteres do texto (a tela mostra 3 linhas). */
  previa: string;
  fixada: boolean;
  /** Instante em ISO (a tela formata no fuso). */
  atualizadaEm: string;
};
export type NotaNaTela = NotaNaLista & { texto: string };

/** Erros por campo, sempre com os textos de `MSG_NOTAS` — nunca com o que foi digitado. `geral`: a nota não está mais lá. */
export class NotaError extends Error {
  override name = 'NotaError';
  constructor(readonly erros: Partial<Record<CampoDaNota, string>>) {
    super('Notas: dados recusados');
  }
}

/** RN-600: só a sessão `nutri`, antes de abrir a transação (a recepção do Plano 26 não chega ao banco por aqui). */
function exigirNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('notas: só a sessão nutri');
}

const naoEncontrada = () => new NotaError({ geral: M.naoEncontrada });

// ---------------------------------------------------------------------------------------------------------------------
// Validação (RN-610)

const caracteres = (s: string): number => [...s].length;
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Título com os espaços normalizados (1 a 120); texto aparado nas pontas, com as quebras de linha do meio (1 a 10000). O
 * navegador envia as quebras do `<textarea>` como CRLF: viram LF antes de contar, para o limite ser o que a tela mostra.
 * Contados por caractere, como o `char_length` dos CHECKs.
 */
const esquema = z.object({
  titulo: z
    .unknown()
    .transform((v) => texto(v).replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(1, M.erros.semTitulo).refine((s) => caracteres(s) <= NOTA_TITULO_MAX, M.erros.tituloLongo)),
  texto: z
    .unknown()
    .transform((v) => texto(v).replace(/\r\n?/g, '\n').trim())
    .pipe(z.string().min(1, M.erros.semTexto).refine((s) => caracteres(s) <= NOTA_TEXTO_MAX, M.erros.textoLongo)),
});

/** Todos os erros de uma vez, um por campo (o primeiro). */
function validar(input: Record<string, unknown>): { titulo: string; texto: string } {
  const r = esquema.safeParse({ titulo: input?.titulo, texto: input?.texto });
  if (!r.success) {
    const erros: Partial<Record<CampoDaNota, string>> = {};
    for (const i of r.error.issues) erros[i.path[0] as CampoDaNota] ??= i.message;
    throw new NotaError(erros);
  }
  return r.data;
}

/** Defesa: um 23514 dos CHECKs que escapou do Zod vira a mensagem do campo. O erro já chega limpo do withTenant (DbError). */
function traduzir(e: unknown): never {
  if (e instanceof DbError && e.code === '23514') {
    if (e.constraint === 'notas_titulo') throw new NotaError({ titulo: M.erros.tituloLongo });
    if (e.constraint === 'notas_texto') throw new NotaError({ texto: M.erros.textoLongo });
  }
  throw e;
}

async function naTransacao<T>(ctx: TenantContext, deps: Deps, fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await withTenant(ctx, fn, deps.db ?? getDb());
  } catch (e) {
    traduzir(e);
  }
}

const doTenant = (ctx: TenantContext, id: string) => and(eq(notas.tenantId, ctx.tenantId), eq(notas.id, id));

// ---------------------------------------------------------------------------------------------------------------------
// Leituras

const colunasDaLista = {
  id: notas.id,
  titulo: notas.titulo,
  previa: sql<string>`left(${notas.texto}, ${sql.raw(String(NOTA_PREVIA_MAX))})`,
  fixada: notas.fixada,
  updatedAt: notas.updatedAt,
};
const naLista = (l: { id: string; titulo: string; previa: string; fixada: boolean; updatedAt: Date }): NotaNaLista => ({
  id: l.id,
  titulo: l.titulo,
  previa: l.previa,
  fixada: l.fixada,
  atualizadaEm: l.updatedAt.toISOString(),
});

/** RN-610: as fixadas primeiro, depois a mais recente (`updated_at` descendente). Sem teto: até 10 fixadas e o resto. */
export async function listarNotas(ctx: TenantContext, deps: Deps = {}): Promise<NotaNaLista[]> {
  exigirNutri(ctx);
  const linhas = await withTenant(
    ctx,
    (tx) =>
      tx
        .select(colunasDaLista)
        .from(notas)
        .where(eq(notas.tenantId, ctx.tenantId))
        .orderBy(desc(notas.fixada), desc(notas.updatedAt), desc(notas.id)),
    deps.db ?? getDb(),
  );
  return linhas.map(naLista);
}

/** A tela da nota, com o texto completo. Outro consultório, inexistente ou id inválido → null ("Nota não encontrada."). */
export async function abrirNota(ctx: TenantContext, id: string, deps: Deps = {}): Promise<NotaNaTela | null> {
  exigirNutri(ctx);
  if (!idValido(id)) return null;
  const [l] = await withTenant(
    ctx,
    (tx) => tx.select({ ...colunasDaLista, texto: notas.texto }).from(notas).where(doTenant(ctx, id)),
    deps.db ?? getDb(),
  );
  return l ? { ...naLista(l), texto: l.texto } : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Escritas

/** US-602: "Salvar nota" na nota nova. A autoria vem do gatilho (os valores aqui só satisfazem o NOT NULL). */
export async function criarNota(ctx: TenantContext, input: Record<string, unknown>, deps: Deps = {}): Promise<{ id: string }> {
  exigirNutri(ctx);
  const c = validar(input ?? {});
  const agora = deps.agora ?? new Date();
  return naTransacao(ctx, deps, async (tx) => {
    const [n] = await tx
      .insert(notas)
      .values({ tenantId: ctx.tenantId, titulo: c.titulo, texto: c.texto, criadaPor: ctx.actorUserId!, atualizadaPor: ctx.actorUserId!, createdAt: agora, updatedAt: agora })
      .returning({ id: notas.id });
    return { id: n.id };
  });
}

/** US-602: "Salvar nota" na tela da nota (título e texto). `atualizada_por` vem do gatilho. */
export async function atualizarNota(ctx: TenantContext, id: string, input: Record<string, unknown>, deps: Deps = {}): Promise<void> {
  exigirNutri(ctx);
  if (!idValido(id)) throw naoEncontrada();
  const c = validar(input ?? {});
  const agora = deps.agora ?? new Date();
  await naTransacao(ctx, deps, async (tx) => {
    const r = await tx.update(notas).set({ titulo: c.titulo, texto: c.texto, updatedAt: agora }).where(doTenant(ctx, id)).returning({ id: notas.id });
    if (!r.length) throw naoEncontrada();
  });
}

/**
 * RN-610 / TN-D58: "Fixar no topo"/"Desafixar" (só no cartão da lista). Fixar trava o consultório
 * (`pg_advisory_xact_lock(hashtext('notas-fixadas'), hashtext(tenantId))`) antes de contar: duas fixações ao mesmo tempo
 * com 9 fixadas terminam com 10 e uma recusa. A 11ª → `NotaError({ fixar })`. Pedir o estado em que a nota já está não muda
 * nada. Fixar não muda `updated_at` ("Atualizada em" é a última edição do título ou do texto).
 */
export async function fixarNota(ctx: TenantContext, id: string, fixar: boolean, deps: Deps = {}): Promise<void> {
  exigirNutri(ctx);
  if (!idValido(id)) throw naoEncontrada();
  await naTransacao(ctx, deps, async (tx) => {
    if (fixar) await tx.execute(sql`select pg_advisory_xact_lock(hashtext('notas-fixadas'), hashtext(${ctx.tenantId}::text))`);
    const [n] = await tx.select({ fixada: notas.fixada }).from(notas).where(doTenant(ctx, id)).for('update');
    if (!n) throw naoEncontrada();
    if (n.fixada === fixar) return;
    if (fixar) {
      const [{ total }] = await tx.select({ total: count() }).from(notas).where(and(eq(notas.tenantId, ctx.tenantId), eq(notas.fixada, true)));
      if (total >= NOTAS_FIXADAS_MAX) throw new NotaError({ fixar: M.fixar.limite });
    }
    await tx.update(notas).set({ fixada: fixar }).where(doTenant(ctx, id));
  });
}

/** US-602: "Excluir nota", depois da confirmação. Sem lixeira. */
export async function excluirNota(ctx: TenantContext, id: string, deps: Deps = {}): Promise<void> {
  exigirNutri(ctx);
  if (!idValido(id)) throw naoEncontrada();
  await naTransacao(ctx, deps, async (tx) => {
    const r = await tx.delete(notas).where(doTenant(ctx, id)).returning({ id: notas.id });
    if (!r.length) throw naoEncontrada();
  });
}
