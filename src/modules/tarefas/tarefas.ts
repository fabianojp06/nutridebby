import { and, asc, count, desc, eq, isNotNull, isNull, lt, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, type Db, type Tx } from '@/db/client';
import { DbError } from '@/db/errors';
import { patients, tarefas, tenants, type TarefaRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { idValido } from '@/modules/pacientes/base';
import { dataValida, hojeNoFuso } from '@/modules/pacientes/datas';
import { auditRead, recordAudit } from '@/modules/plataforma/audit';
import { DETALHES_MAX, MSG_TAREFAS, POR_PAGINA, TITULO_MAX, type FiltroDeTarefas, type SituacaoDaTarefa } from './constantes';

export type { FiltroDeTarefas, SituacaoDaTarefa } from './constantes';

/**
 * Plano 29 (spec §4.2, RN-600 a RN-609, TN-D42, TN-D72): o módulo de tarefas. Só a sessão `nutri` (conferido antes de abrir a
 * transação); toda consulta por `withTenant`. Título e detalhes nunca vão para log nem para mensagem de erro (regra 3): os
 * erros levam só os textos de `MSG_TAREFAS`.
 *
 * Ordem de travas das escritas: **paciente (`FOR KEY SHARE`) → tarefa (`FOR UPDATE`)**. A anonimização trava o paciente
 * `FOR UPDATE` e depois apaga as tarefas dele; travar a tarefa antes e o paciente depois (o que o gatilho tarefas_regras
 * faz dentro do UPDATE) fecharia um ciclo com ela (40P01). Com o paciente travado primeiro, a escrita espera a anonimização
 * (ou o pedido de exclusão) terminar e lê a tarefa já apagada (ou o titular já bloqueado): "não encontrada".
 */

type Deps = { db?: Db; agora?: Date };
type CampoDaTarefa = 'titulo' | 'detalhes' | 'prazo' | 'paciente' | 'geral';
const M = MSG_TAREFAS;

export type TarefaNaLista = {
  id: string;
  titulo: string;
  /** 'AAAA-MM-DD' */
  prazo: string | null;
  situacao: SituacaoDaTarefa;
  /** Instante em ISO (a tela formata no fuso). */
  concluidaEm: string | null;
  paciente: { id: string; nome: string } | null;
};
export type TarefaNaTela = TarefaNaLista & { detalhes: string | null; criadaEm: string };
export type ItemDoInicio = { id: string; titulo: string; prazo: string | null; situacao: SituacaoDaTarefa; paciente?: string };
export type TarefasDoInicio = { atrasadas: number; hoje: number; itens: ItemDoInicio[] };

/** Erros por campo, sempre com os textos de `MSG_TAREFAS` — nunca com o que foi digitado. */
export class TarefaError extends Error {
  override name = 'TarefaError';
  constructor(readonly erros: Partial<Record<CampoDaTarefa, string>>) {
    super('Tarefas: dados recusados');
  }
}

/**
 * RN-600: só a sessão `nutri`. Antes de abrir a transação: numa sessão de paciente o `staff_only` devolveria vazio em
 * silêncio, e a recepção (Plano 26) não pode chegar ao banco por aqui.
 */
function exigirNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('tarefas: só a sessão nutri');
}

const naoEncontrada = () => new TarefaError({ geral: M.naoEncontrada });

/**
 * RN-604: tarefa visível = sem paciente, ou de paciente do próprio consultório que não está bloqueado nem anonimizado. Um
 * fragmento só, usado pelas listas, pelo contador, pelo Início, pela tela, pela seção da ficha e pelas escritas (TN-D72).
 */
const tarefaVisivel: SQL = sql`(${tarefas.patientId} is null or exists (
  select 1 from public.patients vp
   where vp.tenant_id = ${tarefas.tenantId} and vp.id = ${tarefas.patientId}
     and vp.status <> 'bloqueado' and vp.anonimizado_em is null))`;

/** Situação pelo prazo e pela conclusão, com "hoje" no fuso do consultório (RN-605). */
function situacaoDe(t: { prazo: string | null; concluidaEm: Date | null }, hoje: string): SituacaoDaTarefa {
  if (t.concluidaEm) return 'concluida';
  if (t.prazo !== null && t.prazo < hoje) return 'atrasada';
  if (t.prazo === hoje) return 'hoje';
  return 'aberta';
}

async function fusoDoTenant(tx: Tx, tenantId: string): Promise<string> {
  const [t] = await tx.select({ fuso: tenants.fuso }).from(tenants).where(eq(tenants.id, tenantId));
  if (!t) throw new Error('tarefas: consultório não encontrado');
  return t.fuso;
}

// ---------------------------------------------------------------------------------------------------------------------
// Validação (RN-601)

const caracteres = (s: string): number => [...s].length;
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

type Campos = { titulo: string; detalhes: string | null; prazo: string | null; patientId: string | null };

/**
 * O formulário da tarefa (Zod): título com os espaços normalizados, detalhes aparados, prazo no ano − 5 a ano + 5 de hoje.
 * Na edição, o prazo já gravado passa mesmo fora da faixa (tarefa antiga: mudar só o título não pede trocar o prazo).
 */
function esquema(hoje: string, prazoGravado: string | null) {
  const ano = Number(hoje.slice(0, 4));
  const prazoInvalido = M.prazoInvalido(ano - 5, ano + 5);
  return z.object({
    titulo: z
      .unknown()
      .transform((v) => texto(v).replace(/\s+/g, ' ').trim())
      .pipe(z.string().min(1, M.semTitulo).refine((s) => caracteres(s) <= TITULO_MAX, M.tituloLongo)),
    detalhes: z
      .unknown()
      // CRLF/CR → LF antes do limite (o navegador envia CRLF; a tela conta LF), como as notas
      .transform((v) => texto(v).replace(/\r\n?/g, '\n').trim())
      .pipe(z.string().refine((s) => caracteres(s) <= DETALHES_MAX, M.detalhesLongos))
      .transform((s) => s || null),
    prazo: z
      .unknown()
      .transform((v) => texto(v).trim())
      .pipe(z.string().refine((s) => !s || s === prazoGravado || (dataValida(s) && s >= `${ano - 5}-01-01` && s <= `${ano + 5}-12-31`), prazoInvalido))
      .transform((s) => s || null),
    paciente: z
      .unknown()
      .transform((v) => texto(v).trim())
      .pipe(z.string().refine((s) => !s || idValido(s), M.pacienteInvalido))
      .transform((s) => s || null),
  });
}

/** Todos os erros de uma vez, um por campo (o primeiro). */
function validar(input: Record<string, unknown>, hoje: string, prazoGravado: string | null = null): Campos {
  const r = esquema(hoje, prazoGravado).safeParse({ titulo: input.titulo, detalhes: input.detalhes, prazo: input.prazo, paciente: input.paciente });
  if (!r.success) {
    const erros: Partial<Record<CampoDaTarefa, string>> = {};
    for (const i of r.error.issues) {
      const campo = i.path[0] as CampoDaTarefa;
      erros[campo] ??= i.message;
    }
    throw new TarefaError(erros);
  }
  return { titulo: r.data.titulo, detalhes: r.data.detalhes, prazo: r.data.prazo, patientId: r.data.paciente };
}

/**
 * Defesa: um erro do banco que escapou das conferências do módulo (o Zod e as travas já recusam antes). 42501 do gatilho
 * tarefas_regras → paciente inválido (quando a escrita mexia no paciente) ou "não encontrada"; 23514 dos CHECKs → a
 * mensagem do campo. O erro já chega limpo do withTenant (DbError, sem os valores).
 */
function traduzir(e: unknown, mexeuNoPaciente: boolean): never {
  if (e instanceof DbError && e.code === '42501') throw mexeuNoPaciente ? new TarefaError({ paciente: M.pacienteInvalido }) : naoEncontrada();
  if (e instanceof DbError && e.code === '23514') {
    if (e.constraint === 'tarefas_titulo') throw new TarefaError({ titulo: M.tituloLongo });
    if (e.constraint === 'tarefas_detalhes') throw new TarefaError({ detalhes: M.detalhesLongos });
  }
  throw e;
}

// ---------------------------------------------------------------------------------------------------------------------
// Travas das escritas (TN-D72; ordem paciente → tarefa)

type Travas = Map<string, boolean>;

/** Paciente `FOR KEY SHARE` no próprio tenant (a RLS esconde o de outro); devolve se está visível (RN-604). Uma vez por id. */
async function travarPaciente(tx: Tx, travas: Travas, patientId: string): Promise<boolean> {
  const ja = travas.get(patientId);
  if (ja !== undefined) return ja;
  const [p] = await tx
    .select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm })
    .from(patients)
    .where(eq(patients.id, patientId))
    .for('key share');
  const visivel = !!p && p.status !== 'bloqueado' && !p.anonimizadoEm;
  travas.set(patientId, visivel);
  return visivel;
}

/**
 * A tarefa travada `FOR UPDATE` e visível, com o titular (e o paciente novo, se houver) travado **antes**. O `patient_id` é
 * lido sem trava para saber quem travar; se ele mudou entre a leitura e a trava da tarefa (outra edição no meio), o titular
 * novo é travado depois — a mesma ordem do próprio gatilho no UPDATE, numa janela que exige três escritas simultâneas.
 * Essa janela só fecha um ciclo (40P01) se uma terceira transação travar o titular novo `FOR UPDATE` **e depois** tocar em
 * `tarefas`. A anonimização não chega lá (o titular novo acabou de ser aceito como visível, e ela só pega quem está bloqueado
 * há anos), e o bloqueio do pedido de exclusão (`atenderPedidoExclusao`) não toca em `tarefas`: hoje a janela é
 * inalcançável. **Aviso à T5a:** se o bloqueio passar a tocar em `tarefas` (apagar, esconder), revisitar esta ordem.
 * Invisível, de outro tenant ou inexistente → "não encontrada".
 */
async function travarTarefa(tx: Tx, tenantId: string, id: string, travas: Travas, pacienteNovo: string | null = null): Promise<TarefaRow> {
  if (!idValido(id)) throw naoEncontrada();
  const doTenant = and(eq(tarefas.tenantId, tenantId), eq(tarefas.id, id));
  const [antes] = await tx.select({ patientId: tarefas.patientId }).from(tarefas).where(doTenant);
  if (!antes) throw naoEncontrada();
  if (antes.patientId) await travarPaciente(tx, travas, antes.patientId);
  if (pacienteNovo) await travarPaciente(tx, travas, pacienteNovo);
  const [t] = await tx.select().from(tarefas).where(and(doTenant, tarefaVisivel)).for('update');
  if (!t) throw naoEncontrada();
  if (t.patientId && !(await travarPaciente(tx, travas, t.patientId))) throw naoEncontrada();
  return t;
}

/** Escrita numa tarefa existente: papel, transação, travas e a tradução do erro do banco que escapar. */
async function alterarTarefa(
  ctx: TenantContext,
  id: string,
  deps: Deps,
  fn: (tx: Tx, travas: Travas) => Promise<void>,
  /** Lido depois da transação: só a troca de paciente traduz um 42501 em "Escolha um paciente ativo.". */
  mexeuNoPaciente: () => boolean = () => false,
): Promise<void> {
  exigirNutri(ctx);
  try {
    await withTenant(ctx, (tx) => fn(tx, new Map()), deps.db ?? getDb());
  } catch (e) {
    traduzir(e, mexeuNoPaciente());
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Escritas

/** US-600. `criada_por` e a conclusão vêm do gatilho; o paciente (se houver) é travado e conferido antes do INSERT. */
export async function criarTarefa(ctx: TenantContext, input: Record<string, unknown>, deps: Deps = {}): Promise<{ id: string }> {
  exigirNutri(ctx);
  const agora = deps.agora ?? new Date();
  let patientId: string | null = null;
  try {
    return await withTenant(
      ctx,
      async (tx) => {
        const c = validar(input ?? {}, hojeNoFuso(await fusoDoTenant(tx, ctx.tenantId), agora));
        patientId = c.patientId;
        if (c.patientId && !(await travarPaciente(tx, new Map(), c.patientId))) throw new TarefaError({ paciente: M.pacienteInvalido });
        const [t] = await tx
          .insert(tarefas)
          .values({
            tenantId: ctx.tenantId,
            patientId: c.patientId,
            titulo: c.titulo,
            detalhes: c.detalhes,
            prazo: c.prazo,
            criadaPor: ctx.actorUserId!,
            createdAt: agora,
            updatedAt: agora,
          })
          .returning({ id: tarefas.id });
        return { id: t.id };
      },
      deps.db ?? getDb(),
    );
  } catch (e) {
    traduzir(e, patientId !== null);
  }
}

/**
 * US-600/US-601. Título, detalhes, prazo e paciente. Quando o paciente muda e o antigo não é nulo, grava na mesma transação o
 * `alterar` no titular antigo (RN-604): o `audit_row_change` só leva o `patient_id` novo.
 */
export async function atualizarTarefa(ctx: TenantContext, id: string, input: Record<string, unknown>, deps: Deps = {}): Promise<void> {
  const agora = deps.agora ?? new Date();
  let mexeuNoPaciente = false;
  await alterarTarefa(
    ctx,
    id,
    deps,
    async (tx, travas) => {
      // o prazo gravado só serve de valor aceito na validação; a visibilidade e a trava vêm de travarTarefa logo abaixo
      const [gravada] = idValido(id)
        ? await tx.select({ prazo: tarefas.prazo }).from(tarefas).where(and(eq(tarefas.tenantId, ctx.tenantId), eq(tarefas.id, id)))
        : [];
      const c = validar(input ?? {}, hojeNoFuso(await fusoDoTenant(tx, ctx.tenantId), agora), gravada?.prazo ?? null);
      const t = await travarTarefa(tx, ctx.tenantId, id, travas, c.patientId);
      mexeuNoPaciente = c.patientId !== t.patientId;
      if (c.patientId && mexeuNoPaciente && !(await travarPaciente(tx, travas, c.patientId))) {
        throw new TarefaError({ paciente: M.pacienteInvalido });
      }
      await tx
        .update(tarefas)
        .set({ titulo: c.titulo, detalhes: c.detalhes, prazo: c.prazo, patientId: c.patientId, updatedAt: agora })
        .where(eq(tarefas.id, t.id));
      if (mexeuNoPaciente && t.patientId) {
        await recordAudit(tx, { acao: 'alterar', entidade: 'tarefas', entidadeId: t.id, patientId: t.patientId });
      }
    },
    () => mexeuNoPaciente,
  );
}

/** RN-602: a data e a autoria vêm do gatilho (relógio do banco, usuária da sessão). Concluir a já concluída não muda nada. */
export async function concluirTarefa(ctx: TenantContext, id: string, deps: Deps = {}): Promise<void> {
  const agora = deps.agora ?? new Date();
  await alterarTarefa(ctx, id, deps, async (tx, travas) => {
    const t = await travarTarefa(tx, ctx.tenantId, id, travas);
    if (t.concluidaEm) return;
    await tx.update(tarefas).set({ concluidaEm: agora, concluidaPor: ctx.actorUserId!, updatedAt: agora }).where(eq(tarefas.id, t.id));
  });
}

/** RN-602: reabrir anula a data e a autoria. Reabrir a aberta não muda nada. */
export async function reabrirTarefa(ctx: TenantContext, id: string, deps: Deps = {}): Promise<void> {
  const agora = deps.agora ?? new Date();
  await alterarTarefa(ctx, id, deps, async (tx, travas) => {
    const t = await travarTarefa(tx, ctx.tenantId, id, travas);
    if (!t.concluidaEm) return;
    await tx.update(tarefas).set({ concluidaEm: null, concluidaPor: null, updatedAt: agora }).where(eq(tarefas.id, t.id));
  });
}

/** RN-603: sem lixeira. O `excluir` (com o paciente, quando há) vem do gatilho de auditoria. */
export async function excluirTarefa(ctx: TenantContext, id: string, deps: Deps = {}): Promise<void> {
  await alterarTarefa(ctx, id, deps, async (tx, travas) => {
    const t = await travarTarefa(tx, ctx.tenantId, id, travas);
    await tx.delete(tarefas).where(eq(tarefas.id, t.id));
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Leituras (RN-605 a RN-609). Listas, contador, Início e seção da ficha não chamam auditRead (RN-607).

const ordemAbertas = [sql`${tarefas.prazo} asc nulls last`, asc(tarefas.createdAt), asc(tarefas.id)];

function filtroDe(filtro: FiltroDeTarefas, hoje: string): { onde: SQL; ordem: SQL[] } {
  const aberta = isNull(tarefas.concluidaEm);
  switch (filtro) {
    case 'hoje':
      return { onde: and(aberta, eq(tarefas.prazo, hoje))!, ordem: [asc(tarefas.createdAt), asc(tarefas.id)] };
    case 'atrasadas':
      return { onde: and(aberta, lt(tarefas.prazo, hoje))!, ordem: ordemAbertas };
    case 'concluidas':
      return { onde: isNotNull(tarefas.concluidaEm), ordem: [desc(tarefas.concluidaEm), desc(tarefas.id)] };
    case 'abertas':
      return { onde: aberta, ordem: ordemAbertas };
  }
}

const colunasDaLista = {
  id: tarefas.id,
  titulo: tarefas.titulo,
  prazo: tarefas.prazo,
  concluidaEm: tarefas.concluidaEm,
  pacienteId: patients.id,
  pacienteNome: patients.nome,
};
type LinhaDaLista = { id: string; titulo: string; prazo: string | null; concluidaEm: Date | null; pacienteId: string | null; pacienteNome: string | null };

const naLista = (l: LinhaDaLista, hoje: string): TarefaNaLista => ({
  id: l.id,
  titulo: l.titulo,
  prazo: l.prazo,
  situacao: situacaoDe(l, hoje),
  concluidaEm: l.concluidaEm?.toISOString() ?? null,
  paciente: l.pacienteId && l.pacienteNome !== null ? { id: l.pacienteId, nome: l.pacienteNome } : null,
});

/** O paciente da tarefa (nome de registro, como a agenda) — a visibilidade já veio de `tarefaVisivel`. */
const comPaciente = and(eq(patients.tenantId, tarefas.tenantId), eq(patients.id, tarefas.patientId));

/** Paciente visível do consultório para o filtro `?paciente=` (outro tenant, bloqueado, anonimizado, id inválido → null). */
async function pacienteDoFiltro(tx: Tx, pacienteId: string | undefined): Promise<{ id: string; nome: string } | null> {
  if (!pacienteId || !idValido(pacienteId)) return null;
  const [p] = await tx
    .select({ id: patients.id, nome: patients.nome })
    .from(patients)
    .where(and(eq(patients.id, pacienteId), sql`${patients.status} <> 'bloqueado'`, isNull(patients.anonimizadoEm)));
  return p ?? null;
}

/** RN-605: filtros, 50 por página (página fora da faixa vai para a mais próxima) e o filtro por paciente. */
export async function listarTarefas(
  ctx: TenantContext,
  o: { filtro: FiltroDeTarefas; pacienteId?: string; pagina: number },
  deps: Deps = {},
): Promise<{ itens: TarefaNaLista[]; total: number; pagina: number; totalPaginas: number; paciente: { id: string; nome: string } | null }> {
  exigirNutri(ctx);
  const agora = deps.agora ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const hoje = hojeNoFuso(await fusoDoTenant(tx, ctx.tenantId), agora);
      const paciente = await pacienteDoFiltro(tx, o.pacienteId);
      const { onde, ordem } = filtroDe(o.filtro, hoje);
      const where = and(eq(tarefas.tenantId, ctx.tenantId), onde, tarefaVisivel, paciente ? eq(tarefas.patientId, paciente.id) : undefined);
      const [{ n }] = await tx.select({ n: count() }).from(tarefas).where(where);
      const totalPaginas = Math.max(1, Math.ceil(n / POR_PAGINA));
      const pagina = Math.min(Math.max(1, Math.trunc(Number.isFinite(o.pagina) ? o.pagina : 1)), totalPaginas);
      const linhas = n
        ? await tx
            .select(colunasDaLista)
            .from(tarefas)
            .leftJoin(patients, comPaciente)
            .where(where)
            .orderBy(...ordem)
            .limit(POR_PAGINA)
            .offset((pagina - 1) * POR_PAGINA)
        : [];
      return { itens: linhas.map((l) => naLista(l, hoje)), total: n, pagina, totalPaginas, paciente };
    },
    deps.db ?? getDb(),
  );
}

/** Abertas com prazo até hoje (atrasadas + para hoje), visíveis — o número do menu (RN-606). */
const doDia = (hoje: string) => and(isNull(tarefas.concluidaEm), lte(tarefas.prazo, hoje), tarefaVisivel);

/** RN-606: um `count` na transação; o layout só chama na sessão `nutri` e com o DPA aceito (RN-600). */
export async function contarTarefasDoDia(ctx: TenantContext, deps: Deps = {}): Promise<number> {
  exigirNutri(ctx);
  const agora = deps.agora ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const hoje = hojeNoFuso(await fusoDoTenant(tx, ctx.tenantId), agora);
      const [{ n }] = await tx.select({ n: count() }).from(tarefas).where(and(eq(tarefas.tenantId, ctx.tenantId), doDia(hoje)));
      return n;
    },
    deps.db ?? getDb(),
  );
}

/** RN-609: só as duas contagens do Início (atrasadas e de hoje), sem ler título nem nome de paciente. Sem auditRead. */
export async function contagemDeTarefasDoInicioNaTransacao(tx: Tx, fuso: string, agora: Date): Promise<{ atrasadas: number; hoje: number }> {
  const hoje = hojeNoFuso(fuso, agora);
  const tenant = sql`${tarefas.tenantId} = app_current_tenant()`;
  const [contagem] = await tx
    .select({
      atrasadas: sql<number>`count(*) filter (where ${tarefas.prazo} < ${hoje})`.mapWith(Number),
      hoje: sql<number>`count(*) filter (where ${tarefas.prazo} = ${hoje})`.mapWith(Number),
    })
    .from(tarefas)
    .where(and(tenant, isNull(tarefas.concluidaEm), tarefaVisivel));
  return { atrasadas: contagem?.atrasadas ?? 0, hoje: contagem?.hoje ?? 0 };
}

/**
 * RN-609 (contrato do Plano 28, RN-585 dele): sobre o `tx` do chamador (o `lerInicio` do 28). Contagens de atrasadas e de
 * hoje e até 5 abertas na ordem de "Abertas" (as do dia primeiro), com o nome do paciente quando há. Sem auditRead.
 */
export async function tarefasDoInicioNaTransacao(tx: Tx, fuso: string, agora: Date): Promise<TarefasDoInicio> {
  const hoje = hojeNoFuso(fuso, agora);
  const tenant = sql`${tarefas.tenantId} = app_current_tenant()`;
  const abertaVisivel = and(tenant, isNull(tarefas.concluidaEm), tarefaVisivel);
  const contagem = await contagemDeTarefasDoInicioNaTransacao(tx, fuso, agora);
  const linhas = await tx
    .select(colunasDaLista)
    .from(tarefas)
    .leftJoin(patients, comPaciente)
    .where(abertaVisivel)
    .orderBy(...ordemAbertas)
    .limit(5);
  return {
    ...contagem,
    itens: linhas.map((l) => ({
      id: l.id,
      titulo: l.titulo,
      prazo: l.prazo,
      situacao: situacaoDe(l, hoje),
      ...(l.pacienteNome !== null ? { paciente: l.pacienteNome } : {}),
    })),
  };
}

/** RN-609: a versão com o contexto abre o `withTenant` e chama a variante na transação (TN-D75). */
export async function tarefasDoInicio(ctx: TenantContext, deps: Deps = {}): Promise<TarefasDoInicio> {
  exigirNutri(ctx);
  const agora = deps.agora ?? new Date();
  return withTenant(ctx, async (tx) => tarefasDoInicioNaTransacao(tx, await fusoDoTenant(tx, ctx.tenantId), agora), deps.db ?? getDb());
}

/**
 * RN-607 / TN-D42: a tela de uma tarefa. Com paciente, `auditRead` (entidade `tarefas`) na mesma transação — "Detalhes" é
 * texto livre e pode ter saúde. Invisível, de outro tenant, inexistente ou id inválido → null (a tela mostra "Tarefa não
 * encontrada.").
 */
export async function abrirTarefa(ctx: TenantContext, id: string, deps: Deps = {}): Promise<TarefaNaTela | null> {
  exigirNutri(ctx);
  if (!idValido(id)) return null;
  const agora = deps.agora ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const hoje = hojeNoFuso(await fusoDoTenant(tx, ctx.tenantId), agora);
      const [l] = await tx
        .select({ ...colunasDaLista, detalhes: tarefas.detalhes, createdAt: tarefas.createdAt })
        .from(tarefas)
        .leftJoin(patients, comPaciente)
        .where(and(eq(tarefas.tenantId, ctx.tenantId), eq(tarefas.id, id), tarefaVisivel));
      if (!l) return null;
      if (l.pacienteId) await auditRead(tx, { entidade: 'tarefas', entidadeId: l.id, patientId: l.pacienteId });
      return { ...naLista(l, hoje), detalhes: l.detalhes, criadaEm: l.createdAt.toISOString() };
    },
    deps.db ?? getDb(),
  );
}

export type PacienteParaTarefa = { id: string; nome: string };

/**
 * O seletor "Paciente (opcional)" da tarefa (spec §7, US-601): **todos** os pacientes ativos e arquivados, sem teto (como o
 * seletor de "Nova consulta"; a lista de pacientes tem o teto `LIMITE_LISTA`), sem bloqueados nem anonimizados, pelo nome de
 * registro (o mesmo da lista de tarefas). Sem auditRead, como a lista de pacientes (só id e nome).
 */
export async function pacientesParaTarefa(ctx: TenantContext, deps: Deps = {}): Promise<PacienteParaTarefa[]> {
  exigirNutri(ctx);
  return withTenant(
    ctx,
    (tx) =>
      tx
        .select({ id: patients.id, nome: patients.nome })
        .from(patients)
        .where(and(eq(patients.tenantId, ctx.tenantId), sql`${patients.status} in ('ativo', 'arquivado')`, isNull(patients.anonimizadoEm)))
        .orderBy(sql`unaccent(lower(${patients.nome}))`, asc(patients.id)),
    deps.db ?? getDb(),
  );
}

const ROTULO_DA_SITUACAO: Record<Exclude<SituacaoDaTarefa, 'concluida'>, string> = {
  atrasada: M.selos.atrasada,
  hoje: M.selos.hoje,
  aberta: M.selos.aberta,
};

/**
 * Seção "Tarefas" da ficha (RN-608, T5): abertas e visíveis do paciente, até 3 na ordem de "Abertas"; `data` = prazo ou o
 * dia da criação no fuso; `situacao` = "Atrasada" / "Para hoje" / "Aberta". Só ids, datas e situação: o título livre fica
 * fora (TN-D43). Sem auditRead (RN-607). Titular bloqueado ou anonimizado → nada (RN-604).
 */
export async function tarefasDoPaciente(
  tx: Tx,
  patientId: string,
  fuso: string,
  agora: Date = new Date(),
): Promise<{ total: number; ultimos: { id: string; data: string; situacao: string }[] }> {
  const hoje = hojeNoFuso(fuso, agora);
  const onde = and(sql`${tarefas.tenantId} = app_current_tenant()`, eq(tarefas.patientId, patientId), isNull(tarefas.concluidaEm), tarefaVisivel);
  const [{ n }] = await tx.select({ n: count() }).from(tarefas).where(onde);
  if (!n) return { total: 0, ultimos: [] };
  const linhas = await tx
    .select({ id: tarefas.id, prazo: tarefas.prazo, concluidaEm: tarefas.concluidaEm, createdAt: tarefas.createdAt })
    .from(tarefas)
    .where(onde)
    .orderBy(...ordemAbertas)
    .limit(3);
  return {
    total: n,
    ultimos: linhas.map((l) => ({
      id: l.id,
      data: l.prazo ?? hojeNoFuso(fuso, l.createdAt),
      situacao: ROTULO_DA_SITUACAO[situacaoDe(l, hoje) as Exclude<SituacaoDaTarefa, 'concluida'>],
    })),
  };
}
