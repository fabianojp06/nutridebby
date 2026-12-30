import { and, asc, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { anamnesisTemplates, tenants, type AnamnesisTemplateRow, type EnvioAutomatico } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { validarModelo } from '@/modules/pacientes/anamnese-tipos';
import { idValido } from '@/modules/pacientes/base';
import { COLUNAS_DA_ASSINATURA, exigirRecurso } from '@/modules/planos/recursos';
import { DIAS_ENVIO_AUTO, MSG_QUESTIONARIO } from './constantes';
import { questionarioPadrao } from './questionario-padrao';

/** Erros por campo do editor (`nome`, `introducao`, `pergunta_<n>`…) ou do cartão do envio automático, ou `geral`. */
export class QuestionarioError extends Error {
  override name = 'QuestionarioError';
  constructor(readonly erros: Record<string, string>) {
    super('Questionário inválido');
  }
}

export type QuestionarioResumo = { id: string; nome: string; padrao: boolean; perguntas: number };
export type EnvioAutomaticoAtual = { modeloId: string; nome: string; quando: EnvioAutomatico; dias: number };

/**
 * RN-520: toda leitura e escrita daqui é de modelo de questionário — o de anamnese (mesma tabela) nunca aparece na lista,
 * no editor nem no envio automático. Guarda de fonte em `modelos.test.ts`.
 */
const DO_QUESTIONARIO = eq(anamnesisTemplates.finalidade, 'questionario');
const ATIVO = isNull(anamnesisTemplates.arquivadoEm);

/** Spec §3: só a nutricionista cuida dos modelos; conferido antes de abrir a transação. */
function soNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('questionarios: só a sessão nutri');
}

/**
 * RN-522: cria o "Questionário pré-consulta" (§6.3) só se o consultório **nunca** teve modelo de questionário (ativo ou
 * arquivado: arquivar o padrão não o recria). Corrida entre duas primeiras leituras: o índice `anamnesis_templates_padrao_idx`
 * (um padrão por tenant e finalidade) decide, e a segunda não grava nada.
 */
export async function garantirQuestionarioPadrao(tx: Tx, tenantId: string): Promise<void> {
  const [ja] = await tx
    .select({ id: anamnesisTemplates.id })
    .from(anamnesisTemplates)
    .where(and(eq(anamnesisTemplates.tenantId, tenantId), DO_QUESTIONARIO))
    .limit(1);
  if (ja) return;
  const m = questionarioPadrao();
  await tx.insert(anamnesisTemplates).values({ tenantId, nome: m.nome, schema: m.schema, padrao: true, finalidade: 'questionario' }).onConflictDoNothing();
}

/**
 * Plano 27, Tarefa 3: o modelo ativo de questionário, na transação de quem chama (o envio grava o snapshot dele); arquivado,
 * de anamnese, de outro consultório ou id inválido → null. A tabela dos modelos só é lida neste arquivo (guarda RN-520).
 */
export async function questionarioAtivoNaTransacao(tx: Tx, id: unknown): Promise<AnamnesisTemplateRow | null> {
  if (!idValido(id)) return null;
  const [m] = await tx.select().from(anamnesisTemplates).where(and(eq(anamnesisTemplates.id, id), DO_QUESTIONARIO, ATIVO));
  return m ?? null;
}

/** Plano 27, Tarefa 3 (RN-522): os modelos ativos de questionário para o seletor do envio, o padrão primeiro. */
export async function questionariosAtivosNaTransacao(tx: Tx): Promise<{ id: string; nome: string; padrao: boolean }[]> {
  return tx
    .select({ id: anamnesisTemplates.id, nome: anamnesisTemplates.nome, padrao: anamnesisTemplates.padrao })
    .from(anamnesisTemplates)
    .where(and(DO_QUESTIONARIO, ATIVO))
    .orderBy(desc(anamnesisTemplates.padrao), asc(anamnesisTemplates.nome));
}

/** US-520: os modelos ativos de questionário (o padrão primeiro), com o padrão garantido na primeira leitura. */
export async function listarQuestionarios(ctx: TenantContext, db: Db = getDb()): Promise<QuestionarioResumo[]> {
  soNutri(ctx);
  return withTenant(
    ctx,
    async (tx) => {
      await garantirQuestionarioPadrao(tx, ctx.tenantId);
      const r = await tx
        .select()
        .from(anamnesisTemplates)
        .where(and(DO_QUESTIONARIO, ATIVO))
        .orderBy(desc(anamnesisTemplates.padrao), asc(anamnesisTemplates.nome));
      return r.map((m) => ({ id: m.id, nome: m.nome, padrao: m.padrao, perguntas: m.schema.perguntas.length }));
    },
    db,
  );
}

/** O modelo ativo de questionário para o editor; arquivado, de anamnese ou de outro consultório → null (404). */
export async function buscarQuestionario(ctx: TenantContext, id: string, db: Db = getDb()): Promise<AnamnesisTemplateRow | null> {
  soNutri(ctx);
  if (!idValido(id)) return null;
  const [m] = await withTenant(ctx, (tx) => tx.select().from(anamnesisTemplates).where(and(eq(anamnesisTemplates.id, id), DO_QUESTIONARIO, ATIVO)), db);
  return m ?? null;
}

/**
 * US-520: cria (`id` nulo) ou altera um modelo ativo de questionário. Os envios já feitos não mudam (snapshot). A abertura
 * (RN-521) vai no `schema`, ausente quando vazia; o envio automático do modelo não muda aqui. Ao criar, garante antes o
 * padrão (RN-522): quem chega ao editor sem passar pela lista (link direto) também fica com o "Questionário pré-consulta".
 */
export async function salvarQuestionario(
  ctx: TenantContext,
  id: string | null,
  input: { nome: unknown; perguntas: unknown; introducao?: unknown },
  db: Db = getDb(),
): Promise<string> {
  soNutri(ctx);
  const v = validarModelo(input, 'questionario');
  if (!v.ok) throw new QuestionarioError(v.erros);
  const schema = v.introducao ? { perguntas: v.perguntas, introducao: v.introducao } : { perguntas: v.perguntas };
  return withTenant(
    ctx,
    async (tx) => {
      if (!id) {
        await garantirQuestionarioPadrao(tx, ctx.tenantId);
        const [m] = await tx
          .insert(anamnesisTemplates)
          .values({ tenantId: ctx.tenantId, nome: v.nome, schema, finalidade: 'questionario' })
          .returning({ id: anamnesisTemplates.id });
        return m.id;
      }
      const [m] = idValido(id)
        ? await tx
            .update(anamnesisTemplates)
            .set({ nome: v.nome, schema, updatedAt: new Date() })
            .where(and(eq(anamnesisTemplates.id, id), DO_QUESTIONARIO, ATIVO))
            .returning({ id: anamnesisTemplates.id })
        : [];
      if (!m) throw new QuestionarioError({ geral: MSG_QUESTIONARIO.naoEncontrado });
      return m.id;
    },
    db,
  );
}

/**
 * US-520 "Arquivar" e RN-532: o modelo sai da lista e dos seletores; se era o do envio automático, o automático desliga no
 * **mesmo** `UPDATE` (o CHECK `anamnesis_templates_envio_auto_coerente` nunca vê o arquivado ligado; D23 do 18).
 */
export async function arquivarQuestionario(ctx: TenantContext, id: string, db: Db = getDb()): Promise<void> {
  soNutri(ctx);
  if (!idValido(id)) return;
  const agora = new Date();
  await withTenant(
    ctx,
    (tx) =>
      tx
        .update(anamnesisTemplates)
        .set({ arquivadoEm: agora, envioAuto: null, envioAutoDias: null, updatedAt: agora })
        .where(and(eq(anamnesisTemplates.id, id), DO_QUESTIONARIO, ATIVO)),
    db,
  );
}

/** A configuração do envio automático (no máximo um modelo por consultório), ou null se desligado. */
export async function envioAutomaticoAtual(ctx: TenantContext, db: Db = getDb()): Promise<EnvioAutomaticoAtual | null> {
  soNutri(ctx);
  const [m] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ id: anamnesisTemplates.id, nome: anamnesisTemplates.nome, quando: anamnesisTemplates.envioAuto, dias: anamnesisTemplates.envioAutoDias })
        .from(anamnesisTemplates)
        .where(and(DO_QUESTIONARIO, ATIVO, isNotNull(anamnesisTemplates.envioAuto))),
    db,
  );
  return m?.quando && m.dias ? { modeloId: m.id, nome: m.nome, quando: m.quando, dias: m.dias } : null;
}

/**
 * Plano 27, Tarefa 5 (RN-533): o modelo do envio automático com as perguntas, para o job `questionarios-automaticos`
 * (contexto `worker`, sem trava: a configuração que muda no meio da rodada vale na próxima), ou null se desligado.
 */
export async function modeloAutomaticoNaTransacao(tx: Tx): Promise<{ id: string; nome: string; schema: AnamnesisTemplateRow['schema']; quando: EnvioAutomatico; dias: number } | null> {
  const [m] = await tx
    .select({ id: anamnesisTemplates.id, nome: anamnesisTemplates.nome, schema: anamnesisTemplates.schema, quando: anamnesisTemplates.envioAuto, dias: anamnesisTemplates.envioAutoDias })
    .from(anamnesisTemplates)
    .where(and(DO_QUESTIONARIO, ATIVO, isNotNull(anamnesisTemplates.envioAuto)))
    .limit(1);
  return m?.quando && m.dias ? { id: m.id, nome: m.nome, schema: m.schema, quando: m.quando, dias: m.dias } : null;
}

type EntradaEnvioAutomatico = { ligado: boolean; modeloId?: string; quando?: string; dias?: number };

/** US-522: os campos do cartão, conferidos antes de qualquer gravação (nenhum CHECK chega ao Postgres; D23 do 18). */
function validarEnvioAutomatico(e: EntradaEnvioAutomatico): { modeloId: string; quando: EnvioAutomatico; dias: number } {
  const A = MSG_QUESTIONARIO.automatico;
  const erros: Record<string, string> = {};
  if (!e.modeloId) erros.modeloId = A.escolhaQuestionario;
  else if (!idValido(e.modeloId)) erros.modeloId = MSG_QUESTIONARIO.naoEncontrado;
  if (e.quando !== 'primeira' && e.quando !== 'todas') erros.quando = A.escolhaOpcao;
  if (!Number.isInteger(e.dias) || e.dias! < DIAS_ENVIO_AUTO.min || e.dias! > DIAS_ENVIO_AUTO.max) erros.dias = A.escolhaDias;
  if (Object.keys(erros).length) throw new QuestionarioError(erros);
  return { modeloId: e.modeloId!, quando: e.quando as EnvioAutomatico, dias: e.dias! };
}

/**
 * RN-532: liga (um modelo ativo de questionário deste consultório, `primeira`/`todas`, 1 a 7 dias) ou desliga o envio
 * automático. Ligar noutro modelo desliga o anterior na mesma transação, antes de gravar o novo (o índice único parcial
 * `anamnesis_templates_envio_auto_idx` nunca vê dois). Duas configurações ao mesmo tempo se enfileiram pela trava do
 * consultório (sem ela, a segunda daria 23505 no índice); o modelo escolhido é travado e conferido depois dela, então o
 * "Arquivar" que chegou antes vence ("Questionário não encontrado.").
 */
export async function configurarEnvioAutomatico(
  ctx: TenantContext,
  entrada: { ligado: boolean; modeloId?: string; quando?: 'primeira' | 'todas'; dias?: number },
  deps: { db?: Db } = {},
): Promise<void> {
  soNutri(ctx);
  const cfg = entrada.ligado ? validarEnvioAutomatico(entrada) : null;
  await withTenant(
    ctx,
    async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('questionario-envio-auto'), hashtext(${ctx.tenantId}))`);
      if (cfg) {
        // Planos e Cobrança (E1-03): ligar exige o recurso; desligar continua liberado (só encerra)
        const [assinatura] = await tx.select(COLUNAS_DA_ASSINATURA).from(tenants).where(eq(tenants.id, ctx.tenantId));
        exigirRecurso(assinatura, 'questionarios_pre_consulta');
        const [m] = await tx
          .select({ id: anamnesisTemplates.id })
          .from(anamnesisTemplates)
          .where(and(eq(anamnesisTemplates.id, cfg.modeloId), DO_QUESTIONARIO, ATIVO))
          .for('update');
        if (!m) throw new QuestionarioError({ modeloId: MSG_QUESTIONARIO.naoEncontrado });
      }
      const outros = cfg ? ne(anamnesisTemplates.id, cfg.modeloId) : undefined;
      await tx
        .update(anamnesisTemplates)
        .set({ envioAuto: null, envioAutoDias: null, updatedAt: new Date() })
        .where(and(DO_QUESTIONARIO, isNotNull(anamnesisTemplates.envioAuto), outros));
      if (cfg)
        await tx
          .update(anamnesisTemplates)
          .set({ envioAuto: cfg.quando, envioAutoDias: cfg.dias, updatedAt: new Date() })
          .where(and(eq(anamnesisTemplates.id, cfg.modeloId), DO_QUESTIONARIO, ATIVO));
    },
    deps.db ?? getDb(),
  );
}
