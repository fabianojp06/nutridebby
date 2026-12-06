import { and, asc, desc, eq, isNotNull, isNull, or } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { anamneses, anamnesisTemplates, iaGeracoesModelos, questionarioEnvios, type AnamneseRow, type AnamnesisTemplateRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { MSG_MODELO_IA } from '@/modules/plano-alimentar/constantes';
import { auditRead } from '@/modules/plataforma/audit';
import { MSG_ENVIO, MSG_QUESTIONARIO } from '@/modules/questionarios/constantes';
import { modeloPadrao } from './anamnese-padrao';
import { MSG_ANAMNESE, respostaParaCampo, validarModelo, validarRespostas, type Pergunta } from './anamnese-tipos';
import { carregarPacienteParaEscrita, idValido } from './base';
import { formatarData, hojeNoFuso } from './datas';

/** Erros por pergunta (id), por campo do modelo (`nome`, `pergunta_<n>`) ou `geral`. */
export class AnamneseError extends Error {
  override name = 'AnamneseError';
  constructor(readonly erros: Record<string, string>) {
    super('Anamnese inválida');
  }
}

/** `sugestaoIa`: modelo sugerido pela IA ainda não aprovado ("Sugestão da IA — revise", US-123); `aprovadoEm` em ISO. */
export type ModeloResumo = { id: string; nome: string; padrao: boolean; perguntas: number; sugestaoIa: boolean; aprovadoEm: string | null };

/** RN-125: usável com pacientes = feito pela nutricionista (sem origem IA) ou sugerido e já aprovado. */
const usavel = or(isNull(anamnesisTemplates.iaGeracaoId), isNotNull(anamnesisTemplates.aprovadoEm));
/**
 * Plano 27 (RN-520): toda leitura e escrita de modelo daqui é de anamnese — o modelo de questionário (mesma tabela) é do
 * módulo `questionarios` e nunca aparece no seletor, no editor nem no preenchimento da anamnese. Guarda de fonte em
 * `src/modules/questionarios/modelos.test.ts`.
 */
const DA_ANAMNESE = eq(anamnesisTemplates.finalidade, 'anamnese');

const resumo = (m: AnamnesisTemplateRow): ModeloResumo => ({
  id: m.id,
  nome: m.nome,
  padrao: m.padrao,
  perguntas: m.schema.perguntas.length,
  sugestaoIa: m.iaGeracaoId !== null && m.aprovadoEm === null,
  aprovadoEm: m.aprovadoEm?.toISOString() ?? null,
});

/**
 * Cria o "Anamnese geral" se o tenant nunca teve um padrão de anamnese. Corrida: o índice único parcial decide (um padrão
 * por tenant e finalidade desde o Plano 27: o padrão do questionário não o impede).
 */
export async function garantirModeloPadrao(tx: Tx, tenantId: string): Promise<void> {
  const m = modeloPadrao();
  await tx.insert(anamnesisTemplates).values({ tenantId, nome: m.nome, schema: m.schema, padrao: true, finalidade: 'anamnese' }).onConflictDoNothing();
}

/** Todos os modelos ativos (tela "Modelos de anamnese"), com a marca da sugestão da IA. */
export async function listarModelos(ctx: TenantContext, db: Db = getDb()): Promise<ModeloResumo[]> {
  return listar(ctx, false, db);
}

/** US-123 "Modelo não aprovado não é usado": as escolhas do prontuário (sugestão da IA só depois de aprovada). */
export async function listarModelosUsaveis(ctx: TenantContext, db: Db = getDb()): Promise<ModeloResumo[]> {
  return listar(ctx, true, db);
}

async function listar(ctx: TenantContext, soUsaveis: boolean, db: Db): Promise<ModeloResumo[]> {
  return withTenant(
    ctx,
    async (tx) => {
      await garantirModeloPadrao(tx, ctx.tenantId);
      const r = await tx
        .select()
        .from(anamnesisTemplates)
        .where(and(DA_ANAMNESE, isNull(anamnesisTemplates.arquivadoEm), soUsaveis ? usavel : undefined))
        .orderBy(desc(anamnesisTemplates.padrao), asc(anamnesisTemplates.nome));
      return r.map(resumo);
    },
    db,
  );
}

export async function buscarModelo(ctx: TenantContext, id: string, db: Db = getDb()): Promise<AnamnesisTemplateRow | null> {
  if (!idValido(id)) return null;
  const [m] = await withTenant(ctx, (tx) => tx.select().from(anamnesisTemplates).where(and(eq(anamnesisTemplates.id, id), DA_ANAMNESE, isNull(anamnesisTemplates.arquivadoEm))), db);
  return m ?? null;
}

/** US-123: o modelo para preencher a anamnese de um paciente — o sugerido pela IA ainda não aprovado fica de fora (404). */
export async function buscarModeloUsavel(ctx: TenantContext, id: string, db: Db = getDb()): Promise<AnamnesisTemplateRow | null> {
  if (!idValido(id)) return null;
  const [m] = await withTenant(ctx, (tx) => tx.select().from(anamnesisTemplates).where(and(eq(anamnesisTemplates.id, id), DA_ANAMNESE, isNull(anamnesisTemplates.arquivadoEm), usavel)), db);
  return m ?? null;
}

/**
 * US-123 (desvio 12): itens descartados do pacote de onde veio o modelo sugerido (a equipe lê a geração, staff_only).
 * Sem geração (modelo feito à mão) → 0.
 */
export async function itensDescartadosDoModelo(ctx: TenantContext, m: Pick<AnamnesisTemplateRow, 'iaGeracaoId'>, db: Db = getDb()): Promise<number> {
  if (!m.iaGeracaoId) return 0;
  const geracaoId = m.iaGeracaoId;
  const [g] = await withTenant(ctx, (tx) => tx.select({ n: iaGeracoesModelos.itensDescartados }).from(iaGeracoesModelos).where(eq(iaGeracoesModelos.id, geracaoId)), db);
  return g?.n ?? 0;
}

/** US-123 "Aprovar" (anamnese): quem aprovou é a usuária da sessão (gatilho app_modelo_ia_origem); modelo travado; já aprovado → nada muda. */
export async function aprovarModeloAnamnese(ctx: TenantContext, id: string, deps: { db?: Db; agora?: Date } = {}): Promise<void> {
  if (!idValido(id) || !ctx.actorUserId) throw new AnamneseError({ geral: MSG_ANAMNESE.modeloNaoEncontrado });
  const aprovadoPor = ctx.actorUserId;
  const agora = deps.agora ?? new Date();
  await withTenant(
    ctx,
    async (tx) => {
      const [m] = await tx
        .select({ origem: anamnesisTemplates.iaGeracaoId, aprovadoEm: anamnesisTemplates.aprovadoEm })
        .from(anamnesisTemplates)
        .where(and(eq(anamnesisTemplates.id, id), DA_ANAMNESE, isNull(anamnesisTemplates.arquivadoEm)))
        .for('update');
      if (!m?.origem) throw new AnamneseError({ geral: MSG_ANAMNESE.modeloNaoEncontrado });
      if (m.aprovadoEm) return;
      await tx.update(anamnesisTemplates).set({ aprovadoEm: agora, aprovadoPor, updatedAt: agora }).where(and(eq(anamnesisTemplates.id, id), DA_ANAMNESE));
    },
    deps.db ?? getDb(),
  );
}

/** Cria (`id` nulo) ou altera um modelo ativo de anamnese. Anamneses já preenchidas não mudam (snapshot). Abertura → recusada (RN-521). */
export async function salvarModelo(
  ctx: TenantContext,
  id: string | null,
  input: { nome: unknown; perguntas: unknown; introducao?: unknown },
  db: Db = getDb(),
): Promise<string> {
  const v = validarModelo(input, 'anamnese');
  if (!v.ok) throw new AnamneseError(v.erros);
  return withTenant(
    ctx,
    async (tx) => {
      if (!id) {
        const [m] = await tx
          .insert(anamnesisTemplates)
          .values({ tenantId: ctx.tenantId, nome: v.nome, schema: { perguntas: v.perguntas }, finalidade: 'anamnese' })
          .returning({ id: anamnesisTemplates.id });
        return m.id;
      }
      const [m] = idValido(id)
        ? await tx
            .update(anamnesisTemplates)
            .set({ nome: v.nome, schema: { perguntas: v.perguntas }, updatedAt: new Date() })
            .where(and(eq(anamnesisTemplates.id, id), DA_ANAMNESE, isNull(anamnesisTemplates.arquivadoEm)))
            .returning({ id: anamnesisTemplates.id })
        : [];
      if (!m) throw new AnamneseError({ geral: MSG_ANAMNESE.modeloNaoEncontrado });
      return m.id;
    },
    db,
  );
}

export async function arquivarModelo(ctx: TenantContext, id: string, db: Db = getDb()): Promise<void> {
  if (!idValido(id)) return;
  await withTenant(ctx, (tx) => tx.update(anamnesisTemplates).set({ arquivadoEm: new Date() }).where(and(eq(anamnesisTemplates.id, id), DA_ANAMNESE)), db);
}

/** US-012: valida as respostas contra o modelo atual e grava uma cópia dele (snapshot). Nenhum erro = nada salvo. */
export async function preencherAnamnese(
  ctx: TenantContext,
  tenant: { fuso: string },
  patientId: string,
  templateId: string,
  bruto: Record<string, unknown>,
  deps: { db?: Db; now?: Date } = {},
): Promise<string> {
  const now = deps.now ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const p = await carregarPacienteParaEscrita(tx, patientId);
      const [m] = idValido(templateId)
        ? await tx.select().from(anamnesisTemplates).where(and(eq(anamnesisTemplates.id, templateId), DA_ANAMNESE, isNull(anamnesisTemplates.arquivadoEm)))
        : [];
      if (!m) throw new AnamneseError({ geral: MSG_ANAMNESE.modeloNaoEncontrado });
      if (m.iaGeracaoId && !m.aprovadoEm) throw new AnamneseError({ geral: MSG_MODELO_IA.aprove }); // RN-125
      const v = validarRespostas(m.schema.perguntas, bruto);
      if (!v.ok) throw new AnamneseError(v.erros);
      const [a] = await tx
        .insert(anamneses)
        .values({
          tenantId: ctx.tenantId,
          patientId: p.id,
          templateId: m.id,
          templateSnapshot: { nome: m.nome, perguntas: m.schema.perguntas },
          respostas: v.respostas,
          data: hojeNoFuso(tenant.fuso, now),
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: anamneses.id });
      return a.id;
    },
    deps.db ?? getDb(),
  );
}

/** Corrige as respostas de uma anamnese — validadas contra o snapshot dela, nunca contra o modelo atual. */
export async function atualizarAnamnese(ctx: TenantContext, patientId: string, anamneseId: string, bruto: Record<string, unknown>, db: Db = getDb()): Promise<void> {
  await withTenant(
    ctx,
    async (tx) => {
      await carregarPacienteParaEscrita(tx, patientId);
      const [a] = idValido(anamneseId) ? await tx.select().from(anamneses).where(and(eq(anamneses.id, anamneseId), eq(anamneses.patientId, patientId))) : [];
      if (!a) throw new AnamneseError({ geral: 'Anamnese não encontrada.' });
      const v = validarRespostas(a.templateSnapshot.perguntas, bruto);
      if (!v.ok) throw new AnamneseError(v.erros);
      await tx.update(anamneses).set({ respostas: v.respostas, updatedAt: new Date() }).where(eq(anamneses.id, a.id));
    },
    db,
  );
}

/**
 * Plano 27 (RN-531): a origem da anamnese copiada de um questionário, lida pelo vínculo `questionario_envios.anamnese_id`
 * (nunca por uma coluna da anamnese): a nota SIC não some com a edição. Nulo na anamnese comum.
 */
export type OrigemQuestionario = { respondidoEm: Date } | null;

export async function listarAnamneses(
  ctx: TenantContext,
  patientId: string,
  db: Db = getDb(),
): Promise<{ id: string; data: string; nomeModelo: string; origemQuestionario: OrigemQuestionario }[]> {
  if (!idValido(patientId)) return [];
  return withTenant(
    ctx,
    async (tx) => {
      const r = await tx
        .select({ a: anamneses, respondidoEm: questionarioEnvios.respondidoEm })
        .from(anamneses)
        .leftJoin(questionarioEnvios, eq(questionarioEnvios.anamneseId, anamneses.id))
        .where(eq(anamneses.patientId, patientId))
        .orderBy(desc(anamneses.data), desc(anamneses.createdAt));
      if (r.length) await auditRead(tx, { entidade: 'anamnese', entidadeId: null, patientId });
      return r.map(({ a, respondidoEm }) => ({ id: a.id, data: a.data, nomeModelo: a.templateSnapshot.nome, origemQuestionario: respondidoEm ? { respondidoEm } : null }));
    },
    db,
  );
}

/**
 * Só as perguntas do snapshot, para ler o formulário ao salvar uma edição: o modelo não é dado do
 * paciente e não devolve nenhuma resposta, então não soma um "Visualizou" falso no histórico (US-007).
 */
export async function perguntasDaAnamnese(ctx: TenantContext, patientId: string, anamneseId: string, db: Db = getDb()): Promise<Pergunta[] | null> {
  if (!idValido(anamneseId) || !idValido(patientId)) return null;
  const [a] = await withTenant(
    ctx,
    (tx) => tx.select({ snapshot: anamneses.templateSnapshot }).from(anamneses).where(and(eq(anamneses.id, anamneseId), eq(anamneses.patientId, patientId))),
    db,
  );
  return a ? a.snapshot.perguntas : null;
}

export async function buscarAnamnese(
  ctx: TenantContext,
  patientId: string,
  anamneseId: string,
  db: Db = getDb(),
): Promise<(AnamneseRow & { origemQuestionario: OrigemQuestionario }) | null> {
  if (!idValido(anamneseId) || !idValido(patientId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [r] = await tx
        .select({ a: anamneses, respondidoEm: questionarioEnvios.respondidoEm })
        .from(anamneses)
        .leftJoin(questionarioEnvios, eq(questionarioEnvios.anamneseId, anamneses.id))
        .where(and(eq(anamneses.id, anamneseId), eq(anamneses.patientId, patientId)));
      if (!r) return null;
      await auditRead(tx, { entidade: 'anamnese', entidadeId: r.a.id, patientId });
      return { ...r.a, origemQuestionario: r.respondidoEm ? { respondidoEm: r.respondidoEm } : null };
    },
    db,
  );
}

/**
 * Plano 27 (spec §3, RN-531): só a nutricionista copia o questionário — conferido antes de abrir a transação (a recepção do
 * Plano 26 nem lê `questionario_envios`).
 */
function soNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('anamnese: só a sessão nutri');
}

/** O envio respondido deste paciente (RLS: do consultório da sessão), ou null; `FOR UPDATE` só ao salvar (depois do paciente). */
async function envioRespondido(tx: Tx, patientId: string, envioId: string, travar: boolean) {
  if (!idValido(envioId)) return null;
  const q = tx
    .select({
      id: questionarioEnvios.id,
      snapshot: questionarioEnvios.modeloSnapshot,
      respostas: questionarioEnvios.respostas,
      respondidoEm: questionarioEnvios.respondidoEm,
      anamneseId: questionarioEnvios.anamneseId,
    })
    .from(questionarioEnvios)
    .where(and(eq(questionarioEnvios.id, envioId), eq(questionarioEnvios.patientId, patientId), eq(questionarioEnvios.situacao, 'respondido')));
  const [e] = travar ? await q.for('update') : await q;
  return e && e.respostas && e.respondidoEm ? { ...e, respostas: e.respostas, respondidoEm: e.respondidoEm } : null;
}

/** A data da anamnese para a qual o envio já foi copiado ("Copiado para a anamnese de {data}"). */
async function dataDaAnamnese(tx: Tx, anamneseId: string): Promise<string> {
  const [a] = await tx.select({ data: anamneses.data }).from(anamneses).where(eq(anamneses.id, anamneseId));
  return a.data;
}

export type CopiaDoQuestionario =
  | {
      estado: 'aberto';
      envioId: string;
      /** O nome do snapshot do envio (só dentro da ficha; nunca no `<title>`, RN-551). */
      nome: string;
      perguntas: Pergunta[];
      /** As respostas do paciente como valores do formulário (`respostaParaCampo`). */
      inicial: Record<string, string | string[]>;
      respondidoEm: Date;
    }
  | { estado: 'copiado'; anamneseId: string; anamneseData: string };

/**
 * US-525 / RN-531 "Copiar para uma anamnese": o formulário da anamnese nova preenchido com as perguntas do snapshot e as
 * respostas do paciente. Devolve as respostas, então grava **um** `auditRead` do envio (entidade `questionario`, RN-530).
 * Já copiado → `copiado` com a anamnese (sem as respostas: sem trilha). Envio não respondido, de outro paciente ou
 * inexistente → null (a tela responde 404).
 */
export async function copiarDoQuestionario(ctx: TenantContext, patientId: string, envioId: string, db: Db = getDb()): Promise<CopiaDoQuestionario | null> {
  soNutri(ctx);
  if (!idValido(patientId)) return null;
  return withTenant(
    ctx,
    async (tx): Promise<CopiaDoQuestionario | null> => {
      const e = await envioRespondido(tx, patientId, envioId, false);
      if (!e) return null;
      if (e.anamneseId) return { estado: 'copiado', anamneseId: e.anamneseId, anamneseData: await dataDaAnamnese(tx, e.anamneseId) };
      await auditRead(tx, { entidade: 'questionario', entidadeId: e.id, patientId });
      const inicial = Object.fromEntries(e.snapshot.perguntas.map((p) => [p.id, respostaParaCampo(e.respostas[p.id])]));
      return { estado: 'aberto', envioId: e.id, nome: e.snapshot.nome, perguntas: e.snapshot.perguntas, inicial, respondidoEm: e.respondidoEm };
    },
    db,
  );
}

/**
 * Só as perguntas do snapshot do envio respondido, para ler o formulário da cópia ao salvar — sem resposta e sem
 * auditoria (como `perguntasDaAnamnese`). Não respondido, de outro paciente ou inexistente → null.
 */
export async function perguntasDoQuestionario(ctx: TenantContext, patientId: string, envioId: string, db: Db = getDb()): Promise<Pergunta[] | null> {
  soNutri(ctx);
  if (!idValido(envioId) || !idValido(patientId)) return null;
  const [e] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ snapshot: questionarioEnvios.modeloSnapshot })
        .from(questionarioEnvios)
        .where(and(eq(questionarioEnvios.id, envioId), eq(questionarioEnvios.patientId, patientId), eq(questionarioEnvios.situacao, 'respondido'))),
    db,
  );
  return e ? e.snapshot.perguntas : null;
}

/**
 * RN-531: salva a anamnese copiada do questionário. Trava o paciente (`carregarPacienteParaEscrita`, FOR UPDATE) e só
 * então relê o envio (`respondido`, sem `anamnese_id`; já copiado → "Copiado para a anamnese de {data}"): duas cópias ao
 * mesmo tempo se enfileiram na trava do paciente e a segunda vê o vínculo da primeira. Grava a anamnese com `template_id`
 * nulo, o snapshot do envio (o nome com " (questionário)") e as respostas do formulário (validadas pelo snapshot; as do
 * questionário ficam como o paciente enviou) e, **na mesma transação**, o vínculo por um `UPDATE … WHERE id = $envio`
 * **sem** o filtro `anamnese_id IS NULL`: se algo passasse pela releitura, o gatilho `questionario_envios_regras` recusaria
 * a segunda cópia com 42501 e desfaria a anamnese; com o filtro, o `UPDATE` pegaria 0 linhas e deixaria uma anamnese sem
 * vínculo e sem a nota SIC. Nenhum erro = nada salvo.
 */
export async function preencherAnamneseDoQuestionario(
  ctx: TenantContext,
  tenant: { fuso: string },
  patientId: string,
  envioId: string,
  bruto: Record<string, unknown>,
  deps: { db?: Db; now?: Date } = {},
): Promise<string> {
  soNutri(ctx);
  const now = deps.now ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const p = await carregarPacienteParaEscrita(tx, patientId);
      const e = await envioRespondido(tx, p.id, envioId, true);
      if (!e) throw new AnamneseError({ geral: MSG_QUESTIONARIO.naoEncontrado });
      if (e.anamneseId) throw new AnamneseError({ geral: MSG_ENVIO.respostas.copiado(formatarData(await dataDaAnamnese(tx, e.anamneseId))) });
      const v = validarRespostas(e.snapshot.perguntas, bruto);
      if (!v.ok) throw new AnamneseError(v.erros);
      const s = e.snapshot;
      const [a] = await tx
        .insert(anamneses)
        .values({
          tenantId: ctx.tenantId,
          patientId: p.id,
          templateId: null,
          templateSnapshot: { nome: `${s.nome}${MSG_ENVIO.copia.sufixoNome}`, ...(s.introducao ? { introducao: s.introducao } : {}), perguntas: s.perguntas },
          respostas: v.respostas,
          data: hojeNoFuso(tenant.fuso, now),
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: anamneses.id });
      // sem `anamnese_id IS NULL` de propósito (ver acima): a recusa vem do gatilho e desfaz tudo
      await tx.update(questionarioEnvios).set({ anamneseId: a.id, updatedAt: now }).where(eq(questionarioEnvios.id, e.id));
      return a.id;
    },
    deps.db ?? getDb(),
  );
}

/**
 * Plano 29 (RN-622, RN-627, TN-D49): `buscarModeloUsavel` na transação de quem chama — o pedido do formulário em branco
 * (sessão `nutri`) e a geração do PDF (`worker`) conferem o modelo na mesma transação em que gravam. Mesma regra (ativo
 * e, se sugerido pela IA, já aprovado, RN-125).
 */
export async function buscarModeloUsavelNaTransacao(tx: Tx, id: string): Promise<AnamnesisTemplateRow | null> {
  if (!idValido(id)) return null;
  const [m] = await tx.select().from(anamnesisTemplates).where(and(eq(anamnesisTemplates.id, id), DA_ANAMNESE, isNull(anamnesisTemplates.arquivadoEm), usavel));
  return m ?? null;
}
