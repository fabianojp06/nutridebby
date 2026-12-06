import { createHash } from 'node:crypto';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { fromDrizzle, type PgBoss } from 'pg-boss';
import { getDb, type Db, type Tx } from '@/db/client';
import { anamnesisTemplates, formulariosImpressao, tenants, type AnamnesisTemplateRow, type StatusDoFormulario, type TipoDeFormulario } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { buscarModeloUsavelNaTransacao, listarModelosUsaveis } from '@/modules/pacientes/anamnese';
import { idValido } from '@/modules/pacientes/base';
import { LAYOUT_VERSAO, MSG_FORMULARIOS, PEDIDO_RECENTE_MS } from './constantes';

export type { StatusDoFormulario, TipoDeFormulario } from '@/db/schema';

/**
 * Plano 29 (spec §4.2, RN-600, RN-622, RN-626, RN-627, TN-D48, TN-D49, TN-D77): os pedidos de PDF de formulário em branco.
 * Só a sessão `nutri` (conferido antes de abrir a transação); toda consulta por `withTenant`. O PDF é gerado só no worker
 * (`formulario-pdf-job.ts`); daqui só sai o pedido (`pendente`, com a chave) e o job, na mesma transação.
 */

/** `nome`: o rótulo da linha na tela ("Anamnese — {modelo}", "Folha de avaliação física"); `nunca` = "Gerar PDF". */
export type LinhaDeFormulario = { tipo: TipoDeFormulario; modeloId: string | null; nome: string; formularioId: string | null; status: StatusDoFormulario | 'nunca' };
/** Os campos de `tenants` que o PDF usa — e só eles entram na chave (TN-D48, TN-D77). */
export type MarcaDoFormulario = { nomeExibicao: string; nomeProfissional: string | null; crn: string | null; logoPath: string | null; corPrimaria: string | null };

type Deps = { db?: Db };

/**
 * Sem o Plano 27 na `main`, o questionário pré-consulta não existe (US-605: a seção não aparece). Com o 27, entra aqui e em
 * `modeloDoFormulario` (a função de modelos de questionário usáveis), e `listarFormularios` filtra a `finalidade`.
 */
const TIPOS_DISPONIVEIS: readonly TipoDeFormulario[] = ['anamnese', 'avaliacao_fisica'];

/** Modelo arquivado, sugestão da IA não aprovada, de outro consultório, de outra finalidade ou tipo inexistente (RN-622). */
export class FormularioIndisponivelError extends Error {
  override name = 'FormularioIndisponivelError';
  constructor() {
    super(MSG_FORMULARIOS.indisponivel);
  }
}

/** RN-600: só a sessão `nutri`, antes de abrir a transação (staff_only devolveria vazio em silêncio a outro papel). */
function exigirNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('formularios: só a sessão nutri');
}

/**
 * RN-622 (TN-D48, TN-D77): sha256 da versão do layout, do `updated_at` do modelo e dos campos da marca que o PDF usa — nunca
 * `tenants.updated_at`, que muda com a cota de IA, os avisos, o DPA e a agenda. `modeloAtualizadoEm` é o `toISOString()` do
 * `Date` lido pelo Drizzle, igual no pedido (app) e no job (worker). Em JSON: campos vizinhos não se confundem.
 */
export function chaveDoFormulario(i: { layout: number; modeloAtualizadoEm: string | null; marca: MarcaDoFormulario }): string {
  const m = i.marca;
  return createHash('sha256')
    .update(JSON.stringify([i.layout, i.modeloAtualizadoEm, m.nomeExibicao, m.nomeProfissional, m.crn, m.logoPath, m.corPrimaria]))
    .digest('hex');
}

/** A marca do consultório na transação de quem chama (pedido e job leem do mesmo jeito). */
export async function marcaNaTransacao(tx: Tx, tenantId: string): Promise<MarcaDoFormulario> {
  const [t] = await tx
    .select({ nomeExibicao: tenants.nomeExibicao, nomeProfissional: tenants.nomeProfissional, crn: tenants.crn, logoPath: tenants.logoPath, corPrimaria: tenants.corPrimaria })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  if (!t) throw new Error('formularios: consultório não encontrado');
  return t;
}

/**
 * O modelo do formulário, conferido como usável na transação de quem chama (TN-D49): a avaliação física não tem modelo
 * (`{ modelo: null }`); a anamnese, só modelo ativo e, se sugerido pela IA, aprovado (RN-125). Fora disso, `null`.
 */
export async function modeloDoFormulario(tx: Tx, tipo: TipoDeFormulario, modeloId: string | null): Promise<{ modelo: AnamnesisTemplateRow | null } | null> {
  if (!TIPOS_DISPONIVEIS.includes(tipo)) return null;
  if (tipo === 'avaliacao_fisica') return modeloId === null ? { modelo: null } : null;
  if (typeof modeloId !== 'string') return null;
  const modelo = await buscarModeloUsavelNaTransacao(tx, modeloId);
  return modelo ? { modelo } : null;
}

/** A chave do formulário com o modelo e a marca lidos agora (TN-D77: o `Date` do Drizzle, em ISO). */
export const chaveAtual = (modelo: Pick<AnamnesisTemplateRow, 'updatedAt'> | null, marca: MarcaDoFormulario): string =>
  chaveDoFormulario({ layout: LAYOUT_VERSAO, modeloAtualizadoEm: modelo?.updatedAt.toISOString() ?? null, marca });

/** O rótulo da linha (tela) e o título do PDF. */
export function nomeDoFormulario(tipo: TipoDeFormulario, nomeDoModelo: string | null): string {
  if (tipo === 'avaliacao_fisica') return MSG_FORMULARIOS.linha.avaliacaoFisica;
  return tipo === 'anamnese' ? MSG_FORMULARIOS.linha.anamnese(nomeDoModelo ?? '') : MSG_FORMULARIOS.linha.questionario(nomeDoModelo ?? '');
}

const doModelo = (modeloId: string | null) => (modeloId === null ? isNull(formulariosImpressao.modeloId) : eq(formulariosImpressao.modeloId, modeloId));

/**
 * RN-627 (TN-D49): as linhas da tela. A anamnese lista os modelos usáveis (`listarModelosUsaveis`); a folha de avaliação
 * física é uma só; o questionário é `null` sem o Plano 27. Um pedido `pronto` ou `pendente` com a chave velha (o modelo ou a
 * marca mudaram) volta a `nunca` ("Gerar PDF", US-603 "Modelo alterado"); `falhou` e `sem_cota` ficam ("Tentar de novo").
 */
export async function listarFormularios(
  ctx: TenantContext,
  deps: Deps = {},
): Promise<{ anamnese: LinhaDeFormulario[]; avaliacaoFisica: LinhaDeFormulario; questionario: LinhaDeFormulario[] | null }> {
  exigirNutri(ctx);
  const db = deps.db ?? getDb();
  const modelos = await listarModelosUsaveis(ctx, db);
  return withTenant(
    ctx,
    async (tx) => {
      const marca = await marcaNaTransacao(tx, ctx.tenantId);
      const ids = modelos.map((m) => m.id);
      const atualizados = new Map(
        (ids.length ? await tx.select({ id: anamnesisTemplates.id, updatedAt: anamnesisTemplates.updatedAt }).from(anamnesisTemplates).where(and(inArray(anamnesisTemplates.id, ids), eq(anamnesisTemplates.finalidade, 'anamnese'))) : []).map(
          (m) => [m.id, m],
        ),
      );
      const pedidos = await tx
        .select({ id: formulariosImpressao.id, tipo: formulariosImpressao.tipo, modeloId: formulariosImpressao.modeloId, chave: formulariosImpressao.chave, status: formulariosImpressao.status })
        .from(formulariosImpressao);
      const linha = (tipo: TipoDeFormulario, modeloId: string | null, nome: string, modelo: Pick<AnamnesisTemplateRow, 'updatedAt'> | null): LinhaDeFormulario => {
        const p = pedidos.find((x) => x.tipo === tipo && x.modeloId === modeloId);
        if (!p) return { tipo, modeloId, nome, formularioId: null, status: 'nunca' };
        const velha = p.chave !== chaveAtual(modelo, marca) && (p.status === 'pronto' || p.status === 'pendente');
        return { tipo, modeloId, nome, formularioId: p.id, status: velha ? 'nunca' : p.status };
      };
      return {
        anamnese: modelos.map((m) => linha('anamnese', m.id, nomeDoFormulario('anamnese', m.nome), atualizados.get(m.id) ?? null)),
        avaliacaoFisica: linha('avaliacao_fisica', null, nomeDoFormulario('avaliacao_fisica', null), null),
        questionario: null,
      };
    },
    db,
  );
}

/**
 * RN-622 "Gerar PDF": confere o modelo como usável na mesma transação (recusa sem gravar linha); trava a linha (INSERT
 * `ON CONFLICT DO NOTHING` e, se já havia, `FOR UPDATE`). `pronto` com a mesma chave → só devolve; `pendente` da mesma chave
 * há menos de 2 min (relógio do banco: `pedido_em` é do gatilho) → devolve sem enfileirar; senão grava `pendente` com a chave
 * nova (`pedido_por` e `pedido_em` pelo gatilho) e enfileira `formulario-pdf` na mesma transação. Um `pendente` recente de
 * outra chave é regravado: o job dele sai sem gerar quando vê a chave nova.
 */
export async function pedirFormulario(
  ctx: TenantContext,
  o: { tipo: TipoDeFormulario; modeloId: string | null },
  deps: { db?: Db; boss: PgBoss },
): Promise<{ formularioId: string; status: StatusDoFormulario }> {
  exigirNutri(ctx);
  if (!TIPOS_DISPONIVEIS.includes(o.tipo)) throw new FormularioIndisponivelError();
  return withTenant(
    ctx,
    async (tx) => {
      const alvo = await modeloDoFormulario(tx, o.tipo, o.modeloId);
      if (!alvo) throw new FormularioIndisponivelError();
      const modeloId = alvo.modelo?.id ?? null;
      const chave = chaveAtual(alvo.modelo, await marcaNaTransacao(tx, ctx.tenantId));
      const enfileirar = async (formularioId: string) => {
        // singletonKey é só rótulo: numa fila standard do pg-boss 12 não deduplica; a unicidade vem da trava da linha, da
        // regra dos 2 min e da conferência de status e chave no registrar do job
        const job = await deps.boss.send('formulario-pdf', { tenantId: ctx.tenantId, formularioId }, { db: fromDrizzle(tx, sql), singletonKey: formularioId });
        if (!job) throw new Error('A fila recusou o formulário');
      };
      const [novo] = await tx
        .insert(formulariosImpressao)
        .values({ tenantId: ctx.tenantId, tipo: o.tipo, modeloId, chave, status: 'pendente' })
        .onConflictDoNothing()
        .returning({ id: formulariosImpressao.id });
      if (novo) {
        await enfileirar(novo.id);
        return { formularioId: novo.id, status: 'pendente' as const };
      }
      const [l] = await tx
        .select({
          id: formulariosImpressao.id,
          chave: formulariosImpressao.chave,
          status: formulariosImpressao.status,
          recente: sql<boolean>`${formulariosImpressao.pedidoEm} > clock_timestamp() - ${PEDIDO_RECENTE_MS} * interval '1 millisecond'`,
        })
        .from(formulariosImpressao)
        .where(and(eq(formulariosImpressao.tipo, o.tipo), doModelo(modeloId)))
        .for('update');
      if (!l) throw new Error('formularios: pedido sumiu');
      if (l.chave === chave && (l.status === 'pronto' || (l.status === 'pendente' && l.recente))) return { formularioId: l.id, status: l.status };
      await tx.update(formulariosImpressao).set({ chave, status: 'pendente', updatedAt: new Date() }).where(eq(formulariosImpressao.id, l.id));
      await enfileirar(l.id);
      return { formularioId: l.id, status: 'pendente' as const };
    },
    deps.db ?? getDb(),
  );
}

/** Situação do pedido (rota de consulta da tela, sem auditoria: sem paciente). Outro consultório ou id inválido → `null`. */
export async function situacaoDoFormulario(ctx: TenantContext, id: string, deps: Deps = {}): Promise<StatusDoFormulario | null> {
  exigirNutri(ctx);
  if (!idValido(id)) return null;
  const [l] = await withTenant(ctx, (tx) => tx.select({ status: formulariosImpressao.status }).from(formulariosImpressao).where(eq(formulariosImpressao.id, id)), deps.db ?? getDb());
  return l?.status ?? null;
}

/**
 * RN-626: o caminho do PDF pronto (servido só por `signFileUrl`) e o rótulo da linha. Outro consultório, não pronto → `null`.
 * Revisão da T6: só com a chave ATUAL (o modelo, ainda usável, e a marca de agora) — a linha de chave velha a tela mostra como
 * "Gerar PDF" (`listarFormularios`), e o download dela também não sai (404 na rota), nem o de modelo arquivado ou de sugestão
 * da IA que deixou de ser usável.
 */
export async function caminhoDoFormulario(ctx: TenantContext, id: string, deps: Deps = {}): Promise<{ caminho: string; nome: string } | null> {
  exigirNutri(ctx);
  if (!idValido(id)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [l] = await tx
        .select({ tipo: formulariosImpressao.tipo, modeloId: formulariosImpressao.modeloId, chave: formulariosImpressao.chave, pdfPath: formulariosImpressao.pdfPath })
        .from(formulariosImpressao)
        .where(and(eq(formulariosImpressao.id, id), eq(formulariosImpressao.status, 'pronto')));
      if (!l?.pdfPath) return null;
      const alvo = await modeloDoFormulario(tx, l.tipo, l.modeloId);
      if (!alvo || l.chave !== chaveAtual(alvo.modelo, await marcaNaTransacao(tx, ctx.tenantId))) return null;
      return { caminho: l.pdfPath, nome: nomeDoFormulario(l.tipo, alvo.modelo?.nome ?? null) };
    },
    deps.db ?? getDb(),
  );
}
