import { and, count, desc, eq, gte, inArray, ne, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { lembretesRotina, metasModelos, metasPaciente, metasRegistros, patients, type CategoriaMeta, type LembreteSugerido, type MetaPacienteRow, type SituacaoMeta } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { carregarPacienteParaEscrita, idValido, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { dataValida, formatarData, hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { auditRead } from '@/modules/plataforma/audit';
import { DIAS_FIM_MAX, DIAS_INICIO_MAX, diasDaMeta, LIMITE_METAS_ATIVAS, metaTerminada, MSG_METAS, type EstadoDoDia } from './constantes';
import { ModeloMetaError, validarModeloMeta } from './modelos';

/**
 * Plano 27, Tarefa 7b (US-528, RN-546, RN-548, RN-549): as metas do paciente pela equipe — atribuir (a partir de um modelo
 * ou do formulário), editar, encerrar, a seção Metas da aba Plano alimentar (7 dias e adesão de 30) e o detalhe (30 dias).
 * Sempre pela sessão `nutri`. Toda escrita trava o paciente (`carregarPacienteParaEscrita`, FOR UPDATE): serializa com o
 * registro do paciente (que trava o titular FOR KEY SHARE, QP-D33) e põe a contagem do limite de 8 sob a trava. A meta
 * terminada (QP-D55) é derivada na leitura. Leitura que devolve alguma meta grava UM `auditRead` (entidade `metas`, RN-548,
 * QP-D57). O título da meta nunca vai a log, URL nem mensagem de erro (RN-551): os erros levam só os textos da spec.
 */
const P = MSG_METAS.painel;
/** RN-548: a faixa do painel e a janela da adesão. */
export const DIAS_DA_FAIXA = 7;
export const DIAS_DA_ADESAO = 30;

/** Erros por campo do formulário (`titulo`, `comoFazer`, `categoria`, `inicio`, `fim`, `modeloId`) ou `geral`. */
export class MetaError extends Error {
  override name = 'MetaError';
  constructor(readonly erros: Record<string, string>) {
    super('Meta inválida');
  }
}

/** Meta de outro paciente, de outro consultório ou id inválido (→ 404 na tela). */
export class MetaNaoEncontradaError extends Error {
  override name = 'MetaNaoEncontradaError';
  constructor() {
    super('Meta não encontrada');
  }
}

export type DiaDaMeta = { dia: string; estado: EstadoDoDia };
export type MetaNaEquipe = {
  id: string;
  titulo: string;
  comoFazer: string | null;
  categoria: CategoriaMeta;
  lembreteSugerido: LembreteSugerido | null;
  inicio: string;
  fim: string | null;
  situacao: SituacaoMeta;
  encerradaEm: Date | null;
  /** QP-D55: `ativa` com `fim` antes de hoje ("Terminou em {data}"). */
  terminada: boolean;
  /** Algum registro do paciente (em qualquer dia): o início não muda mais (RN-546). */
  temRegistro: boolean;
  /** Os últimos dias até hoje, do mais antigo ao de hoje (7 na seção, 30 no detalhe). */
  dias: DiaDaMeta[];
  /** RN-548: os 30 últimos dias (até hoje). */
  adesao: { cumpriu: number; registrados: number };
  /** RN-549: o tipo do atalho "Criar lembrete de …" (o modelo sugere e o paciente não tem lembrete ligado desse tipo). */
  criarLembrete: LembreteSugerido | null;
};

export type MetasDoPaciente = {
  metas: MetaNaEquipe[];
  /** Paciente sem conta no app (`user_id` nulo): o aviso da §6.2. */
  semApp: boolean;
  /** QP-D55: as metas que contam no limite de 8 (`ativa` e não terminadas). */
  vigentes: number;
  hoje: string;
};

/** Entrada do formulário "Nova meta" e do "Editar" (os valores crus do FormData ou do teste). */
export type EntradaMeta = { modeloId?: unknown; titulo?: unknown; comoFazer?: unknown; categoria?: unknown; inicio?: unknown; fim?: unknown };
type Deps = { db?: Db; agora?: Date };

/** Spec §3: só a nutricionista dá, muda e lê as metas na ficha; conferido antes de abrir a transação. */
function soNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('metas: só a sessão nutri');
}

/** Título, "Como fazer" e categoria com as regras e os textos da US-527 (como no modelo; o lembrete não vem do formulário). */
function validarTexto(e: EntradaMeta, erros: Record<string, string>): { titulo: string; comoFazer: string | null; categoria: CategoriaMeta } | null {
  try {
    const v = validarModeloMeta({ titulo: e.titulo, comoFazer: e.comoFazer, categoria: e.categoria, lembreteSugerido: '' });
    return { titulo: v.titulo, comoFazer: v.comoFazer, categoria: v.categoria };
  } catch (x) {
    if (!(x instanceof ModeloMetaError)) throw x;
    Object.assign(erros, x.erros);
    return null;
  }
}

const dataOuNada = (v: unknown): string | null => (typeof v === 'string' && dataValida(v) ? v : null);

/** US-528 "Começa em": de hoje a hoje + 30 (o "hoje" no fuso do consultório). */
function validarInicio(v: unknown, hoje: string, erros: Record<string, string>): string | null {
  const limite = somarDias(hoje, DIAS_INICIO_MAX);
  const inicio = dataOuNada(v);
  if (!inicio || inicio < hoje || inicio > limite) {
    erros.inicio = P.erroInicio(formatarData(limite));
    return null;
  }
  return inicio;
}

/** US-528 "Termina em": vazio (sem fim) ou do início até início + 365 (o CHECK `metas_paciente_fim_faixa`). */
function validarFim(v: unknown, inicio: string | null, erros: Record<string, string>): string | null {
  if (v === undefined || v === null || v === '') return null;
  const fim = dataOuNada(v);
  if (!fim || (inicio && (fim < inicio || fim > somarDias(inicio, DIAS_FIM_MAX)))) erros.fim = P.erroFim;
  return fim;
}

/** QP-D55: as metas que contam no limite (`ativa` e não terminadas hoje), fora `exceto`; sob a trava do paciente. */
async function contarVigentes(tx: Tx, patientId: string, hoje: string, exceto?: string): Promise<number> {
  const [{ n }] = await tx
    .select({ n: count() })
    .from(metasPaciente)
    .where(
      and(
        eq(metasPaciente.patientId, patientId),
        eq(metasPaciente.situacao, 'ativa'),
        sql`(${metasPaciente.fim} is null or ${metasPaciente.fim} >= ${hoje})`,
        exceto ? ne(metasPaciente.id, exceto) : undefined,
      ),
    );
  return n;
}

/**
 * US-528, RN-546: dá uma meta ao paciente `ativo`. Com `modeloId`, os campos que não vierem (`undefined`) são os do modelo
 * (ativo, do consultório) e o `lembrete_sugerido` é sempre o dele; sem modelo, tudo vem do formulário e não há lembrete.
 * Datas (e os textos que vieram) conferidos antes de abrir a transação; sob a trava do paciente, o arquivado é recusado
 * (§6.2) e as vigentes são contadas (no máximo 8). `criado_por` é gravado pelo gatilho (`app_current_user()`).
 */
export async function atribuirMeta(ctx: TenantContext, patientId: string, entrada: EntradaMeta, tenant: { fuso: string }, deps: Deps = {}): Promise<{ id: string }> {
  soNutri(ctx);
  const hoje = hojeNoFuso(tenant.fuso, deps.agora ?? new Date());
  const erros: Record<string, string> = {};
  const modeloId = entrada.modeloId === undefined || entrada.modeloId === null || entrada.modeloId === '' ? null : entrada.modeloId;
  if (modeloId !== null && !idValido(modeloId)) erros.modeloId = MSG_METAS.modelos.naoEncontrado;
  // sem modelo, o texto todo agora; com modelo, só o que veio (o resto vem do modelo, já dentro das regras)
  const textoAgora = modeloId === null ? validarTexto(entrada, erros) : null;
  if (modeloId !== null) {
    const veio = Object.fromEntries((['titulo', 'comoFazer', 'categoria'] as const).filter((k) => entrada[k] !== undefined).map((k) => [k, entrada[k]]));
    if (Object.keys(veio).length) {
      const parcial: Record<string, string> = {};
      validarTexto({ titulo: 'Meta', categoria: 'outra', ...veio }, parcial);
      Object.assign(erros, parcial);
    }
  }
  const inicio = validarInicio(entrada.inicio, hoje, erros);
  const fim = validarFim(entrada.fim, inicio, erros);
  if (Object.keys(erros).length) throw new MetaError(erros);

  return withTenant(
    ctx,
    async (tx) => {
      const p = await carregarPacienteParaEscrita(tx, patientId);
      if (p.status !== 'ativo') throw new MetaError({ geral: P.arquivado });
      if ((await contarVigentes(tx, p.id, hoje)) >= LIMITE_METAS_ATIVAS) throw new MetaError({ geral: P.limite });
      let valores: { titulo: string; comoFazer: string | null; categoria: CategoriaMeta; lembreteSugerido: LembreteSugerido | null };
      if (modeloId !== null) {
        const [m] = await tx
          .select({ titulo: metasModelos.titulo, comoFazer: metasModelos.comoFazer, categoria: metasModelos.categoria, lembreteSugerido: metasModelos.lembreteSugerido })
          .from(metasModelos)
          .where(and(eq(metasModelos.id, modeloId as string), sql`${metasModelos.arquivadoEm} is null`));
        if (!m) throw new MetaError({ modeloId: MSG_METAS.modelos.naoEncontrado });
        const texto = validarTexto(
          { titulo: entrada.titulo ?? m.titulo, comoFazer: entrada.comoFazer === undefined ? (m.comoFazer ?? '') : entrada.comoFazer, categoria: entrada.categoria ?? m.categoria },
          erros,
        );
        if (!texto) throw new MetaError(erros);
        valores = { ...texto, lembreteSugerido: m.lembreteSugerido };
      } else {
        valores = { ...textoAgora!, lembreteSugerido: null };
      }
      const [nova] = await tx
        .insert(metasPaciente)
        .values({ tenantId: ctx.tenantId, patientId: p.id, modeloId: modeloId as string | null, ...valores, inicio: inicio!, fim, criadoPor: sql`app_current_user()` })
        .returning({ id: metasPaciente.id });
      return { id: nova.id };
    },
    deps.db ?? getDb(),
  );
}

/** A meta do paciente, na transação que já travou o paciente; de outro paciente ou inexistente → 404. */
async function metaDoPaciente(tx: Tx, patientId: string, metaId: string): Promise<MetaPacienteRow> {
  const [m] = await tx.select().from(metasPaciente).where(and(eq(metasPaciente.id, metaId), eq(metasPaciente.patientId, patientId)));
  if (!m) throw new MetaNaoEncontradaError();
  return m;
}

const temRegistro = async (tx: Tx, metaId: string) => (await tx.select({ id: metasRegistros.id }).from(metasRegistros).where(eq(metasRegistros.metaId, metaId)).limit(1)).length > 0;

/**
 * US-528, RN-546: muda título, "Como fazer", categoria e `fim` de uma meta `ativa` (também da terminada: estender o `fim`
 * a reativa — e então ela volta a contar no limite de 8). O `inicio` só muda sem registro (com registro, recusado aqui,
 * antes do UPDATE; o gatilho é a última defesa). Paciente bloqueado ou anonimizado: só leitura. Arquivado: pode.
 */
export async function editarMeta(ctx: TenantContext, patientId: string, metaId: string, entrada: EntradaMeta, tenant: { fuso: string }, deps: Deps = {}): Promise<void> {
  soNutri(ctx);
  if (!idValido(metaId)) throw new MetaNaoEncontradaError();
  const hoje = hojeNoFuso(tenant.fuso, deps.agora ?? new Date());
  const erros: Record<string, string> = {};
  const texto = validarTexto(entrada, erros);
  await withTenant(
    ctx,
    async (tx) => {
      const p = await carregarPacienteParaEscrita(tx, patientId);
      const m = await metaDoPaciente(tx, p.id, metaId);
      if (m.situacao !== 'ativa') throw new MetaError({ geral: MSG_METAS.portal.naoAtiva });
      let inicio: string | null = m.inicio;
      if (entrada.inicio !== undefined && entrada.inicio !== m.inicio) {
        if (await temRegistro(tx, m.id)) {
          erros.inicio = P.inicioFixo;
          inicio = null;
        } else inicio = validarInicio(entrada.inicio, hoje, erros);
      }
      const fim = validarFim(entrada.fim, inicio, erros);
      if (Object.keys(erros).length) throw new MetaError(erros);
      // reativar uma terminada (o fim de volta a hoje ou depois) é dar uma meta vigente de novo: conta no limite
      const vigenteDepois = fim === null || fim >= hoje;
      if (metaTerminada(m, hoje) && vigenteDepois && (await contarVigentes(tx, p.id, hoje, m.id)) >= LIMITE_METAS_ATIVAS) throw new MetaError({ geral: P.limite });
      await tx
        .update(metasPaciente)
        .set({ ...texto!, inicio: inicio!, fim, updatedAt: new Date() })
        .where(and(eq(metasPaciente.id, m.id), eq(metasPaciente.situacao, 'ativa')));
    },
    deps.db ?? getDb(),
  );
}

export type ComoEncerrar = 'alcancada' | 'encerrada';

/**
 * US-528 "Encerrar" (RN-546): `ativa` → `alcancada` ou `encerrada` (sem volta; `encerrada_em` vem do relógio do banco, pelo
 * gatilho). Trava o paciente: serializa com o registro do dia. Paciente arquivado pode encerrar (§6.2); bloqueado não.
 */
export async function encerrarMeta(ctx: TenantContext, patientId: string, metaId: string, como: unknown, deps: Deps = {}): Promise<void> {
  soNutri(ctx);
  if (como !== 'alcancada' && como !== 'encerrada') throw new MetaError({ geral: P.escolhaOpcao });
  if (!idValido(metaId)) throw new MetaNaoEncontradaError();
  await withTenant(
    ctx,
    async (tx) => {
      const p = await carregarPacienteParaEscrita(tx, patientId);
      const m = await metaDoPaciente(tx, p.id, metaId);
      if (m.situacao !== 'ativa') throw new MetaError({ geral: MSG_METAS.portal.naoAtiva });
      await tx.update(metasPaciente).set({ situacao: como, updatedAt: new Date() }).where(eq(metasPaciente.id, m.id));
    },
    deps.db ?? getDb(),
  );
}

const COLUNAS = {
  id: metasPaciente.id,
  titulo: metasPaciente.titulo,
  comoFazer: metasPaciente.comoFazer,
  categoria: metasPaciente.categoria,
  lembreteSugerido: metasPaciente.lembreteSugerido,
  inicio: metasPaciente.inicio,
  fim: metasPaciente.fim,
  situacao: metasPaciente.situacao,
  encerradaEm: metasPaciente.encerradaEm,
};
type LinhaDaMeta = { [K in keyof typeof COLUNAS]: MetaPacienteRow[K] };

/**
 * Os registros das metas `ids` nos `n` dias até hoje, o "já tem registro" de cada uma (em qualquer dia) e os tipos de
 * lembrete ligados do paciente (RN-549), para montar cada meta da tela.
 */
async function lerAcompanhamento(tx: Tx, patientId: string, ids: string[], desde: string) {
  const registros = await tx
    .select({ metaId: metasRegistros.metaId, dia: metasRegistros.dia, cumprida: metasRegistros.cumprida })
    .from(metasRegistros)
    .where(and(inArray(metasRegistros.metaId, ids), gte(metasRegistros.dia, desde)));
  const comRegistro = await tx.selectDistinct({ metaId: metasRegistros.metaId }).from(metasRegistros).where(inArray(metasRegistros.metaId, ids));
  const ligados = await tx
    .selectDistinct({ tipo: lembretesRotina.tipo })
    .from(lembretesRotina)
    .where(and(eq(lembretesRotina.patientId, patientId), eq(lembretesRotina.ligado, true)));
  const porMeta = new Map<string, Map<string, boolean>>();
  for (const r of registros) {
    if (!porMeta.has(r.metaId)) porMeta.set(r.metaId, new Map());
    porMeta.get(r.metaId)!.set(r.dia, r.cumprida);
  }
  return { porMeta, comRegistro: new Set(comRegistro.map((r) => r.metaId)), ligados: new Set<string>(ligados.map((l) => l.tipo)) };
}

function montar(l: LinhaDaMeta, hoje: string, n: number, a: Awaited<ReturnType<typeof lerAcompanhamento>>): MetaNaEquipe {
  const doDia = a.porMeta.get(l.id) ?? new Map<string, boolean>();
  const desde30 = somarDias(hoje, -(DIAS_DA_ADESAO - 1));
  const naJanela = [...doDia].filter(([dia]) => dia >= desde30 && dia <= hoje);
  return {
    ...l,
    terminada: metaTerminada(l, hoje),
    temRegistro: a.comRegistro.has(l.id),
    dias: diasDaMeta(hoje, n, l.inicio, doDia),
    adesao: { cumpriu: naJanela.filter(([, c]) => c).length, registrados: naJanela.length },
    criarLembrete: l.lembreteSugerido && !a.ligados.has(l.lembreteSugerido) ? l.lembreteSugerido : null,
  };
}

/**
 * RN-548: a seção Metas do painel — todas as metas do paciente (as mais novas primeiro), cada uma com os 7 últimos dias e
 * a adesão de 30. Grava **um** `auditRead` (entidade `metas`) quando devolve alguma meta, mesmo sem registro; sem meta,
 * nenhum (QP-D57).
 */
export async function metasDoPaciente(ctx: TenantContext, patientId: string, tenant: { fuso: string }, deps: Deps = {}): Promise<MetasDoPaciente> {
  soNutri(ctx);
  if (!idValido(patientId)) throw new PacienteNaoEncontradoError();
  const hoje = hojeNoFuso(tenant.fuso, deps.agora ?? new Date());
  return withTenant(
    ctx,
    async (tx) => {
      const [p] = await tx.select({ userId: patients.userId }).from(patients).where(eq(patients.id, patientId));
      if (!p) throw new PacienteNaoEncontradoError();
      const linhas = await tx.select(COLUNAS).from(metasPaciente).where(eq(metasPaciente.patientId, patientId)).orderBy(desc(metasPaciente.inicio), desc(metasPaciente.createdAt), desc(metasPaciente.id));
      if (!linhas.length) return { metas: [], semApp: p.userId === null, vigentes: 0, hoje };
      await auditRead(tx, { entidade: 'metas', entidadeId: null, patientId });
      const a = await lerAcompanhamento(tx, patientId, linhas.map((l) => l.id), somarDias(hoje, -(DIAS_DA_ADESAO - 1)));
      const metas = linhas.map((l) => montar(l, hoje, DIAS_DA_FAIXA, a));
      return { metas, semApp: p.userId === null, vigentes: metas.filter((m) => m.situacao === 'ativa' && !m.terminada).length, hoje };
    },
    deps.db ?? getDb(),
  );
}

/** RN-548: o detalhe de uma meta (os 30 últimos dias e a adesão), com **um** `auditRead` com o id. Outro paciente → null. */
export async function detalheDaMeta(ctx: TenantContext, patientId: string, metaId: string, tenant: { fuso: string }, deps: Deps = {}): Promise<MetaNaEquipe | null> {
  soNutri(ctx);
  if (!idValido(patientId) || !idValido(metaId)) return null;
  const hoje = hojeNoFuso(tenant.fuso, deps.agora ?? new Date());
  return withTenant(
    ctx,
    async (tx) => {
      const [l] = await tx.select(COLUNAS).from(metasPaciente).where(and(eq(metasPaciente.id, metaId), eq(metasPaciente.patientId, patientId)));
      if (!l) return null;
      await auditRead(tx, { entidade: 'metas', entidadeId: l.id, patientId });
      return montar(l, hoje, DIAS_DA_ADESAO, await lerAcompanhamento(tx, patientId, [l.id], somarDias(hoje, -(DIAS_DA_ADESAO - 1))));
    },
    deps.db ?? getDb(),
  );
}
