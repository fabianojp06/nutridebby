import { and, asc, desc, eq, gt, inArray, notExists, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { getDb, type Db, type Tx } from '@/db/client';
import { anamneses, appointments, notifications, patients, questionarioEnvios, tenants, type AnamnesisTemplateRow, type PatientRow, type SituacaoEnvio, type SnapshotQuestionario, type ViaResposta } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { enqueueEmail } from '@/email/queue';
import { getEnv } from '@/env';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { dispararEnvio } from '@/modules/notificacoes/agendar';
import { primeiroNome } from '@/modules/notificacoes/mensagens';
import type { Resposta } from '@/modules/pacientes/anamnese-tipos';
import { carregarPacienteParaEscrita, idValido, PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { formatarData } from '@/modules/pacientes/datas';
import { auditRead } from '@/modules/plataforma/audit';
import { COLUNAS_DA_ASSINATURA, exigirRecurso } from '@/modules/planos/recursos';
import { DIAS_SEM_CONSULTA, impedimentoDoPaciente, MSG_ENVIO } from './constantes';
import { assinarLink, urlDoLinkQuestionario } from './link-token';
import { garantirQuestionarioPadrao, questionarioAtivoNaTransacao, questionariosAtivosNaTransacao } from './modelos';

/**
 * Plano 27, Tarefa 3 (US-521, RN-523 a RN-526, RN-530, RN-539, RN-559): o envio do questionário pré-consulta pela
 * nutricionista — pela ficha (Anamnese › Questionários) e pela consulta —, cancelar e reenviar, a lista e a abertura das
 * respostas (auditadas) e o bloco da consulta (sem auditoria: só situação e datas). Ordem de travas (QP-D33): paciente
 * (`carregarPacienteParaEscrita`, FOR UPDATE) → envio → consulta. Nenhum texto que sai do app leva o nome do modelo nem
 * as perguntas (CS-521, RN-551): o e-mail e o push são neutros.
 */

/** Erros por campo (`modeloId`, `appointmentId`) ou `geral` (situação do paciente, envio que não está mais aguardando). */
export class EnvioError extends Error {
  override name = 'EnvioError';
  constructor(readonly erros: Record<string, string>) {
    super('Envio de questionário inválido');
  }
}
/** Envio de outro paciente, de outro consultório ou inexistente (404 nas telas). */
export class EnvioNaoEncontradoError extends Error {
  override name = 'EnvioNaoEncontradoError';
  constructor() {
    super('Envio de questionário não encontrado');
  }
}

export type DepsEnvio = { db?: Db; now?: Date; boss?: PgBoss; appUrl?: string };
export type EntradaEnvio = { modeloId: unknown; appointmentId?: unknown };

/** Spec §3: só a nutricionista envia, cancela, reenvia e lê; conferido antes de abrir a transação. */
function soNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('questionarios: só a sessão nutri');
}

/** RN-523: só consulta `agendada`/`confirmada` (lista fechada: `cancelada`, `realizada`, `faltou` e a `solicitada` do Plano 23 ficam fora). */
const CONSULTA_ATIVA = inArray(appointments.status, ['agendada', 'confirmada']);
/** O predicado do índice `questionario_envios_um_por_consulta`: um envio `enviado` ou `respondido` por consulta. */
const OCUPA_A_CONSULTA = inArray(questionarioEnvios.situacao, ['enviado', 'respondido']);
const DIA_MS = 24 * 60 * 60 * 1000;

/** "dd/mm/aaaa" e "hh:mm" no fuso do consultório (RN-557). */
export function dataEHora(instante: Date, fuso: string): { data: string; hora: string } {
  const p = partesNoFuso(instante, fuso);
  return { data: formatarData(p.data), hora: p.hora };
}

/** O paciente travado para o envio (FOR UPDATE, QP-D33), com a situação e o e-mail conferidos (RN-523). */
async function pacienteParaEnviar(tx: Tx, patientId: string): Promise<PatientRow> {
  let p: PatientRow;
  try {
    p = await carregarPacienteParaEscrita(tx, patientId);
  } catch (e) {
    if (e instanceof PacienteBloqueadoError) throw new EnvioError({ geral: MSG_ENVIO.bloqueado });
    throw e;
  }
  const impedimento = impedimentoDoPaciente(p);
  if (impedimento) throw new EnvioError({ geral: impedimento });
  return p;
}

/** A consulta que serve para o envio: deste paciente, `agendada`/`confirmada`, futura e sem envio aberto ou respondido. */
async function consultaQueServe(tx: Tx, patientId: string, appointmentId: string, agora: Date): Promise<{ id: string; inicio: Date } | 'invalida' | 'ocupada'> {
  if (!idValido(appointmentId)) return 'invalida';
  // FOR KEY SHARE: a última trava da ordem (paciente → envio → consulta, QP-D33); a FK do INSERT pediria a mesma
  const [c] = await tx
    .select({ id: appointments.id, inicio: appointments.inicio })
    .from(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.patientId, patientId), CONSULTA_ATIVA, gt(appointments.inicio, agora)))
    .for('key share');
  if (!c) return 'invalida';
  const [ja] = await tx.select({ id: questionarioEnvios.id }).from(questionarioEnvios).where(and(eq(questionarioEnvios.appointmentId, c.id), OCUPA_A_CONSULTA)).limit(1);
  return ja ? 'ocupada' : c;
}

export type AvisoDoEnvio = {
  tenantId: string;
  paciente: Pick<PatientRow, 'id' | 'nome' | 'email' | 'userId'>;
  envioId: string;
  /** O `enviado_em` gravado (relógio do banco): a emissão do link. */
  emitidoEm: Date;
  consultaInicio: Date | null;
  expiraEm: Date;
  agora: Date;
  appUrl: string;
  boss?: PgBoss;
};

/**
 * RN-526: os avisos, na transação que cria o envio (o e-mail e o push só saem depois do COMMIT, pelas filas): o e-mail
 * `questionario_link` ao e-mail ATUAL do paciente, com o link assinado com ele (RN-527), e — só com conta no app — uma linha
 * `notifications` de push (`questionario_novo`, sem consulta). As regras do push valem (inscrição, horário silencioso,
 * paciente inativo). Neutros: nem o nome do modelo, nem as perguntas (CS-521). O envio automático (T5) usa o mesmo caminho.
 */
export async function avisarEnvio(tx: Tx, a: AvisoDoEnvio): Promise<void> {
  const [t] = await tx.select({ nome: tenants.nomeExibicao, fuso: tenants.fuso }).from(tenants).where(eq(tenants.id, a.tenantId));
  const token = assinarLink({ tenantId: a.tenantId, patientId: a.paciente.id, envioId: a.envioId, email: a.paciente.email, emitidoEm: a.emitidoEm });
  await enqueueEmail(
    {
      tipo: 'questionario_link',
      para: a.paciente.email,
      nome: primeiroNome(a.paciente.nome),
      consultorio: t.nome,
      consulta: a.consultaInicio ? dataEHora(a.consultaInicio, t.fuso) : null,
      validoAte: dataEHora(a.expiraEm, t.fuso),
      link: urlDoLinkQuestionario(a.appUrl, token),
    },
    { tenantId: a.tenantId, tx, boss: a.boss },
  );
  if (a.paciente.userId) {
    await tx.insert(notifications).values({ tenantId: a.tenantId, patientId: a.paciente.id, canal: 'push', tipo: 'questionario_novo', agendadaPara: a.agora });
    await dispararEnvio(tx, a.tenantId);
  }
}

/** A cópia do modelo que o paciente responde (US-521): nome, abertura (se houver) e perguntas. Também do envio automático. */
export function snapshotDoModelo(modelo: Pick<AnamnesisTemplateRow, 'nome' | 'schema'>): SnapshotQuestionario {
  return { nome: modelo.nome, ...(modelo.schema.introducao ? { introducao: modelo.schema.introducao } : {}), perguntas: modelo.schema.perguntas };
}

type Relogio = { agora: Date; appUrl: string; boss?: PgBoss };

/** O envio em si, com o paciente já travado e conferido (RN-523, RN-524), e os avisos (RN-526). */
async function enviarNaTransacao(tx: Tx, ctx: TenantContext, p: PatientRow, entrada: EntradaEnvio, d: Relogio): Promise<{ id: string }> {
  // Planos e Cobrança (E1-03): a defesa que vale, lida na mesma transação do envio (cobre enviar e reenviar)
  const [assinatura] = await tx.select(COLUNAS_DA_ASSINATURA).from(tenants).where(eq(tenants.id, ctx.tenantId));
  exigirRecurso(assinatura, 'questionarios_pre_consulta');
  const erros: Record<string, string> = {};
  // RN-520: só modelo ativo de questionário (o de anamnese, na mesma tabela, nunca)
  const modelo = await questionarioAtivoNaTransacao(tx, entrada.modeloId);
  if (!modelo) erros.modeloId = MSG_ENVIO.modeloNaoEncontrado;
  let consulta: { id: string; inicio: Date } | null = null;
  const pedida = entrada.appointmentId;
  if (pedida !== undefined && pedida !== null && pedida !== '') {
    const c = typeof pedida === 'string' ? await consultaQueServe(tx, p.id, pedida, d.agora) : 'invalida';
    if (c === 'invalida') erros.appointmentId = MSG_ENVIO.consultaInvalida;
    else if (c === 'ocupada') erros.appointmentId = MSG_ENVIO.consultaJaTem;
    else consulta = c;
  }
  if (!modelo || Object.keys(erros).length) throw new EnvioError(erros);
  const snapshot = snapshotDoModelo(modelo);
  // RN-524: com consulta, vence no início dela; sem, 14 dias depois. `enviado_em` vem do relógio do banco (gatilho)
  const expiraEm = consulta ? consulta.inicio : new Date(d.agora.getTime() + DIAS_SEM_CONSULTA * DIA_MS);
  const [e] = await tx
    .insert(questionarioEnvios)
    .values({ tenantId: ctx.tenantId, patientId: p.id, appointmentId: consulta?.id ?? null, modeloId: modelo.id, modeloSnapshot: snapshot, origem: 'nutri', enviadoPor: ctx.actorUserId, expiraEm })
    .returning({ id: questionarioEnvios.id, enviadoEm: questionarioEnvios.enviadoEm });
  await avisarEnvio(tx, { tenantId: ctx.tenantId, paciente: p, envioId: e.id, emitidoEm: e.enviadoEm, consultaInicio: consulta?.inicio ?? null, expiraEm, agora: d.agora, appUrl: d.appUrl, boss: d.boss });
  return { id: e.id };
}

/** 23505 do índice `questionario_envios_um_por_consulta` (corrida com o envio automático): "Esta consulta já tem questionário.". */
function consultaOcupadaNoIndice(e: unknown): boolean {
  const x = e as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
  return (x.code ?? x.cause?.code) === '23505' && (x.constraint ?? x.cause?.constraint) === 'questionario_envios_um_por_consulta';
}

async function comTransacao<T>(ctx: TenantContext, deps: DepsEnvio, fn: (tx: Tx, d: Relogio) => Promise<T>): Promise<T> {
  const d = { agora: deps.now ?? new Date(), appUrl: deps.appUrl ?? getEnv().APP_URL, boss: deps.boss };
  try {
    return await withTenant(ctx, (tx) => fn(tx, d), deps.db ?? getDb());
  } catch (e) {
    if (consultaOcupadaNoIndice(e)) throw new EnvioError({ appointmentId: MSG_ENVIO.consultaJaTem });
    throw e;
  }
}

/**
 * US-521 / RN-523: envia o questionário ao paciente `ativo` com e-mail, ligado (ou não) a uma consulta futura dele. Grava o
 * envio com o snapshot do modelo e, na mesma transação, os avisos (RN-526).
 */
export async function enviarQuestionario(ctx: TenantContext, patientId: string, entrada: EntradaEnvio, deps: DepsEnvio = {}): Promise<{ id: string }> {
  soNutri(ctx);
  return comTransacao(ctx, deps, async (tx, d) => enviarNaTransacao(tx, ctx, await pacienteParaEnviar(tx, patientId), entrada, d));
}

/** O envio deste paciente, travado (FOR UPDATE, depois do paciente — QP-D33); outro paciente ou inexistente → 404. */
async function envioTravado(tx: Tx, patientId: string, envioId: string) {
  if (!idValido(envioId)) throw new EnvioNaoEncontradoError();
  const [e] = await tx
    .select()
    .from(questionarioEnvios)
    .where(and(eq(questionarioEnvios.id, envioId), eq(questionarioEnvios.patientId, patientId)))
    .for('update');
  if (!e) throw new EnvioNaoEncontradoError();
  return e;
}

/**
 * RN-525 / RN-559: "Cancelar envio" — só de `enviado`. Trava o paciente (FOR UPDATE) e só então lê o envio: a resposta do
 * paciente trava o titular FOR KEY SHARE antes de gravar, então quem chega depois relê a situação nova ("Este envio já foi
 * respondido."). Paciente bloqueado ou anonimizado: os envios abertos já foram cancelados no bloqueio (RN-536).
 */
export async function cancelarEnvio(ctx: TenantContext, patientId: string, envioId: string, deps: DepsEnvio = {}): Promise<void> {
  soNutri(ctx);
  await comTransacao(ctx, deps, async (tx, d) => {
    try {
      await carregarPacienteParaEscrita(tx, patientId);
    } catch (e) {
      if (e instanceof PacienteBloqueadoError) throw new EnvioError({ geral: MSG_ENVIO.bloqueado });
      throw e;
    }
    const e = await envioTravado(tx, patientId, envioId);
    if (e.situacao === 'respondido') throw new EnvioError({ geral: MSG_ENVIO.jaRespondido });
    if (e.situacao !== 'enviado') throw new EnvioError({ geral: MSG_ENVIO.naoAberto });
    // `cancelado_em` vem do relógio do banco (gatilho); o valor mandado só satisfaz o tipo
    await tx
      .update(questionarioEnvios)
      .set({ situacao: 'cancelado', canceladoEm: d.agora, canceladoPor: ctx.actorUserId, canceladoMotivo: 'nutri', updatedAt: d.agora })
      .where(eq(questionarioEnvios.id, e.id));
  });
}

/**
 * RN-525: "Reenviar" (de `cancelado` ou `expirado`) = envio novo pela RN-523, com o mesmo modelo e a mesma consulta se ela
 * ainda servir (futura, ativa e sem outro envio); sem consulta que sirva, sem consulta. Nunca reabre o antigo.
 */
export async function reenviar(ctx: TenantContext, patientId: string, envioId: string, deps: DepsEnvio = {}): Promise<{ id: string; appointmentId: string | null }> {
  soNutri(ctx);
  return comTransacao(ctx, deps, async (tx, d) => {
    const p = await pacienteParaEnviar(tx, patientId);
    const antigo = await envioTravado(tx, p.id, envioId);
    if (antigo.situacao !== 'cancelado' && antigo.situacao !== 'expirado') throw new EnvioError({ geral: MSG_ENVIO.naoAberto });
    const consulta = antigo.appointmentId ? await consultaQueServe(tx, p.id, antigo.appointmentId, d.agora) : null;
    const appointmentId = consulta && typeof consulta === 'object' ? consulta.id : null;
    // a consulta do envio novo volta a quem chamou: o bloco da consulta leva à ficha quando o envio saiu sem ela
    const { id } = await enviarNaTransacao(tx, ctx, p, { modeloId: antigo.modeloId, appointmentId }, d);
    return { id, appointmentId };
  });
}

export type EnvioNaLista = {
  id: string;
  nomeModelo: string;
  origem: 'nutri' | 'automatico';
  situacao: SituacaoEnvio;
  consultaInicio: Date | null;
  enviadoEm: Date;
  expiraEm: Date;
  respondidoEm: Date | null;
};

/**
 * RN-530: a lista da aba Anamnese › Questionários, com o nome do modelo (como `listarAnamneses`): **um** `auditRead` de
 * lista (entidade `questionario`) quando há envios. Mais recente primeiro.
 */
export async function listarEnvios(ctx: TenantContext, patientId: string, deps: DepsEnvio = {}): Promise<EnvioNaLista[]> {
  soNutri(ctx);
  if (!idValido(patientId)) return [];
  return withTenant(
    ctx,
    async (tx) => {
      const r = await tx
        .select({
          id: questionarioEnvios.id,
          snapshot: questionarioEnvios.modeloSnapshot,
          origem: questionarioEnvios.origem,
          situacao: questionarioEnvios.situacao,
          consultaInicio: appointments.inicio,
          enviadoEm: questionarioEnvios.enviadoEm,
          expiraEm: questionarioEnvios.expiraEm,
          respondidoEm: questionarioEnvios.respondidoEm,
        })
        .from(questionarioEnvios)
        .leftJoin(appointments, eq(appointments.id, questionarioEnvios.appointmentId))
        .where(eq(questionarioEnvios.patientId, patientId))
        .orderBy(desc(questionarioEnvios.enviadoEm), desc(questionarioEnvios.createdAt));
      if (r.length) await auditRead(tx, { entidade: 'questionario', entidadeId: null, patientId });
      return r.map(({ snapshot, ...e }) => ({ ...e, nomeModelo: snapshot.nome }));
    },
    deps.db ?? getDb(),
  );
}

export type EnvioAberto = {
  id: string;
  situacao: SituacaoEnvio;
  origem: 'nutri' | 'automatico';
  snapshot: SnapshotQuestionario;
  respostas: Record<string, Resposta> | null;
  respondidoEm: Date | null;
  respondidoVia: ViaResposta | null;
  enviadoEm: Date;
  expiraEm: Date;
  canceladoEm: Date | null;
  consultaInicio: Date | null;
  /** RN-531 (T6): a anamnese para a qual as respostas foram copiadas, e a data dela. */
  anamneseId: string | null;
  anamneseData: string | null;
};

/** RN-530: abrir o envio (as respostas) grava **um** `auditRead` com o id do envio. Outro paciente ou inexistente → null. */
export async function abrirEnvio(ctx: TenantContext, patientId: string, envioId: string, deps: DepsEnvio = {}): Promise<EnvioAberto | null> {
  soNutri(ctx);
  if (!idValido(envioId) || !idValido(patientId)) return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [e] = await tx
        .select({
          id: questionarioEnvios.id,
          situacao: questionarioEnvios.situacao,
          origem: questionarioEnvios.origem,
          snapshot: questionarioEnvios.modeloSnapshot,
          respostas: questionarioEnvios.respostas,
          respondidoEm: questionarioEnvios.respondidoEm,
          respondidoVia: questionarioEnvios.respondidoVia,
          enviadoEm: questionarioEnvios.enviadoEm,
          expiraEm: questionarioEnvios.expiraEm,
          canceladoEm: questionarioEnvios.canceladoEm,
          consultaInicio: appointments.inicio,
          anamneseId: questionarioEnvios.anamneseId,
          anamneseData: anamneses.data,
        })
        .from(questionarioEnvios)
        .leftJoin(appointments, eq(appointments.id, questionarioEnvios.appointmentId))
        .leftJoin(anamneses, eq(anamneses.id, questionarioEnvios.anamneseId))
        .where(and(eq(questionarioEnvios.id, envioId), eq(questionarioEnvios.patientId, patientId)));
      if (!e) return null;
      await auditRead(tx, { entidade: 'questionario', entidadeId: e.id, patientId });
      return e;
    },
    deps.db ?? getDb(),
  );
}

export type OpcoesDeEnvio = {
  modelos: { id: string; nome: string; padrao: boolean }[];
  /** O modelo que vem selecionado: o padrão (RN-522) ou o primeiro; null sem modelo ativo. */
  selecionado: string | null;
  /** "Nenhum questionário ativo…" quando todos estão arquivados (§6.2). */
  aviso: string | null;
  consultas: { id: string; inicio: Date; rotulo: string }[];
  /** O motivo, em texto, para o formulário não aparecer (paciente arquivado, bloqueado ou anonimizado, sem e-mail). */
  impedimento: string | null;
};

/**
 * RN-522 / RN-539: o seletor do "Enviar questionário" (ficha e consulta). Garante o padrão antes de listar (o primeiro
 * envio não depende de abrir Configurações); as consultas futuras `agendada`/`confirmada` do paciente sem envio aberto ou
 * respondido, a mais próxima primeiro. Só nomes de modelo e datas: sem trilha.
 */
export async function opcoesDeEnvio(ctx: TenantContext, patientId: string, deps: DepsEnvio = {}): Promise<OpcoesDeEnvio> {
  soNutri(ctx);
  if (!idValido(patientId)) throw new PacienteNaoEncontradoError();
  const agora = deps.now ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const [p] = await tx.select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm, email: patients.email }).from(patients).where(eq(patients.id, patientId));
      if (!p) throw new PacienteNaoEncontradoError();
      await garantirQuestionarioPadrao(tx, ctx.tenantId);
      const modelos = await questionariosAtivosNaTransacao(tx);
      const [t] = await tx.select({ fuso: tenants.fuso }).from(tenants).where(eq(tenants.id, ctx.tenantId));
      const consultas = await tx
        .select({ id: appointments.id, inicio: appointments.inicio })
        .from(appointments)
        .where(
          and(
            eq(appointments.patientId, patientId),
            CONSULTA_ATIVA,
            gt(appointments.inicio, agora),
            notExists(tx.select({ x: sql`1` }).from(questionarioEnvios).where(and(eq(questionarioEnvios.appointmentId, appointments.id), OCUPA_A_CONSULTA))),
          ),
        )
        .orderBy(asc(appointments.inicio));
      return {
        modelos,
        selecionado: (modelos.find((m) => m.padrao) ?? modelos[0])?.id ?? null,
        aviso: modelos.length ? null : MSG_ENVIO.semModelos,
        consultas: consultas.map((c) => {
          const x = dataEHora(c.inicio, t.fuso);
          return { ...c, rotulo: MSG_ENVIO.dataHora(x.data, x.hora) };
        }),
        impedimento: impedimentoDoPaciente(p),
      };
    },
    deps.db ?? getDb(),
  );
}

export type BlocoDaConsulta = {
  consulta: { id: string; patientId: string; inicio: Date; status: string };
  /** O envio desta consulta (o aberto ou respondido; senão, o mais recente), sem conteúdo. */
  envio: { id: string; situacao: SituacaoEnvio; enviadoEm: Date; respondidoEm: Date | null } | null;
  /** RN-535: o envio respondido da consulta remarcada (a antiga), para "Respondido para a consulta de {data}". */
  daRemarcada: { id: string; consultaInicio: Date } | null;
  /** A consulta ainda pode receber questionário: `agendada`/`confirmada` e futura (RN-539). */
  consultaAberta: boolean;
  /** O formulário aparece: consulta futura `agendada`/`confirmada`, sem envio nem resposta da remarcada, paciente que pode receber. */
  podeEnviar: boolean;
  /**
   * "Reenviar" aparece: envio vencido ou cancelado, consulta ainda aberta (`consultaAberta`) e paciente que pode receber.
   * Na consulta passada, cancelada ou fora de `agendada`/`confirmada`, o reenvio sairia sem consulta e o bloco não o
   * mostraria: o envio novo é pela ficha (Anamnese › Questionários).
   */
  podeReenviar: boolean;
  /** O texto do paciente que não pode receber (arquivado, bloqueado, sem e-mail), ou null. */
  impedimento: string | null;
  /** Titular bloqueado ou anonimizado: os envios ficam só em leitura (sem "Cancelar envio"; US-521). */
  soLeitura: boolean;
};

/**
 * RN-539: o bloco "Questionário pré-consulta" da página da consulta — só situação e datas (nada do modelo nem das
 * respostas), **sem** `auditRead`. Na consulta nova de uma remarcação, o envio respondido da antiga (RN-535: o respondido
 * fica com a consulta antiga). Consulta de outro consultório ou inexistente → null.
 */
export async function questionarioDaConsulta(ctx: TenantContext, appointmentId: string, deps: DepsEnvio = {}): Promise<BlocoDaConsulta | null> {
  soNutri(ctx);
  if (!idValido(appointmentId)) return null;
  const agora = deps.now ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const [c] = await tx
        .select({ id: appointments.id, patientId: appointments.patientId, inicio: appointments.inicio, status: appointments.status, remarcadaDe: appointments.remarcadaDe })
        .from(appointments)
        .where(eq(appointments.id, appointmentId));
      if (!c) return null;
      const [p] = await tx.select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm, email: patients.email }).from(patients).where(eq(patients.id, c.patientId));
      const [envio] = await tx
        .select({ id: questionarioEnvios.id, situacao: questionarioEnvios.situacao, enviadoEm: questionarioEnvios.enviadoEm, respondidoEm: questionarioEnvios.respondidoEm })
        .from(questionarioEnvios)
        .where(eq(questionarioEnvios.appointmentId, c.id))
        // o aberto ou o respondido (no máximo um, pelo índice) antes dos cancelados e vencidos; depois, o mais recente
        .orderBy(sql`case when ${questionarioEnvios.situacao} in ('enviado', 'respondido') then 0 else 1 end`, desc(questionarioEnvios.enviadoEm))
        .limit(1);
      let daRemarcada: BlocoDaConsulta['daRemarcada'] = null;
      if (c.remarcadaDe && (!envio || (envio.situacao !== 'enviado' && envio.situacao !== 'respondido'))) {
        const [r] = await tx
          .select({ id: questionarioEnvios.id, consultaInicio: appointments.inicio })
          .from(questionarioEnvios)
          .innerJoin(appointments, eq(appointments.id, questionarioEnvios.appointmentId))
          .where(and(eq(questionarioEnvios.appointmentId, c.remarcadaDe), eq(questionarioEnvios.situacao, 'respondido')))
          .limit(1);
        daRemarcada = r ?? null;
      }
      const impedimento = p ? impedimentoDoPaciente(p) : MSG_ENVIO.bloqueado;
      const futuraAtiva = (c.status === 'agendada' || c.status === 'confirmada') && c.inicio.getTime() > agora.getTime();
      return {
        consulta: { id: c.id, patientId: c.patientId, inicio: c.inicio, status: c.status },
        envio: envio ?? null,
        daRemarcada,
        consultaAberta: futuraAtiva,
        // com envio cancelado ou vencido, o caminho é "Reenviar" (RN-539), não o formulário
        podeEnviar: futuraAtiva && !envio && !daRemarcada && impedimento === null,
        podeReenviar: futuraAtiva && !!envio && (envio.situacao === 'cancelado' || envio.situacao === 'expirado') && impedimento === null,
        impedimento,
        soLeitura: !p || p.status === 'bloqueado' || !!p.anonimizadoEm,
      };
    },
    deps.db ?? getDb(),
  );
}
