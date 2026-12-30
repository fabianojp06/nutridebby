import { and, desc, eq, max, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { appointments, consultations, MOSTRAR_COMO, opinioes, patientCadastro, patients, siteProfissional, tenants, type MostrarComo, type SituacaoOpiniao } from '@/db/schema';
import { sessaoDePacienteComConta, withTenant, type TenantContext } from '@/db/tenant';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { COLUNAS_DA_ASSINATURA, podeUsar } from '@/modules/planos/recursos';
import { inicioDoDia } from '@/modules/agenda/fuso';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { auditRead } from '@/modules/plataforma/audit';
import {
  AUTORIZACAO_OPINIAO_TEXTOS,
  AUTORIZACAO_OPINIAO_VERSAO,
  CANAIS_DO_PEDIDO,
  COMENTARIO_OPINIAO_MAX,
  MSG_OPINIAO_PACIENTE as MSG,
  MSG_OPINIOES,
  OPINIOES_POR_PAGINA,
  type CanalDoPedido,
  type FiltroDasOpinioes,
  type RetornoDaOpiniao,
} from './constantes';
import { nomeNaOpiniao, nomeNaResposta, sinaisDeResultado, sinaisNaOpiniao, termosDeSaudeNaResposta } from './textos';

/**
 * Plano 28 (US-565, US-566, RN-574 a RN-578, RN-581, RN-598; spec §4.2, §4.4): a parte do PACIENTE das opiniões. A parte
 * da nutricionista (lista, publicar, responder, estatísticas, configuração) fica no fim deste arquivo (T8, sessão `nutri`).
 *
 * - Só a sessão `paciente` **com conta** (`actorUserId`; a sessão sem login — link, WhatsApp — nunca tem ator, `assertContext`):
 *   a recusa sai antes de abrir a transação (a RESTRICTIVE `paciente_opiniao_com_conta` já esconderia a linha, e o
 *   gatilho `opinioes_regras` recusaria a escrita).
 * - `situacaoDoPortal` (mural de "Hoje" e link em "Eu") lê a configuração (`app_opinioes_config()`), a elegibilidade e
 *   **se existe** opinião (sem nota nem comentário), sem `auditRead` (RN-598: abrir "Hoje" não grava no Histórico).
 *   `minhaOpiniao` (só a página `/p/opiniao`) devolve a opinião com `auditRead` (entidade `opinioes`, regra 8, SP-D60).
 * - O que o banco impõe e o módulo confere antes (notas da T4 em `docs/operacao/site-opinioes.md`): nunca manda
 *   `autorizou_publicar_em` (o gatilho a define; só a `autorizacao_versao` decide: nula retira, nova autoriza, a mesma
 *   mantém); com `no_site` falso não manda versão nem "Mostrar como" do envio (42501 do gatilho, N-M1); as regras dos
 *   CHECKs e NOT NULL (nota 1 a 5, comentário até 600 e `nome_no_site` até 40 code points, formato da versão) são
 *   conferidas aqui, para nenhum 23514/23502 levar o comentário ao log do Postgres; a falha do banco sai sem o texto
 *   (regra 3: o log leva só o nome do erro e o SQLSTATE).
 * - Toda escrita trava o paciente (`FOR NO KEY UPDATE`) antes de tocar em `opinioes`: com o pedido de exclusão atendido ao
 *   mesmo tempo (`atenderPedidoExclusao` trava o paciente `FOR UPDATE` e o leva a `bloqueado`), o envio espera a trava e é
 *   recusado depois do bloqueio, sem 40P01 (ordem paciente → opinião, a mesma da exclusão).
 * - Alterar, retirar a autorização e apagar não dependem do pedido ligado nem da elegibilidade (SP-D41; LGPD, art. 8º, § 5º).
 *   Retirar e apagar também valem com o termo do app pendente (normas I-2 da T7: as ações e a visão mínima
 *   `/p/termo/opiniao` usam `requirePaciente({ permitirTermoPendente: true })`); enviar e alterar, não.
 * - A versão da autorização só muda por ato do paciente (normas I-3 da T7): na alteração, a caixa no estado em que a tela
 *   a mostrou (`manter`) mantém a versão gravada, mesmo antiga; só marcar passa à vigente, e só desmarcar retira.
 */

export type MotivoForaDaOpiniao = 'desligado' | 'idade' | 'sem_atendimento';
export const MSG_DO_MOTIVO: Readonly<Record<MotivoForaDaOpiniao, string>> = { desligado: MSG.naoAbertas, idade: MSG.idade, sem_atendimento: MSG.semAtendimento };

export type CampoDaOpiniao = 'nota' | 'comentario' | 'geral';
export class OpiniaoError extends Error {
  override name = 'OpiniaoError';
  constructor(readonly erros: Partial<Record<CampoDaOpiniao, string>>) {
    super('Opinião recusada');
  }
}

/**
 * O que a tela manda (FormData já lido): os valores digitados voltam no estado da ação em caso de erro (RN-575).
 * `manter` (só na alteração): a caixa ficou como a tela a mostrou — a autorização gravada não muda (normas I-3).
 */
export type EntradaDaOpiniao = { nota: unknown; comentario: unknown; autorizar: unknown; mostrarComo: unknown; versao: unknown; manter?: unknown };

/** O retorno de "Salvar alterações", pelo que a linha gravada diz (interface I4). */
export type ResultadoDaAlteracao = Extract<RetornoDaOpiniao, 'retirada' | 'alterada-no-site' | 'alterada'>;

/** O que o mural e o link em "Eu" usam (sem nota nem comentário). */
export type SituacaoDoPortal = {
  ativas: boolean;
  noSite: boolean;
  /** `null` = elegível para dar a opinião nova (RN-574). */
  motivo: MotivoForaDaOpiniao | null;
  temOpiniao: boolean;
  /** A última consulta `realizada` ou o último atendimento (`consultations`), para a janela do convite (RN-578). */
  ultimoAtendimentoEm: Date | null;
};

export type MinhaOpiniao = SituacaoDoPortal & {
  /** `{nome profissional}` = `nome_profissional`, ou `nome_exibicao` quando faltar. */
  nomeProfissional: string;
  /** Como as iniciais apareceriam agora ("Ana S."), para a opção do "Mostrar como". */
  nomeComIniciais: string;
  opiniao: null | {
    nota: number;
    comentario: string | null;
    /** A autorização de pé e a versão do texto que o paciente leu. */
    autorizacaoVersao: string | null;
    mostrarComo: MostrarComo;
    nomeNoSite: string;
    situacao: SituacaoOpiniao;
    enviadaEm: Date;
    resposta: null | { texto: string; em: Date };
  };
};

/** `versaoVigente`: a versão do texto da autorização em vigor (padrão `AUTORIZACAO_OPINIAO_VERSAO`; os testes injetam outra). */
type Deps = { db?: Db; agora?: Date; versaoVigente?: string };

const VERSAO_VALIDA = /^opiniao-publicar-[0-9]+\.[0-9]+$/;

/** Sessão de paciente com conta (`sessaoDePacienteComConta`): o `patientId` (a recusa sai antes da transação). */
function pacienteComConta(ctx: TenantContext, quem: string): string {
  if (ctx.role !== 'paciente' || !ctx.patientId) throw new Error(`${quem} só roda em sessão de paciente`);
  // a sessão sem login (link, WhatsApp) nunca tem ator (assertContext): sem ator = sem conta
  if (!sessaoDePacienteComConta(ctx)) throw new Error(`${quem} exige o app com a conta do titular`);
  return ctx.patientId;
}

/** A transação: a recusa do módulo passa como está; a falha do banco sai sem o texto (regra 3). */
async function naTransacao<T>(ctx: TenantContext, acao: string, fn: (tx: Tx) => Promise<T>, deps: Deps): Promise<T> {
  try {
    return await withTenant(ctx, fn, deps.db ?? getDb());
  } catch (e) {
    if (e instanceof OpiniaoError) throw e;
    logger.error({ tenantId: ctx.tenantId, acao, erro: nomeDoErro(e), codigo: sqlstateDoErro(e) ?? null }, 'falha na opinião do paciente');
    throw new OpiniaoError({ geral: MSG.falhou });
  }
}

type ConfigDasOpinioes = { ativas: boolean; noSite: boolean };
async function configDasOpinioes(tx: Tx): Promise<ConfigDasOpinioes> {
  const [c] = (await tx.execute<{ ativas: boolean; no_site: boolean }>(sql`select ativas, no_site from app_opinioes_config()`)).rows;
  return { ativas: c?.ativas === true, noSite: c?.no_site === true };
}

/**
 * Planos e Cobrança: o site profissional (e com ele o pedido e a alteração de opiniões) é do plano Consultório em diante.
 * Lê o consultório na transação do paciente (`tenants` não tem RLS); retirar a autorização e apagar não conferem (LGPD).
 */
async function siteNoPlano(tx: Tx, tenantId: string): Promise<boolean> {
  const [t] = await tx.select(COLUNAS_DA_ASSINATURA).from(tenants).where(eq(tenants.id, tenantId));
  return t ? podeUsar(t, 'site_profissional') : false;
}

type Consultorio = { fuso: string; nomeProfissional: string };
async function consultorio(tx: Tx, tenantId: string): Promise<Consultorio> {
  const [t] = await tx.select({ fuso: tenants.fuso, nomeProfissional: tenants.nomeProfissional, nomeExibicao: tenants.nomeExibicao }).from(tenants).where(eq(tenants.id, tenantId));
  return { fuso: t?.fuso ?? 'America/Sao_Paulo', nomeProfissional: t?.nomeProfissional?.trim() || t?.nomeExibicao || '' };
}

/** RN-574: 18 anos ou mais no dia, no fuso do consultório (a mesma conta do gatilho: `hoje - 18 anos`, 29/02 → 28/02). */
export function maiorDeIdade(nascimento: string | null, hoje: string): boolean {
  if (!nascimento) return false;
  const [a, m, d] = hoje.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(a - 18, m, 0)).getUTCDate();
  const limite = `${String(a - 18).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(d, ultimoDia)).padStart(2, '0')}`;
  return nascimento <= limite;
}

async function ultimoAtendimento(tx: Tx, patientId: string, fuso: string): Promise<Date | null> {
  const [a] = await tx.select({ em: max(appointments.inicio) }).from(appointments).where(and(eq(appointments.patientId, patientId), eq(appointments.status, 'realizada')));
  const [c] = await tx.select({ dia: max(consultations.data) }).from(consultations).where(eq(consultations.patientId, patientId));
  const datas = [a?.em ? new Date(a.em) : null, c?.dia ? inicioDoDia(c.dia, fuso) : null].filter((d): d is Date => d !== null);
  return datas.length ? new Date(Math.max(...datas.map((d) => d.getTime()))) : null;
}

/** Elegibilidade (RN-574), na ordem em que a tela explica: pedido desligado, idade, atendimento. */
function motivoFora(o: { ativas: boolean; nascimento: string | null; hoje: string; atendido: boolean }): MotivoForaDaOpiniao | null {
  if (!o.ativas) return 'desligado';
  if (!maiorDeIdade(o.nascimento, o.hoje)) return 'idade';
  if (!o.atendido) return 'sem_atendimento';
  return null;
}

async function existeOpiniao(tx: Tx, patientId: string): Promise<boolean> {
  const [o] = await tx.select({ id: opinioes.id }).from(opinioes).where(eq(opinioes.patientId, patientId)).limit(1);
  return Boolean(o);
}

/** A situação, já dentro de uma transação de paciente com conta. Sem `auditRead`. `config`: a já lida (o convite). */
async function situacaoNaTransacao(tx: Tx, ctx: TenantContext, agora: Date, lida?: ConfigDasOpinioes): Promise<SituacaoDoPortal> {
  const patientId = pacienteComConta(ctx, 'situacaoNaTransacao');
  const lidaOuDoBanco = lida ?? (await configDasOpinioes(tx));
  // fora do plano o pedido conta como desligado: o link em "Eu" só fica para quem já tem opinião
  const config = { ...lidaOuDoBanco, ativas: lidaOuDoBanco.ativas && (await siteNoPlano(tx, ctx.tenantId)) };
  const { fuso } = await consultorio(tx, ctx.tenantId);
  const [p] = await tx.select({ dataNascimento: patients.dataNascimento }).from(patients).where(eq(patients.id, patientId));
  const ultimo = await ultimoAtendimento(tx, patientId, fuso);
  return {
    ...config,
    motivo: motivoFora({ ativas: config.ativas, nascimento: p?.dataNascimento ?? null, hoje: hojeNoFuso(fuso, agora), atendido: ultimo !== null }),
    temOpiniao: await existeOpiniao(tx, patientId),
    ultimoAtendimentoEm: ultimo,
  };
}

/**
 * RN-578: a fonte do convite no mural — só com o pedido ligado (sem ele, nada mais é lido), elegível e sem opinião. A
 * janela dos 14 dias é da regra pura (`comporMural`). Sessão sem conta: nenhum convite (sem leitura).
 */
export async function conviteDaOpiniao(tx: Tx, ctx: TenantContext, agora: Date): Promise<{ convidar: boolean; ultimoAtendimentoEm: Date | null }> {
  if (!sessaoDePacienteComConta(ctx)) return { convidar: false, ultimoAtendimentoEm: null };
  const config = await configDasOpinioes(tx);
  if (!config.ativas || !(await siteNoPlano(tx, ctx.tenantId))) return { convidar: false, ultimoAtendimentoEm: null };
  const s = await situacaoNaTransacao(tx, ctx, agora, config);
  return { convidar: s.motivo === null && !s.temOpiniao, ultimoAtendimentoEm: s.ultimoAtendimentoEm };
}

/** O mural e o link em "Eu" (SP-D41): a configuração, a elegibilidade e se há opinião — sem `auditRead` (RN-598). */
export async function situacaoDoPortal(ctx: TenantContext, deps: Deps = {}): Promise<SituacaoDoPortal> {
  pacienteComConta(ctx, 'situacaoDoPortal');
  return naTransacao(ctx, 'situacao', (tx) => situacaoNaTransacao(tx, ctx, deps.agora ?? new Date()), deps);
}

/**
 * Normas I-2 da T7: a tela do termo (`/p/termo`, termo pendente) mostra o link "Sua opinião" só quando há opinião. Só se
 * existe (sem nota nem comentário), sem `auditRead`, como `situacaoDoPortal`.
 */
export async function temOpiniao(ctx: TenantContext, deps: Deps = {}): Promise<boolean> {
  const patientId = pacienteComConta(ctx, 'temOpiniao');
  return naTransacao(ctx, 'existe', (tx) => existeOpiniao(tx, patientId), deps);
}

/** SP-D41: o link "Sua opinião sobre o atendimento" em "Eu" — com opinião, sempre; sem, só elegível com o pedido ligado. */
export const mostraLinkDaOpiniao = (s: SituacaoDoPortal): boolean => s.temOpiniao || s.motivo === null;

/** O nome exibido (Plano 18, D7): o nome social, se houver, senão o nome civil — só pela projeção do nome social. */
async function nomeExibido(tx: Tx, patientId: string, nomeCivil: string): Promise<string> {
  const [c] = await tx.select({ nomeSocial: patientCadastro.nomeSocial }).from(patientCadastro).where(eq(patientCadastro.patientId, patientId));
  return c?.nomeSocial ?? nomeCivil;
}

/** O nome social do titular (só a projeção, Plano 18 D7; `src/modules/ia/nome-social-fonte.test.ts`), ou `null`. */
async function nomeSocialDe(tx: Tx, patientId: string): Promise<string | null> {
  const [c] = await tx.select({ nomeSocial: patientCadastro.nomeSocial }).from(patientCadastro).where(eq(patientCadastro.patientId, patientId));
  return c?.nomeSocial ?? null;
}

/** A página `/p/opiniao`: a situação, os nomes e a própria opinião (nota, comentário, resposta), com `auditRead`. */
export async function minhaOpiniao(ctx: TenantContext, deps: Deps = {}): Promise<MinhaOpiniao> {
  const patientId = pacienteComConta(ctx, 'minhaOpiniao');
  const agora = deps.agora ?? new Date();
  return naTransacao(
    ctx,
    'ler',
    async (tx) => {
      const situacao = await situacaoNaTransacao(tx, ctx, agora);
      const { nomeProfissional } = await consultorio(tx, ctx.tenantId);
      const [p] = await tx.select({ nome: patients.nome }).from(patients).where(eq(patients.id, patientId));
      const nomeComIniciais = nomeNaOpiniao(await nomeExibido(tx, patientId, p?.nome ?? ''), 'iniciais');
      const [o] = await tx.select().from(opinioes).where(eq(opinioes.patientId, patientId));
      if (o) await auditRead(tx, { entidade: 'opinioes', entidadeId: o.id, patientId });
      return {
        ...situacao,
        nomeProfissional,
        nomeComIniciais,
        opiniao: o
          ? {
              nota: o.nota,
              comentario: o.comentario,
              autorizacaoVersao: o.autorizacaoVersao,
              mostrarComo: o.mostrarComo,
              nomeNoSite: o.nomeNoSite,
              situacao: o.situacao,
              enviadaEm: o.createdAt,
              resposta: o.resposta && o.respondidaEm ? { texto: o.resposta, em: o.respondidaEm } : null,
            }
          : null,
      };
    },
    deps,
  );
}

type Validada = { nota: number; comentario: string | null; autorizar: boolean; mostrarComo: MostrarComo; versao: string; manter: boolean };

/** RN-575 e os CHECKs de `opinioes` (nota 1 a 5, comentário até 600 code points), antes de abrir a transação. */
function validar(e: EntradaDaOpiniao): Validada {
  const erros: Partial<Record<CampoDaOpiniao, string>> = {};
  const nota = typeof e.nota === 'string' && /^[1-5]$/.test(e.nota) ? Number(e.nota) : typeof e.nota === 'number' && Number.isInteger(e.nota) && e.nota >= 1 && e.nota <= 5 ? e.nota : null;
  if (nota === null) erros.nota = MSG.escolhaNota;
  const texto = typeof e.comentario === 'string' ? e.comentario.normalize('NFC').trim() : '';
  // NUL não cabe num `text` do Postgres (22021): recusa sem levar o texto ao log
  if (texto.includes('\0')) erros.geral = MSG.falhou;
  if ([...texto].length > COMENTARIO_OPINIAO_MAX) erros.comentario = MSG.maximo;
  if (Object.keys(erros).length) throw new OpiniaoError(erros);
  const mostrarComo = (MOSTRAR_COMO as readonly unknown[]).includes(e.mostrarComo) ? (e.mostrarComo as MostrarComo) : 'anonimo';
  const sim = (x: unknown) => x === true || x === 'on' || x === '1';
  return { nota: nota!, comentario: texto || null, autorizar: sim(e.autorizar), mostrarComo, versao: typeof e.versao === 'string' ? e.versao : '', manter: sim(e.manter) };
}

/**
 * SP-D67: a versão do texto que a tela mostrou tem de ser a vigente (deploy entre a abertura e o envio → nada é gravado) e
 * estar no mapa dos textos (o que quem autorizou leu).
 */
function versaoDaAutorizacao(v: Validada, deps: Deps): string {
  const vigente = deps.versaoVigente ?? AUTORIZACAO_OPINIAO_VERSAO;
  if (v.versao !== vigente || !VERSAO_VALIDA.test(v.versao) || !Object.hasOwn(AUTORIZACAO_OPINIAO_TEXTOS, v.versao)) throw new OpiniaoError({ geral: MSG.textoMudou });
  return v.versao;
}

/** Trava o paciente (`FOR NO KEY UPDATE`) e confere que ele ainda entra no portal (RN-08: ativo e não anonimizado). */
async function travarPaciente(tx: Tx, patientId: string): Promise<{ nome: string; dataNascimento: string | null }> {
  const [p] = await tx
    .select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm, nome: patients.nome, dataNascimento: patients.dataNascimento })
    .from(patients)
    .where(eq(patients.id, patientId))
    .for('no key update');
  if (!p || p.status !== 'ativo' || p.anonimizadoEm) throw new OpiniaoError({ geral: MSG.falhou });
  return p;
}

/** "Enviar opinião" (US-565, RN-574 a RN-577): só elegível, com o pedido ligado e sem opinião. */
export async function enviarOpiniao(ctx: TenantContext, entrada: EntradaDaOpiniao, deps: Deps = {}): Promise<void> {
  const patientId = pacienteComConta(ctx, 'enviarOpiniao');
  const v = validar(entrada);
  const agora = deps.agora ?? new Date();
  await naTransacao(
    ctx,
    'enviar',
    async (tx) => {
      const p = await travarPaciente(tx, patientId);
      if (!(await siteNoPlano(tx, ctx.tenantId))) throw new OpiniaoError({ geral: MSG.falhou });
      const config = await configDasOpinioes(tx);
      const { fuso } = await consultorio(tx, ctx.tenantId);
      const ultimo = await ultimoAtendimento(tx, patientId, fuso);
      const motivo = motivoFora({ ativas: config.ativas, nascimento: p.dataNascimento, hoje: hojeNoFuso(fuso, agora), atendido: ultimo !== null });
      if (motivo) throw new OpiniaoError({ geral: MSG_DO_MOTIVO[motivo] });
      // uma por paciente e consultório: a mensagem, nunca o 23505 (com o paciente travado, nenhuma outra entra no meio)
      if (await existeOpiniao(tx, patientId)) throw new OpiniaoError({ geral: MSG.jaTemOpiniao });
      // N-M1: sem o site mostrando opiniões, a tela não mostrou o texto — a autorização e o "Mostrar como" do envio não valem;
      // normas M-7: sem a autorização, "Paciente" (o "Mostrar como" do grupo escondido não vale)
      const autorizacaoVersao = config.noSite && v.autorizar ? versaoDaAutorizacao(v, deps) : null;
      const mostrarComo: MostrarComo = autorizacaoVersao ? v.mostrarComo : 'anonimo';
      await tx.insert(opinioes).values({
        tenantId: ctx.tenantId,
        patientId,
        nota: v.nota,
        comentario: v.comentario,
        mostrarComo,
        nomeNoSite: nomeNaOpiniao(await nomeExibido(tx, patientId, p.nome), mostrarComo),
        autorizacaoVersao,
      });
    },
    deps,
  );
}

/** A própria opinião, travada (depois do paciente); sem ela (apagada em outra aba), a mensagem de falha. */
async function travarOpiniao(tx: Tx, patientId: string) {
  const [o] = await tx.select().from(opinioes).where(eq(opinioes.patientId, patientId)).for('update');
  if (!o) throw new OpiniaoError({ geral: MSG.falhou });
  return o;
}

/**
 * A autorização e o "Mostrar como" da alteração (normas I-3 e M-7 da T7). Sem o site mostrando opiniões, como estavam (a
 * tela não mostrou a caixa). Com `manter` (a caixa como a tela a mostrou), a versão gravada fica — também a de um texto
 * anterior: a versão só passa à vigente com a caixa marcada pelo paciente diante do texto novo, e só sai com a caixa
 * desmarcada por ele. Sem autorização nunca dada, "Paciente" (o "Mostrar como" do grupo escondido não vale); a retirada
 * mantém o "Mostrar como" que estava.
 */
function autorizacaoDaAlteracao(
  v: Validada,
  o: { autorizacaoVersao: string | null; mostrarComo: MostrarComo },
  noSite: boolean,
  deps: Deps,
): { autorizacaoVersao: string | null; mostrarComo: MostrarComo } {
  if (!noSite) return { autorizacaoVersao: o.autorizacaoVersao, mostrarComo: o.mostrarComo };
  if (v.manter) {
    if (o.autorizacaoVersao === null) return { autorizacaoVersao: null, mostrarComo: 'anonimo' };
    // a caixa marcada mostrou "Mostrar como" (o paciente pode ter mudado); desmarcada (versão anterior), ficou escondido
    return { autorizacaoVersao: o.autorizacaoVersao, mostrarComo: v.autorizar ? v.mostrarComo : o.mostrarComo };
  }
  if (v.autorizar) return { autorizacaoVersao: versaoDaAutorizacao(v, deps), mostrarComo: v.mostrarComo };
  // a M-7 vale só para quem nunca autorizou: retirar pela caixa mantém o "Mostrar como" (a linha fica igual à do botão
  // "Retirar autorização"), senão o gatilho veria mudança de texto e a levaria a `nova`, não a `nao_publicada` (RN-576, RN-579)
  return { autorizacaoVersao: null, mostrarComo: o.autorizacaoVersao !== null ? o.mostrarComo : 'anonimo' };
}

/**
 * "Salvar alterações" (US-566, RN-577, RN-579): recalcula `nome_no_site` pelo nome exibido de agora. Sem portão de
 * configuração (SP-D41). A autorização segue `autorizacaoDaAlteracao`. O retorno sai da linha gravada (interface I4): a
 * autorização foi retirada → `retirada`; estava publicada no site e deixou de estar → `alterada-no-site`; senão `alterada`
 * (sem mudança nenhuma, o gatilho não sobe a `versao` e a publicada continua no site).
 */
export async function alterarOpiniao(ctx: TenantContext, entrada: EntradaDaOpiniao, deps: Deps = {}): Promise<ResultadoDaAlteracao> {
  const patientId = pacienteComConta(ctx, 'alterarOpiniao');
  const v = validar(entrada);
  return naTransacao(
    ctx,
    'alterar',
    async (tx) => {
      const p = await travarPaciente(tx, patientId);
      if (!(await siteNoPlano(tx, ctx.tenantId))) throw new OpiniaoError({ geral: MSG.falhou });
      const o = await travarOpiniao(tx, patientId);
      const { noSite } = await configDasOpinioes(tx);
      const { autorizacaoVersao, mostrarComo } = autorizacaoDaAlteracao(v, o, noSite, deps);
      // a retirada não recalcula o nome no site: com a nota e o comentário iguais, vai a `nao_publicada` (RN-576)
      const retira = o.autorizacaoVersao !== null && autorizacaoVersao === null;
      const nomeNoSite = retira ? o.nomeNoSite : nomeNaOpiniao(await nomeExibido(tx, patientId, p.nome), mostrarComo);
      const [g] = await tx
        .update(opinioes)
        .set({ nota: v.nota, comentario: v.comentario, mostrarComo, nomeNoSite, autorizacaoVersao })
        .where(eq(opinioes.id, o.id))
        .returning({ autorizacaoVersao: opinioes.autorizacaoVersao, situacao: opinioes.situacao });
      if (o.autorizacaoVersao !== null && g?.autorizacaoVersao === null) return 'retirada';
      if (noSite && o.situacao === 'publicada' && g?.situacao !== 'publicada') return 'alterada-no-site';
      return 'alterada';
    },
    deps,
  );
}

/** "Retirar autorização de publicar" (US-566, RN-576): a versão nula; sem portão de configuração (SP-D41). */
export async function retirarAutorizacao(ctx: TenantContext, deps: Deps = {}): Promise<void> {
  const patientId = pacienteComConta(ctx, 'retirarAutorizacao');
  await naTransacao(
    ctx,
    'retirar',
    async (tx) => {
      await travarPaciente(tx, patientId);
      const o = await travarOpiniao(tx, patientId);
      if (o.autorizacaoVersao !== null) await tx.update(opinioes).set({ autorizacaoVersao: null }).where(eq(opinioes.id, o.id));
    },
    deps,
  );
}

/** "Apagar minha opinião" (US-566, RN-580): a nota e o comentário saem do site e da média; pode dar outra depois. */
export async function apagarOpiniao(ctx: TenantContext, deps: Deps = {}): Promise<void> {
  const patientId = pacienteComConta(ctx, 'apagarOpiniao');
  await naTransacao(
    ctx,
    'apagar',
    async (tx) => {
      await travarPaciente(tx, patientId);
      await tx.delete(opinioes).where(eq(opinioes.patientId, patientId));
    },
    deps,
  );
}


// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A parte da NUTRICIONISTA (T8; US-564, US-567, US-568, RN-579, RN-581, RN-582, RN-584, RN-598; spec §7.3)
//
// - Só a sessão `nutri` (RN-560): a recusa sai com `Error('site: só a sessão nutri')` ANTES de abrir a transação.
// - A lista, as estatísticas e a configuração NÃO chamam `auditRead` (RN-598: avaliação do serviço; escrito na regra 8 do
//   CLAUDE.md) e devolvem só os campos da tela.
// - Corrida (RN-579, SP-D47): publicar, não publicar e responder recebem a `versao` que a tela mostrou, travam a linha
//   (`SELECT … FOR UPDATE`) e conferem; versão diferente → `{ erro: 'mudou' }` e nada é gravado. No publicar, os sinais
//   (`sinaisNaOpiniao`) são conferidos sobre o texto da linha travada. Nunca `updated_at` vindo do JS (o gatilho cuida).
// - Regra 3: nome do paciente, comentário e resposta nunca vão a log nem a mensagem de erro; a falha do banco sai como
//   `OpiniaoError({ geral })` e o log leva só o nome do erro e o SQLSTATE.
// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

function exigirNutriDasOpinioes(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('site: só a sessão nutri');
}

async function naTransacaoDaNutri<T>(ctx: TenantContext, acao: string, fn: (tx: Tx) => Promise<T>, deps: Deps): Promise<T> {
  try {
    return await withTenant(ctx, fn, deps.db ?? getDb());
  } catch (e) {
    if (e instanceof OpiniaoError) throw e;
    logger.error({ tenantId: ctx.tenantId, acao, erro: nomeDoErro(e), codigo: sqlstateDoErro(e) ?? null }, 'falha nas opiniões do painel');
    throw new OpiniaoError({ geral: MSG_OPINIOES.falhou });
  }
}

/** As duas chaves (RN-574, RN-576) e o que a tela precisa para explicar "ela só aparece no site…". Sem linha: tudo desligado. */
export type ConfigDoPainel = { ativas: boolean; noSite: boolean; avisoLido: boolean; siteNoAr: boolean };

async function lerConfigDoPainel(tx: Tx, tenantId: string): Promise<ConfigDoPainel> {
  const [l] = await tx
    .select({ ativas: siteProfissional.opinioesAtivas, noSite: siteProfissional.opinioesNoSite, aviso: siteProfissional.opinioesAvisoLidoEm, publicadoEm: siteProfissional.publicadoEm })
    .from(siteProfissional)
    .where(eq(siteProfissional.tenantId, tenantId));
  return { ativas: l?.ativas ?? false, noSite: l?.noSite ?? false, avisoLido: Boolean(l?.aviso), siteNoAr: Boolean(l?.publicadoEm) };
}

export type ForaDoSite = 'menor' | 'sem_data';
export type OpiniaoDaLista = {
  id: string;
  patientId: string;
  versao: number;
  nota: number;
  comentario: string | null;
  nomePaciente: string;
  nomeNoSite: string;
  mostrarComo: MostrarComo;
  situacao: SituacaoOpiniao;
  autorizou: boolean;
  /** O comentário tem sinal de resultado, exame, medida, composição corporal ou diagnóstico: não pode ir ao site (RN-575). */
  sinal: boolean;
  resposta: string | null;
  criadaEm: Date;
  /** Opinião `publicada` e autorizada que o site não mostra (titular menor de 18 anos ou sem data de nascimento; item 23). */
  foraDoSite: ForaDoSite | null;
  /** O titular não entra mais no portal (arquivado, bloqueado, anonimizado ou sem conta): ele não apaga sozinho (RN-580). */
  semAcesso: boolean;
};

const nomeDaLista = (nome: string, social: string | null) => social?.trim() || nome;

/** A lista (US-567): 50 por página; o filtro `todas` não filtra. Sem `auditRead`. */
async function lerLista(tx: Tx, ctx: TenantContext, filtro: FiltroDasOpinioes, limite: number, agora: Date): Promise<{ itens: OpiniaoDaLista[]; temMais: boolean }> {
  const { fuso } = await consultorio(tx, ctx.tenantId);
  const hoje = hojeNoFuso(fuso, agora);
  const linhas = await tx
    .select({
      id: opinioes.id,
      patientId: opinioes.patientId,
      versao: opinioes.versao,
      nota: opinioes.nota,
      comentario: opinioes.comentario,
      autorizou: opinioes.autorizouPublicarEm,
      mostrarComo: opinioes.mostrarComo,
      nomeNoSite: opinioes.nomeNoSite,
      situacao: opinioes.situacao,
      resposta: opinioes.resposta,
      criadaEm: opinioes.createdAt,
      nome: patients.nome,
      nascimento: patients.dataNascimento,
      acesso: sql<boolean>`(${patients.status} = 'ativo' and ${patients.anonimizadoEm} is null and ${patients.userId} is not null)`,
    })
    .from(opinioes)
    .innerJoin(patients, eq(patients.id, opinioes.patientId))
    .where(filtro === 'todas' ? undefined : eq(opinioes.situacao, filtro))
    .orderBy(desc(opinioes.createdAt), desc(opinioes.id))
    .limit(limite + 1);
  const itens: OpiniaoDaLista[] = [];
  // o nome social só pela projeção por paciente (nome-social-fonte.test.ts): uma consulta curta por opinião da página (50)
  for (const o of linhas.slice(0, limite)) {
    const social = await nomeSocialDe(tx, o.patientId);
    const autorizou = o.autorizou !== null;
    const foraDoSite: ForaDoSite | null =
      o.situacao === 'publicada' && autorizou ? (o.nascimento === null ? 'sem_data' : !maiorDeIdade(o.nascimento, hoje) ? 'menor' : null) : null;
    itens.push({
      id: o.id,
      patientId: o.patientId,
      versao: o.versao,
      nota: o.nota,
      comentario: o.comentario,
      nomePaciente: nomeDaLista(o.nome, social),
      nomeNoSite: o.nomeNoSite,
      mostrarComo: o.mostrarComo,
      situacao: o.situacao,
      autorizou,
      sinal: o.comentario ? sinaisNaOpiniao(o.comentario).length > 0 : false,
      resposta: o.resposta,
      criadaEm: o.criadaEm,
      foraDoSite,
      semAcesso: !o.acesso,
    });
  }
  return { itens, temMais: linhas.length > limite };
}

/** `listarOpinioes(ctx, filtro)`: 50 por página ("Mostrar mais" aumenta `limite`). Sem `auditRead` (RN-598). */
export async function listarOpinioes(
  ctx: TenantContext,
  filtro: FiltroDasOpinioes = 'nova',
  opcoes: { limite?: number } = {},
  deps: Deps = {},
): Promise<{ itens: OpiniaoDaLista[]; temMais: boolean }> {
  exigirNutriDasOpinioes(ctx);
  const limite = Math.max(1, Math.min(opcoes.limite ?? OPINIOES_POR_PAGINA, 1000));
  return naTransacaoDaNutri(ctx, 'listar', (tx) => lerLista(tx, ctx, filtro, limite, deps.agora ?? new Date()), deps);
}

export type EstatisticasDasOpinioes = {
  /** "4,6" (uma casa, vírgula) ou `null` sem nenhuma nos últimos 24 meses. */
  media: string | null;
  total24: number;
  totalGeral: number;
  porNota: Record<1 | 2 | 3 | 4 | 5, number>;
};

/**
 * RN-582: a média do painel conta as opiniões EXISTENTES de titulares com acesso ao portal (`ativo`, não anonimizado, com
 * conta), nos últimos 24 meses por `created_at`; o total geral é o de sempre. Só os agregados saem daqui.
 */
async function lerEstatisticas(tx: Tx, agora: Date): Promise<EstatisticasDasOpinioes> {
  const r = await tx.execute<{ nota: number; recente: boolean; n: number }>(sql`
    select o.nota, (o.created_at >= ${agora.toISOString()}::timestamptz - interval '24 months') as recente, count(*)::int as n
      from opinioes o join patients p on p.tenant_id = o.tenant_id and p.id = o.patient_id
     where p.status = 'ativo' and p.anonimizado_em is null and p.user_id is not null
     group by 1, 2`);
  const porNota: EstatisticasDasOpinioes['porNota'] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total24 = 0;
  let soma = 0;
  let totalGeral = 0;
  for (const l of r.rows) {
    totalGeral += l.n;
    if (!l.recente) continue;
    porNota[l.nota as 1 | 2 | 3 | 4 | 5] += l.n;
    total24 += l.n;
    soma += l.nota * l.n;
  }
  return { media: total24 ? (Math.round((soma / total24) * 10) / 10).toFixed(1).replace('.', ',') : null, total24, totalGeral, porNota };
}

export async function estatisticasDasOpinioes(ctx: TenantContext, deps: Deps = {}): Promise<EstatisticasDasOpinioes> {
  exigirNutriDasOpinioes(ctx);
  return naTransacaoDaNutri(ctx, 'estatisticas', (tx) => lerEstatisticas(tx, deps.agora ?? new Date()), deps);
}

export type TelaDasOpinioes = {
  config: ConfigDoPainel;
  estatisticas: EstatisticasDasOpinioes;
  itens: OpiniaoDaLista[];
  temMais: boolean;
  /** As "Novas", para a aba e para saber se "Novas" esvaziou. */
  novas: number;
};

/** A tela inteira numa transação só: configuração, estatísticas, lista e a contagem das novas (sem `auditRead`). */
export async function carregarTelaDasOpinioes(
  ctx: TenantContext,
  filtro: FiltroDasOpinioes = 'nova',
  opcoes: { limite?: number } = {},
  deps: Deps = {},
): Promise<TelaDasOpinioes> {
  exigirNutriDasOpinioes(ctx);
  const limite = Math.max(1, Math.min(opcoes.limite ?? OPINIOES_POR_PAGINA, 1000));
  const agora = deps.agora ?? new Date();
  return naTransacaoDaNutri(
    ctx,
    'tela',
    async (tx) => {
      const config = await lerConfigDoPainel(tx, ctx.tenantId);
      const estatisticas = await lerEstatisticas(tx, agora);
      const { itens, temMais } = await lerLista(tx, ctx, filtro, limite, agora);
      const novas = await contarNovas(tx);
      return { config, estatisticas, itens, temMais, novas };
    },
    deps,
  );
}

async function contarNovas(tx: Tx): Promise<number> {
  const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from opinioes where situacao = 'nova'`)).rows;
  return n;
}

/**
 * O cartão "Opiniões novas" do Início (RN-584, SP-D77): a contagem das `nova`, `null` com zero (o cartão não aparece), com o
 * pedido ligado ou não. Roda na transação única do `lerInicio` (`ler` do registro de cartões); nenhuma leitura de
 * `site_profissional` e nenhuma chave nova de recurso.
 */
export async function contarOpinioesNovasNaTransacao(tx: Tx): Promise<number | null> {
  const n = await contarNovas(tx);
  return n > 0 ? n : null;
}

export type ResultadoDaModeracao = { ok: true; foraDoSite: boolean } | { ok: false; erro: 'mudou' | 'sem_autorizacao' | 'sinal' };

type Travada = { id: string; patientId: string; versao: number; comentario: string | null; autorizou: Date | null; mostrarComo: MostrarComo; nomeNoSite: string };
async function travar(tx: Tx, id: string): Promise<Travada | null> {
  const [o] = await tx
    .select({ id: opinioes.id, patientId: opinioes.patientId, versao: opinioes.versao, comentario: opinioes.comentario, autorizou: opinioes.autorizouPublicarEm, mostrarComo: opinioes.mostrarComo, nomeNoSite: opinioes.nomeNoSite })
    .from(opinioes)
    .where(eq(opinioes.id, id))
    .for('update');
  return o ?? null;
}

const entradaValida = (id: unknown, versao: unknown): { id: string; versao: number } | null => {
  const v = typeof versao === 'string' && /^\d{1,9}$/.test(versao) ? Number(versao) : typeof versao === 'number' && Number.isInteger(versao) ? versao : null;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) && v !== null ? { id, versao: v } : null;
};

/** "Publicar no site" (RN-579): trava, confere a versão, a autorização e os sinais sobre o texto travado. */
export async function publicarOpiniao(ctx: TenantContext, id: string, versao: number | string, deps: Deps = {}): Promise<ResultadoDaModeracao> {
  exigirNutriDasOpinioes(ctx);
  const e = entradaValida(id, versao);
  if (!e) return { ok: false, erro: 'mudou' };
  return naTransacaoDaNutri(
    ctx,
    'publicar',
    async (tx): Promise<ResultadoDaModeracao> => {
      const o = await travar(tx, e.id);
      if (!o || o.versao !== e.versao) return { ok: false, erro: 'mudou' };
      if (o.autorizou === null) return { ok: false, erro: 'sem_autorizacao' };
      if (o.comentario && sinaisNaOpiniao(o.comentario).length > 0) return { ok: false, erro: 'sinal' };
      await tx.update(opinioes).set({ situacao: 'publicada' }).where(eq(opinioes.id, o.id));
      const c = await lerConfigDoPainel(tx, ctx.tenantId);
      return { ok: true, foraDoSite: !(c.siteNoAr && c.noSite) };
    },
    deps,
  );
}

/** "Não publicar" (RN-579): trava e confere a versão; a nutricionista nunca apaga nem edita a opinião (SP-D18, SP-D19). */
export async function naoPublicarOpiniao(ctx: TenantContext, id: string, versao: number | string, deps: Deps = {}): Promise<ResultadoDaModeracao> {
  exigirNutriDasOpinioes(ctx);
  const e = entradaValida(id, versao);
  if (!e) return { ok: false, erro: 'mudou' };
  return naTransacaoDaNutri(
    ctx,
    'nao_publicar',
    async (tx): Promise<ResultadoDaModeracao> => {
      const o = await travar(tx, e.id);
      if (!o || o.versao !== e.versao) return { ok: false, erro: 'mudou' };
      await tx.update(opinioes).set({ situacao: 'nao_publicada' }).where(eq(opinioes.id, o.id));
      return { ok: true, foraDoSite: false };
    },
    deps,
  );
}

export type ResultadoDaResposta =
  | { ok: true; avisos: ('saude' | 'nome')[]; nomeNoSite: string }
  | { ok: false; erro: 'mudou' | 'tamanho' | 'nome_anonimo' }
  | { ok: false; erro: 'resultado'; trechos: string[] };

/**
 * "Salvar resposta" (RN-581): só a `nutri`, até 600 caracteres, texto puro. Recusa sinal de resultado (RN-566) e, com o
 * paciente em `anonimo`, o nome dele (decisão de 24/11/2026); com `iniciais`, o nome só avisa, como o termo de saúde. O
 * texto vazio é "Apagar resposta" (`apagarResposta`).
 */
export async function responderOpiniao(ctx: TenantContext, id: string, versao: number | string, texto: unknown, deps: Deps = {}): Promise<ResultadoDaResposta> {
  exigirNutriDasOpinioes(ctx);
  const e = entradaValida(id, versao);
  if (!e) return { ok: false, erro: 'mudou' };
  const t = typeof texto === 'string' ? texto.normalize('NFC').trim() : '';
  if (t === '' || t.includes('\0') || [...t].length > COMENTARIO_OPINIAO_MAX) return { ok: false, erro: 'tamanho' };
  return naTransacaoDaNutri(
    ctx,
    'responder',
    async (tx): Promise<ResultadoDaResposta> => {
      const o = await travar(tx, e.id);
      if (!o || o.versao !== e.versao) return { ok: false, erro: 'mudou' };
      const resultado = sinaisDeResultado(t);
      if (resultado.length > 0) return { ok: false, erro: 'resultado', trechos: resultado };
      const [p] = await tx.select({ nome: patients.nome }).from(patients).where(eq(patients.id, o.patientId));
      const cita = nomeNaResposta(t, [p?.nome, await nomeSocialDe(tx, o.patientId)]).length > 0;
      if (cita && o.mostrarComo === 'anonimo') return { ok: false, erro: 'nome_anonimo' };
      await tx.update(opinioes).set({ resposta: t }).where(eq(opinioes.id, o.id));
      const avisos: ('saude' | 'nome')[] = [];
      if (termosDeSaudeNaResposta(t).length > 0) avisos.push('saude');
      if (cita) avisos.push('nome');
      return { ok: true, avisos, nomeNoSite: o.nomeNoSite };
    },
    deps,
  );
}

/** "Apagar resposta" (RN-581): os três campos da resposta vão a nulo pelo gatilho. Só a resposta; a opinião não muda. */
export async function apagarResposta(ctx: TenantContext, id: string, deps: Deps = {}): Promise<{ ok: boolean }> {
  exigirNutriDasOpinioes(ctx);
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false };
  return naTransacaoDaNutri(
    ctx,
    'apagar_resposta',
    async (tx) => {
      const o = await travar(tx, id);
      if (!o) return { ok: false };
      await tx.update(opinioes).set({ resposta: null }).where(eq(opinioes.id, o.id));
      return { ok: true };
    },
    deps,
  );
}

/**
 * "Salvar configuração" (US-564): as duas chaves no topo da tela. "Li o aviso" é obrigatório para `opinioes_no_site` (o CHECK
 * do banco, traduzido em mensagem antes de gravar); a data do aviso lido é a da primeira vez. A linha do site nasce aqui se
 * ainda não existir (RN-561).
 */
export async function salvarConfigDasOpinioes(
  ctx: TenantContext,
  entrada: { ativas: boolean; noSite: boolean; liAviso: boolean },
  deps: Deps = {},
): Promise<{ ok: true } | { ok: false; erro: 'aviso' }> {
  exigirNutriDasOpinioes(ctx);
  if (entrada.noSite && !entrada.liAviso) return { ok: false, erro: 'aviso' };
  await naTransacaoDaNutri(
    ctx,
    'config',
    async (tx) => {
      const lidoEm = entrada.noSite ? sql`coalesce(${siteProfissional.opinioesAvisoLidoEm}, now())` : sql`${siteProfissional.opinioesAvisoLidoEm}`;
      await tx
        .insert(siteProfissional)
        .values({ tenantId: ctx.tenantId, opinioesAtivas: entrada.ativas, opinioesNoSite: entrada.noSite, opinioesAvisoLidoEm: entrada.noSite ? new Date() : null })
        .onConflictDoUpdate({
          target: siteProfissional.tenantId,
          set: { opinioesAtivas: entrada.ativas, opinioesNoSite: entrada.noSite, opinioesAvisoLidoEm: lidoEm, updatedAt: new Date() },
        });
    },
    deps,
  );
  return { ok: true };
}

/**
 * "Apagar a opinião a pedido do paciente" (RN-580, SP-D19, D1 de 24/11/2026): só para o titular sem acesso ao portal; o canal
 * é de uma lista fechada (nunca texto livre, regra 3). A função do banco confere tudo de novo e grava o evento do pedido.
 */
export async function apagarOpiniaoAPedido(ctx: TenantContext, id: string, canal: unknown, deps: Deps = {}): Promise<{ ok: boolean }> {
  exigirNutriDasOpinioes(ctx);
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) || !(CANAIS_DO_PEDIDO as readonly unknown[]).includes(canal)) return { ok: false };
  const c = canal as CanalDoPedido;
  return naTransacaoDaNutri(
    ctx,
    'apagar_a_pedido',
    async (tx) => {
      const [r] = (await tx.execute<{ ok: boolean }>(sql`select app_opiniao_apagar_a_pedido(${id}::uuid, ${c}) as ok`)).rows;
      return { ok: r?.ok === true };
    },
    deps,
  );
}

/** O que o site mostra das opiniões (chaves fechadas: nunca id, patient_id, data exata nem quem moderou). `mes` = "AAAA-MM". */
export type OpiniaoDoSite = { nota: number; comentario: string | null; nome: string; mes: string; resposta: string | null };
export type OpinioesDoSite = {
  /** "4,6" ou `null` com menos de 5 notas (RN-582). */
  media: string | null;
  total: number | null;
  itens: OpiniaoDoSite[];
};
export const SEM_OPINIOES_NO_SITE: OpinioesDoSite = { media: null, total: null, itens: [] };

/** Até 6 opiniões no site (US-569). */
export const OPINIOES_NO_SITE = 6;

/**
 * A prévia do site (`/painel/site/previa`, sessão `nutri`; RN-598, spec §9.3): as funções de projeção só aceitam o `publico`,
 * então a prévia lê direto, na transação do chamador, com os MESMOS filtros do site — `publicada` e autorizada, titular com
 * acesso ao portal (`ativo`, não anonimizado, com conta; SP-D40), maior de 18 anos hoje no fuso do consultório e com data de
 * nascimento (item 23), 24 meses e o limiar de 5 notas para a média — e mostra o que o site mostraria se estivesse publicado
 * (só com "Mostrar opiniões no site" ligada). Sem `auditRead`: a prévia lê comentários e respostas publicados, como a lista.
 */
export async function opinioesParaPrevia(tx: Tx): Promise<OpinioesDoSite> {
  const [c] = (await tx.execute<{ ligada: boolean }>(sql`select coalesce((select opinioes_no_site from site_profissional limit 1), false) as ligada`)).rows;
  if (!c?.ligada) return SEM_OPINIOES_NO_SITE;
  const titularDoSite = sql`p.status = 'ativo' and p.anonimizado_em is null and p.user_id is not null and p.data_nascimento is not null
    and p.data_nascimento <= ((now() at time zone t.fuso)::date - interval '18 years')::date`;
  const itens = await tx.execute<{ nota: number; comentario: string | null; nome_no_site: string; mes: string; resposta: string | null }>(sql`
    select o.nota, o.comentario, o.nome_no_site, to_char(date_trunc('month', o.created_at at time zone t.fuso), 'YYYY-MM') as mes, o.resposta
      from opinioes o join tenants t on t.id = o.tenant_id join patients p on p.tenant_id = o.tenant_id and p.id = o.patient_id
     where o.situacao = 'publicada' and o.autorizou_publicar_em is not null and ${titularDoSite}
     order by o.moderada_em desc, o.id limit ${OPINIOES_NO_SITE}`);
  const [r] = (
    await tx.execute<{ media: string | null; total: number }>(sql`
      select round(avg(o.nota)::numeric, 1)::text as media, count(*)::int as total
        from opinioes o join tenants t on t.id = o.tenant_id join patients p on p.tenant_id = o.tenant_id and p.id = o.patient_id
       where o.created_at >= now() - interval '24 months' and ${titularDoSite}`)
  ).rows;
  const completo = (r?.total ?? 0) >= 5;
  return {
    media: completo && r?.media ? r.media.replace('.', ',') : null,
    total: completo ? r!.total : null,
    itens: itens.rows.map((o) => ({ nota: o.nota, comentario: o.comentario, nome: o.nome_no_site, mes: o.mes, resposta: o.resposta })),
  };
}
