import { and, asc, desc, eq, or, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { appointments, patients, questionarioEnvios, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { acessoDoConsultorio } from '@/modules/assinatura/acesso';
import { validarRespostas, type Pergunta, type Resposta } from '@/modules/pacientes/anamnese-tipos';
import { idValido } from '@/modules/pacientes/base';
import { auditRead, recordAudit } from '@/modules/plataforma/audit';
import { ENVIO_VISIVEL, LIMITE_BYTES_RESPOSTAS, MSG_RESPOSTA } from './constantes';

/**
 * Plano 27 (US-523, US-524, RN-527 a RN-530, RN-538, RN-559): o que o paciente vê e responde dos próprios questionários —
 * no portal (sessão com conta) e, pela `link.ts`, na página do link do e-mail (sessão de paciente sem login). O canal sai
 * do contexto: com ator (`actorUserId`) é o app; sem ator, o link.
 *
 * Auditoria (RN-530): o card de Hoje, a contagem do botão da Jornada e a lista "Meus questionários" devolvem só id, datas
 * e situação — **sem** `auditRead`; abrir o formulário (`abrirParaResponder`, e a abertura pelo link) e "Suas respostas"
 * gravam um, com o id do envio. A resposta grava o `criar` de `questionario_resposta` (`recordAudit`), nos dois canais.
 */

export type QuestionarioAberto = { id: string; consultaInicio: Date | null; expiraEm: Date };

/** As funções do portal só rodam na sessão do paciente (com ou sem login), deste paciente. */
function doPaciente(ctx: TenantContext): string {
  if (ctx.role !== 'paciente' || !ctx.patientId) throw new Error('questionarios: só a sessão do paciente');
  return ctx.patientId;
}

/** A consulta do envio (o `exists` do `ENVIO_VISIVEL` confere a consulta; o join só traz o início). */
const daConsulta = and(eq(appointments.tenantId, questionarioEnvios.tenantId), eq(appointments.id, questionarioEnvios.appointmentId));

/** RN-524 / RN-538, na transação de quem chama (Hoje lê na de `faixaDeHoje`, P08-13): os abertos, o que vence primeiro antes. */
export async function questionariosAbertosNaTransacao(tx: Tx, patientId: string, agora: Date): Promise<QuestionarioAberto[]> {
  return tx
    .select({ id: questionarioEnvios.id, consultaInicio: appointments.inicio, expiraEm: questionarioEnvios.expiraEm })
    .from(questionarioEnvios)
    .leftJoin(appointments, daConsulta)
    .where(and(eq(questionarioEnvios.patientId, patientId), ENVIO_VISIVEL(agora)))
    .orderBy(asc(questionarioEnvios.expiraEm));
}

/**
 * RN-524 / RN-538: os envios abertos do paciente da sessão (`ENVIO_VISIVEL`), o que vence primeiro antes. Só id, a data da
 * consulta e o prazo — nunca o nome do modelo, as perguntas ou respostas —, então **sem** `auditRead` (RN-530: o card de
 * Hoje, a contagem da Jornada e a lista não gravam). Base do "No app" da ficha (RN-556: o mesmo filtro).
 */
export async function questionariosAbertosDoPaciente(ctx: TenantContext, deps: { db?: Db; agora?: Date } = {}): Promise<QuestionarioAberto[]> {
  const patientId = doPaciente(ctx);
  return withTenant(ctx, (tx) => questionariosAbertosNaTransacao(tx, patientId, deps.agora ?? new Date()), deps.db ?? getDb());
}

/** Um item de "Meus questionários" (RN-538): só id, datas e situação — o nome do modelo não aparece (RN-530). */
export type MeuQuestionario = { id: string; situacao: 'enviado' | 'respondido'; consultaInicio: Date | null; expiraEm: Date; respondidoEm: Date | null };

/** Abertos (`ENVIO_VISIVEL`) ou respondidos — expirado e cancelado não aparecem (RN-538). */
const VISIVEL_NA_LISTA = (agora: Date) => or(ENVIO_VISIVEL(agora), eq(questionarioEnvios.situacao, 'respondido'));

/**
 * `/p/questionarios` (RN-538): os abertos (o que vence primeiro antes) e depois os respondidos (o mais recente antes). Sem
 * `auditRead` (RN-530): nada além de id, datas e situação.
 */
export async function meusQuestionarios(ctx: TenantContext, deps: { db?: Db; agora?: Date } = {}): Promise<MeuQuestionario[]> {
  const patientId = doPaciente(ctx);
  const agora = deps.agora ?? new Date();
  const linhas = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({
          id: questionarioEnvios.id,
          situacao: questionarioEnvios.situacao,
          consultaInicio: appointments.inicio,
          expiraEm: questionarioEnvios.expiraEm,
          respondidoEm: questionarioEnvios.respondidoEm,
        })
        .from(questionarioEnvios)
        .leftJoin(appointments, daConsulta)
        .where(and(eq(questionarioEnvios.patientId, patientId), VISIVEL_NA_LISTA(agora)))
        .orderBy(sql`(${questionarioEnvios.situacao} = 'enviado') desc`, asc(questionarioEnvios.expiraEm), desc(questionarioEnvios.respondidoEm)),
    deps.db ?? getDb(),
  );
  return linhas.map((l) => ({ ...l, situacao: l.situacao === 'respondido' ? 'respondido' : 'enviado' }));
}

/** O botão "Meus questionários" da Jornada aparece só com algum envio visível (aberto ou respondido). Sem `auditRead`. */
export async function contarQuestionariosDoPaciente(ctx: TenantContext, deps: { db?: Db; agora?: Date } = {}): Promise<number> {
  const patientId = doPaciente(ctx);
  const [r] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(questionarioEnvios)
        .where(and(eq(questionarioEnvios.patientId, patientId), VISIVEL_NA_LISTA(deps.agora ?? new Date()))),
    deps.db ?? getDb(),
  );
  return r?.n ?? 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Abertura e resposta (app e link): a disponibilidade conferida sob a trava do titular (QP-D33, QP-D54)
// ---------------------------------------------------------------------------------------------------------------------

export type TitularDoEnvio = { id: string; email: string | null; status: string; anonimizadoEm: Date | null };
type EnvioLido = { id: string; situacao: string; snapshot: { nome: string; introducao?: string; perguntas: Pergunta[] }; consultaInicio: Date | null; expiraEm: Date; visivel: boolean };
export type EstadoDoEnvio = 'aberto' | 'respondido' | 'fechado' | 'invalido';

/**
 * QP-D33 / QP-D54 (molde `link-documento.ts`): trava o titular `FOR KEY SHARE` — a sessão de paciente tem `update` em
 * `patients`, então a linha é visível — e lê o consultório e o envio. `conferir` (o link: o MAC com o e-mail ATUAL, lido
 * aqui, sob a trava) roda antes de qualquer outra coisa. A situação:
 * - `invalido`: o titular não existe nesta sessão, o MAC não confere ou o envio não é dele (no app, vira 404);
 * - `respondido`: "Este questionário já foi respondido.";
 * - `fechado`: o envio não está aberto (`ENVIO_VISIVEL`: vencido, cancelado, expirado, consulta cancelada ou já começada),
 *   o titular não está `ativo` (arquivado, bloqueado) ou foi anonimizado, ou o consultório não está `ativa` (RN-527);
 * - `aberto`: pode responder.
 */
export async function envioDoTitularNaTransacao(
  tx: Tx,
  ids: { tenantId: string; patientId: string; envioId: string },
  agora: Date,
  conferir?: (titular: TitularDoEnvio) => boolean,
): Promise<{ estado: EstadoDoEnvio; envio: EnvioLido | null }> {
  const [titular] = await tx
    .select({ id: patients.id, email: patients.email, status: patients.status, anonimizadoEm: patients.anonimizadoEm })
    .from(patients)
    .where(eq(patients.id, ids.patientId))
    .for('key share');
  if (!titular || (conferir && !conferir(titular))) return { estado: 'invalido', envio: null };
  const [envio] = await tx
    .select({
      id: questionarioEnvios.id,
      situacao: questionarioEnvios.situacao,
      snapshot: questionarioEnvios.modeloSnapshot,
      consultaInicio: appointments.inicio,
      expiraEm: questionarioEnvios.expiraEm,
      visivel: sql<boolean>`${ENVIO_VISIVEL(agora)}`,
    })
    .from(questionarioEnvios)
    .leftJoin(appointments, daConsulta)
    .where(and(eq(questionarioEnvios.id, ids.envioId), eq(questionarioEnvios.patientId, ids.patientId)));
  if (!envio) return { estado: 'invalido', envio: null };
  if (envio.situacao === 'respondido') return { estado: 'respondido', envio };
  const [t] = await tx
    .select({ status: tenants.status, assinaturaEstado: tenants.assinaturaEstado, dadosEliminadosEm: tenants.dadosEliminadosEm })
    .from(tenants)
    .where(eq(tenants.id, ids.tenantId));
  // E2-05: o consultório fora de uso (só exportar, encerrada) fecha como o suspenso (RN-527)
  const disponivel = !!t && acessoDoConsultorio(t) === 'aberto' && titular.status === 'ativo' && !titular.anonimizadoEm && envio.visivel;
  return { estado: disponivel ? 'aberto' : 'fechado', envio };
}

/** O formulário do app (US-523): o nome do snapshot (h1, só para o titular, QP-D30), a abertura e as perguntas. */
export type FormularioDoQuestionario = { nome: string; introducao: string | null; perguntas: Pergunta[]; consultaInicio: Date | null; expiraEm: Date };
export type AberturaDoQuestionario = { estado: 'aberto'; formulario: FormularioDoQuestionario } | { estado: 'respondido' } | { estado: 'fechado' };

/**
 * `/p/questionarios/[envioId]` (US-523): o formulário do envio aberto, com `auditRead` (entidade `questionario`, id do
 * envio; RN-530). Respondido ou fechado → só o estado (a página mostra "Suas respostas" ou o texto da RN-527), sem leitura
 * gravada aqui. Envio de outro paciente ou inexistente → null (404).
 */
export async function abrirParaResponder(ctx: TenantContext, envioId: string, deps: { db?: Db; agora?: Date } = {}): Promise<AberturaDoQuestionario | null> {
  const patientId = doPaciente(ctx);
  if (!idValido(envioId)) return null;
  return withTenant(
    ctx,
    async (tx): Promise<AberturaDoQuestionario | null> => {
      const { estado, envio } = await envioDoTitularNaTransacao(tx, { tenantId: ctx.tenantId, patientId, envioId }, deps.agora ?? new Date());
      if (estado === 'invalido' || !envio) return null;
      if (estado === 'respondido' || estado === 'fechado') return { estado };
      await auditRead(tx, { entidade: 'questionario', entidadeId: envioId, patientId });
      return { estado, formulario: { nome: envio.snapshot.nome, introducao: envio.snapshot.introducao ?? null, perguntas: envio.snapshot.perguntas, consultaInicio: envio.consultaInicio, expiraEm: envio.expiraEm } };
    },
    deps.db ?? getDb(),
  );
}

export type RespostasDoPaciente = { nome: string; perguntas: Pergunta[]; respostas: Record<string, Resposta>; respondidoEm: Date; consultaInicio: Date | null };

/** "Suas respostas" (US-523): o envio respondido, em leitura, com `auditRead` (entidade `questionario`, id do envio; RN-530). */
export async function suasRespostas(ctx: TenantContext, envioId: string, deps: { db?: Db } = {}): Promise<RespostasDoPaciente | null> {
  const patientId = doPaciente(ctx);
  if (!idValido(envioId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [e] = await tx
        .select({ snapshot: questionarioEnvios.modeloSnapshot, respostas: questionarioEnvios.respostas, respondidoEm: questionarioEnvios.respondidoEm, consultaInicio: appointments.inicio })
        .from(questionarioEnvios)
        .leftJoin(appointments, daConsulta)
        .where(and(eq(questionarioEnvios.id, envioId), eq(questionarioEnvios.patientId, patientId), eq(questionarioEnvios.situacao, 'respondido')));
      if (!e || !e.respondidoEm) return null;
      await auditRead(tx, { entidade: 'questionario', entidadeId: envioId, patientId });
      return { nome: e.snapshot.nome, perguntas: e.snapshot.perguntas, respostas: e.respostas ?? {}, respondidoEm: e.respondidoEm, consultaInicio: e.consultaInicio };
    },
    deps.db ?? getDb(),
  );
}

export type ResultadoResposta = { ok: true } | { ok: false; erros: Record<string, string> } | { ok: false; estado: 'fechado' | 'respondido' | 'invalido' | 'limite' };

/**
 * O texto que o Postgres aceita em `jsonb`: sem U+0000 (22P05) e sem metade de par substituto (22P02) — os dois derrubariam
 * o `UPDATE` com um trecho da resposta no CONTEXT do log do Postgres (regra 3). Só strings; o resto a validação confere.
 */
const SUBSTITUTO_SOLTO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const limparTexto = (s: string) => s.replace(/\u0000/g, '').replace(SUBSTITUTO_SOLTO, '�');
function limparBruto(bruto: unknown): Record<string, unknown> {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return {};
  return Object.fromEntries(
    Object.entries(bruto as Record<string, unknown>).map(([k, v]) => [k, typeof v === 'string' ? limparTexto(v) : Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? limparTexto(x) : x)) : v]),
  );
}

/** O 42501 do gatilho `questionario_envios_regras` (corrida com o relógio do banco: `expira_em` passou entre a leitura e o `UPDATE`). */
function recusaDoGatilho(e: unknown): boolean {
  let x: unknown = e;
  for (let i = 0; x && typeof x === 'object' && i < 5; i++) {
    if ((x as { code?: unknown }).code === '42501') return true;
    x = (x as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * RN-529 (app e link; o canal sai do ctx — com ator, `app`; sem ator, `link`): numa transação, trava o titular
 * `FOR KEY SHARE` **antes** de tocar no envio (QP-D33: sem isso, resposta × bloqueio dava 40P01), relê o envio com
 * `ENVIO_VISIVEL`, o titular e o consultório (QP-D54), valida as respostas pelo snapshot (`validarRespostas`), confere o
 * tamanho (`LIMITE_BYTES_RESPOSTAS`, QP-D58) e grava pela sessão do paciente (`enviado → respondido`; o gatilho grava
 * `respondido_em` e confere o resto), com o `criar` de `questionario_resposta` na mesma transação (no link, ator nulo e IP).
 * Duas respostas ao mesmo tempo, ou resposta × cancelamento: quem trava primeiro ganha; a outra relê e recebe `fechado`
 * ("Este questionário não está mais aberto."). Erro de campo ou de estado: nada é gravado. `deps.conferirTitular` é o MAC
 * do link, conferido com o e-mail atual sob a trava (`link.ts`).
 */
export async function responderQuestionario(
  ctx: TenantContext,
  envioId: string,
  bruto: unknown,
  deps: { db?: Db; agora?: Date; conferirTitular?: (titular: TitularDoEnvio) => boolean } = {},
): Promise<ResultadoResposta> {
  const patientId = doPaciente(ctx);
  if (!idValido(envioId)) return { ok: false, estado: 'invalido' };
  const via = ctx.actorUserId ? 'app' : 'link';
  const valores = limparBruto(bruto);
  return withTenant(
    ctx,
    async (tx): Promise<ResultadoResposta> => {
      const { estado, envio } = await envioDoTitularNaTransacao(tx, { tenantId: ctx.tenantId, patientId, envioId }, deps.agora ?? new Date(), deps.conferirTitular);
      if (estado !== 'aberto' || !envio) return { ok: false, estado: estado === 'aberto' ? 'invalido' : estado };
      const v = validarRespostas(envio.snapshot.perguntas, valores);
      if (!v.ok) return { ok: false, erros: v.erros };
      if (Buffer.byteLength(JSON.stringify(v.respostas), 'utf8') > LIMITE_BYTES_RESPOSTAS) return { ok: false, erros: { geral: MSG_RESPOSTA.grande } };
      let gravou: boolean;
      try {
        // SAVEPOINT: o 42501 do gatilho (prazo vencido entre a leitura e o UPDATE, pelo relógio do banco) vira "fechado"
        gravou = await tx.transaction(async (sp) => {
          const r = await sp
            .update(questionarioEnvios)
            .set({ situacao: 'respondido', respostas: v.respostas, respondidoVia: via })
            .where(and(eq(questionarioEnvios.id, envioId), eq(questionarioEnvios.situacao, 'enviado')))
            .returning({ id: questionarioEnvios.id });
          return r.length === 1;
        });
      } catch (e) {
        if (!recusaDoGatilho(e)) throw e;
        gravou = false;
      }
      if (!gravou) return { ok: false, estado: 'fechado' };
      await recordAudit(tx, { acao: 'criar', entidade: 'questionario_resposta', entidadeId: envioId, patientId });
      return { ok: true };
    },
    deps.db ?? getDb(),
  );
}
