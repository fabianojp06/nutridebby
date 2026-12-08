import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, sql, type SQL } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { deadlockDetectado, exclusionViolation } from '@/db/errors';
import { appointments, locaisAtendimento, patients, type AppointmentRow, type LocalRow, type TenantRow, type TipoDeLocal } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { agendarLembretes, avisarPaciente, dispararEnvio } from '@/modules/notificacoes/agendar';
import { carregarPacienteDaRecepcaoParaEscrita, carregarPacienteParaEscrita, idValido } from '@/modules/pacientes/base';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { DURACAO_MAX, DURACAO_MIN, MSG_AGENDA } from './constantes';
import { lerBloqueiosSemMotivo, lerRegras, paraGeracao } from './disponibilidade';
import { dataDaAgendaValida, paraInstante, partesNoFuso } from './fuso';
import { dentroDoHorario, gerarHorarios, HORA_HHMM, regraNoLocal, sobrepoe, textoAparado, type Horario, type Intervalo, type LocalDaGeracao, type Modalidade } from './horarios';
import { linkSugerido, locaisAtivos, locaisParaAgendamento } from './locais';
import { exigirEquipe } from './papel';

/** Plano 23 (RN-421, §4.3): `solicitada` = o pedido do paciente com a chave ligada (decidido pelo gatilho appointments_regras_pedido). */
export type StatusConsulta = 'agendada' | 'confirmada' | 'cancelada' | 'realizada' | 'faltou' | 'solicitada';
export type AvisoAgenda = 'fora_do_horario' | 'dentro_de_bloqueio';
export type TenantAgenda = Pick<TenantRow, 'id' | 'fuso' | 'nomeExibicao' | 'enderecoConsultorio' | 'antecedenciaMinH' | 'cancelamentoMinH' | 'status' | 'agendamentoPublicoAtivo' | 'agendaConfirmarPedidos'>;
export type Consulta = {
  id: string;
  patientId: string;
  paciente: string;
  /** US-032: paciente que veio da página pública e ainda não teve o cadastro completado. */
  pacienteNovoPublico: boolean;
  inicio: Date;
  fim: Date;
  modalidade: Modalidade;
  linkOnline: string | null;
  status: StatusConsulta;
  origem: 'nutri' | 'paciente';
  confirmadaVia: 'whatsapp' | 'link' | null;
  /**
   * 'sistema': cancelada sozinha ao atender o pedido de exclusão (US-018, fechamento do Plano 05). Plano 23 (AG-D44): os
   * três do pedido — retirado pelo paciente, não aceito pela nutricionista e vencido — só saindo de `solicitada`.
   */
  canceladoPor: 'nutri' | 'paciente' | 'sistema' | 'pedido_desistido' | 'pedido_recusado' | 'pedido_vencido' | null;
  pedidoRemarcacaoEm: Date | null;
  remarcadaDe: string | null;
  /** Plano 23 (RN-407): nulo só na consulta anterior ao Plano 23 (o detalhe mostra "Consultório (endereço do perfil)"). */
  localId: string | null;
  /** Plano 26 (R-500): marcada pela sessão da recepção; sem a sala nos avisos, na página do link e no portal. */
  criadoPorRecepcao: boolean | null;
  /**
   * Nome e tipo do local, só nas leituras da equipe (`listarAgenda`, `buscarConsulta`/`listarConsultas` na sessão `nutri`);
   * nas outras, nulo: o portal e o link leem o local pela projeção `app_local_da_consulta` (RN-406), nunca pela tabela.
   */
  local: { nome: string; tipo: TipoDeLocal } | null;
};
/**
 * Plano 23 (RN-407): o local é obrigatório e a modalidade é o tipo dele. `modalidade`, se vier (o formulário antigo, de antes
 * do PR 2, em cache no navegador), tem de ser a do tipo do local: trocar presencial ↔ online sem trocar o local é
 * "Escolha o local.", nunca o 23503 da FK composta `(tenant_id, local_id, modalidade)`.
 */
export type EntradaConsulta = { patientId?: unknown; data: unknown; hora: unknown; duracaoMin: unknown; localId: unknown; modalidade?: unknown; linkOnline?: unknown };

export class ConsultaError extends Error {
  override name = 'ConsultaError';
  constructor(readonly erros: Record<string, string>) {
    super('Consulta inválida');
  }
}
export class ConsultaNaoEncontradaError extends Error {
  override name = 'ConsultaNaoEncontradaError';
  constructor() {
    super(MSG_AGENDA.naoEncontrada);
  }
}

type Deps = { db?: Db; now?: Date };
/**
 * RN-400: marcar e alterar pelo painel são só da equipe — a sessão da nutricionista e, Plano 26 (RN-509), a da recepção;
 * conferido antes de abrir a transação (`exigirEquipe`, `papel.ts`).
 */
export const STATUS_ATIVOS: readonly StatusConsulta[] = ['agendada', 'confirmada'];
/** O banco exige `^https://` e até 500 caracteres (appointments_link_online). */
export const linkValido = (v: string) => /^https:\/\/\S+$/.test(v) && v.length <= 500 && URL.canParse(v);
export const ehSobreposicao = (e: unknown) => exclusionViolation(e) === 'appointments_sem_sobreposicao';

/**
 * Revisão final: o Postgres põe a tupla no índice GiST e só depois procura conflitos (execIndexing.c), então duas
 * gravações de faixas que se sobrepõem ao mesmo tempo podem esperar uma pela outra — 40P01 em vez de 23P01. A transação
 * desfeita perdeu a corrida: `operacao` (a checagem e a transação inteiras) roda de novo uma vez; na nova tentativa a
 * checagem ou o EXCLUDE esperam a sobrevivente e devolvem o conflito certo. Um segundo 40P01 sobe como erro: nunca vira
 * mensagem de conflito sem a conferência.
 */
export async function repetirSeDeadlock<T>(operacao: () => Promise<T>): Promise<T> {
  try {
    return await operacao();
  } catch (e) {
    if (!deadlockDetectado(e)) throw e;
  }
  return operacao();
}

type DataValidada = Intervalo & { localId: string };
type HorarioValidado = DataValidada & { modalidade: Modalidade; linkOnline: string | null };

/** Data, hora e duração (sem banco) e a forma do local; os erros vão juntos para o formulário. */
function validarData(tenant: Pick<TenantAgenda, 'fuso'>, input: EntradaConsulta, erros: Record<string, string>, now: Date): DataValidada | null {
  const data = textoAparado(input.data);
  const hora = textoAparado(input.hora);
  if (!dataDaAgendaValida(data, hojeNoFuso(tenant.fuso, now))) erros.data = MSG_AGENDA.dataInvalida; // D22: passado vale; teto hoje + 5 anos
  if (!HORA_HHMM.test(hora)) erros.hora = MSG_AGENDA.horaInvalida;
  const duracao = Number(textoAparado(String(input.duracaoMin ?? '')));
  if (!Number.isInteger(duracao) || duracao < DURACAO_MIN || duracao > DURACAO_MAX) erros.duracaoMin = MSG_AGENDA.duracao;
  const localId = idValido(input.localId) ? input.localId : null;
  if (!localId) erros.localId = MSG_AGENDA.escolhaOLocal;
  let inicio: Date | null = null;
  if (!erros.data && !erros.hora) {
    inicio = paraInstante(data, hora, tenant.fuso);
    if (!inicio) erros.hora = MSG_AGENDA.horaInexistente;
  }
  if (Object.keys(erros).length || !inicio || !localId) return null;
  return { inicio, fim: new Date(inicio.getTime() + duracao * 60_000), localId };
}

/**
 * Na transação da gravação: o local ativo do consultório (a RLS esconde o de outro), travado `FOR SHARE` para não ser
 * arquivado entre a conferência e a gravação (ordem: paciente → local → consulta). A modalidade é o tipo do local; o link
 * da chamada, o informado ou a sala fixa do local (`linkSugerido`); no presencial, o link informado é ignorado.
 * AG-D82 (`doPaciente`, consulta de origem `paciente`): num local online com sala, sempre a sala — o link enviado é ignorado
 * sem erro (o campo é só leitura na tela; trocando de local, o gatilho `appointments_link_da_sala` grava a sala de todo modo).
 */
async function comLocal(tx: Tx, input: EntradaConsulta, d: DataValidada, doPaciente = false, papel: TenantContext['role'] = 'nutri'): Promise<HorarioValidado> {
  // Plano 26 (RN-509): a recepção só LÊ locais; `FOR SHARE` exige também a política de UPDATE (que ela não tem) e não devolveria a
  // linha. Sem a trava, o arquivamento do local entre a conferência e a gravação (a nutricionista, na outra aba) é uma janela
  // de milissegundos — a consulta fica num local arquivado, como a do paciente que escolheu o local antes de arquivarem —, e
  // a leitura é por colunas (a sala é usada aqui, no módulo, e nunca volta à tela dela).
  const consulta = tx
    .select({ id: locaisAtendimento.id, tipo: locaisAtendimento.tipo, linkSala: locaisAtendimento.linkSala })
    .from(locaisAtendimento)
    .where(and(eq(locaisAtendimento.id, d.localId), isNull(locaisAtendimento.arquivadoEm)));
  const [l] = papel === 'recepcao' ? await consulta : await consulta.for('share');
  if (!l || (input.modalidade !== undefined && input.modalidade !== l.tipo)) throw new ConsultaError({ localId: MSG_AGENDA.escolhaOLocal });
  if (l.tipo !== 'online') return { ...d, modalidade: 'presencial', linkOnline: null };
  if (doPaciente && l.linkSala) return { ...d, modalidade: 'online', linkOnline: l.linkSala };
  const link = textoAparado(input.linkOnline) || linkSugerido(l) || '';
  if (!linkValido(link)) throw new ConsultaError({ linkOnline: MSG_AGENDA.linkObrigatorio });
  return { ...d, modalidade: 'online', linkOnline: link };
}

/**
 * Plano 26 (RE-D37, revisão RLS #3): o e-mail do paciente que a recepção cadastrou não foi conferido pela nutricionista, e o
 * "Consulta marcada" de uma consulta online leva a sala (a fixa do local, que a recepção nem vê). Por isso a recepção, ao marcar
 * ou remarcar consulta ONLINE, não gera o aviso "Consulta marcada" (e-mail e push); a nutricionista envia o link dela. Presencial
 * (só endereço) e os lembretes seguem como sempre. Sem migration: a decisão é no ato de marcar, pelo papel da sessão.
 */
export const avisaMarcada = (ctx: Pick<TenantContext, 'role'>, modalidade: Modalidade): boolean => !(ctx.role === 'recepcao' && modalidade === 'online');

/** Mensagem de conflito com o nome e a hora da consulta que já ocupa o horário (só a equipe vê). */
async function mensagemDeConflito(tx: Tx, i: Intervalo, fuso: string, ignorarId?: string): Promise<string | null> {
  const [c] = await tx
    .select({ nome: patients.nome, inicio: appointments.inicio })
    .from(appointments)
    .innerJoin(patients, eq(patients.id, appointments.patientId))
    .where(and(ne(appointments.status, 'cancelada'), lt(appointments.inicio, i.fim), gt(appointments.fim, i.inicio), ignorarId ? ne(appointments.id, ignorarId) : undefined))
    .orderBy(asc(appointments.inicio))
    .limit(1);
  return c ? MSG_AGENDA.conflito(c.nome, partesNoFuso(c.inicio, fuso).hora) : null;
}

/** Plano 23: "Fora do seu horário de atendimento" é pelas regras do local da consulta (as sem local pela RN-410a). */
async function avisosDoHorario(tx: Tx, i: Intervalo & { localId: string }, fuso: string): Promise<AvisoAgenda[]> {
  // só o horário do bloqueio interessa (nunca o motivo, que a recepção não lê): a mesma leitura para os dois papéis
  const avisos: AvisoAgenda[] = [];
  const locais = paraGeracao(await locaisAtivos(tx));
  const doLocal = (await lerRegras(tx)).filter((r) => regraNoLocal(r, locais).some((d) => d.localId === i.localId));
  if (!dentroDoHorario(i, doLocal, fuso)) avisos.push('fora_do_horario');
  if ((await lerBloqueiosSemMotivo(tx, i.inicio, i.fim)).some((b) => sobrepoe(b, i))) avisos.push('dentro_de_bloqueio');
  return avisos;
}

/** Corrida perdida para outra gravação (23P01 depois da checagem): lê o conflito numa transação nova. */
async function comoConflito(ctx: TenantContext, i: Intervalo, fuso: string, db: Db, ignorarId?: string): Promise<never> {
  const msg = await withTenant(ctx, (tx) => mensagemDeConflito(tx, i, fuso, ignorarId), db);
  throw new ConsultaError({ geral: msg ?? MSG_AGENDA.ocupado });
}

/**
 * US-031 / D22: a nutricionista marca em qualquer data e horário (fora das regras ou num bloqueio, com aviso).
 * Paciente arquivado não é agendado; bloqueado/anonimizado → PacienteBloqueadoError (carregarPacienteParaEscrita).
 */
export async function agendarPelaNutri(ctx: TenantContext, tenant: TenantAgenda, input: EntradaConsulta, deps: Deps = {}): Promise<{ id: string; avisos: AvisoAgenda[] }> {
  exigirEquipe(ctx);
  const erros: Record<string, string> = {};
  const patientId = idValido(input.patientId) ? input.patientId : null;
  if (!patientId) erros.patientId = MSG_AGENDA.pacienteObrigatorio;
  const now = deps.now ?? new Date();
  const d = validarData(tenant, input, erros, now);
  if (!d || !patientId) throw new ConsultaError(erros);
  const db = deps.db ?? getDb();
  try {
    return await repetirSeDeadlock(() => withTenant(
      ctx,
      async (tx) => {
        // Plano 26 (RE-D40): a recepção trava o paciente por colunas e, se a RLS dela o esconde, é "não encontrado"
        const p = ctx.role === 'recepcao' ? await carregarPacienteDaRecepcaoParaEscrita(tx, patientId) : await carregarPacienteParaEscrita(tx, patientId);
        if (p.status !== 'ativo') throw new ConsultaError({ patientId: MSG_AGENDA.pacienteArquivado });
        const v = await comLocal(tx, input, d, false, ctx.role);
        const choque = await mensagemDeConflito(tx, v, tenant.fuso);
        if (choque) throw new ConsultaError({ geral: choque });
        const [c] = await tx
          .insert(appointments)
          .values({ tenantId: ctx.tenantId, patientId: p.id, inicio: v.inicio, fim: v.fim, modalidade: v.modalidade, localId: v.localId, linkOnline: v.linkOnline, status: 'agendada', origem: 'nutri', createdAt: now, updatedAt: now })
          .returning({ id: appointments.id, inicio: appointments.inicio }); // RNF-484 h: por colunas (a recepção também marca)
        // RN-05 / US-031: lembretes, "Consulta marcada" ao paciente e o pedido de envio já, na mesma transação
        const alvo = { tenantId: ctx.tenantId, patientId: p.id, appointmentId: c.id, inicio: c.inicio };
        await agendarLembretes(tx, alvo, tenant.fuso, now);
        if (avisaMarcada(ctx, v.modalidade)) await avisarPaciente(tx, alvo, 'consulta_marcada', now);
        await dispararEnvio(tx, ctx.tenantId);
        return { id: c.id, avisos: await avisosDoHorario(tx, v, tenant.fuso) };
      },
      db,
    ));
  } catch (e) {
    if (ehSobreposicao(e)) return comoConflito(ctx, d, tenant.fuso, db);
    throw e;
  }
}

/**
 * A consulta travada para escrita, sem `motivo_cancelamento` (Plano 26, RE-D44, RNF-484 h): o motivo é só da nutricionista e
 * as funções da agenda que a recepção alcança nunca o carregam; quem precisa dele (`motivoDoCancelamentoDaNutri`) o lê à parte.
 */
export type ConsultaTravada = Omit<AppointmentRow, 'motivoCancelamento' | 'linkOnline'>;
/**
 * Lista de INCLUSÃO (revisão RLS): coluna nova de `appointments` só entra aqui depois de decidida para a recepção. Sem
 * `link_online` (RN-509, revisão RLS #1 do PR #100): nenhuma trava de escrita lê a sala; quem precisa do link o lê à parte.
 */
export const COLUNAS_SEM_MOTIVO = {
  id: appointments.id,
  tenantId: appointments.tenantId,
  patientId: appointments.patientId,
  inicio: appointments.inicio,
  fim: appointments.fim,
  modalidade: appointments.modalidade,
  status: appointments.status,
  origem: appointments.origem,
  confirmadaVia: appointments.confirmadaVia,
  canceladoPor: appointments.canceladoPor,
  canceladaEm: appointments.canceladaEm,
  pedidoRemarcacaoEm: appointments.pedidoRemarcacaoEm,
  remarcadaDe: appointments.remarcadaDe,
  presencaEm: appointments.presencaEm,
  createdAt: appointments.createdAt,
  updatedAt: appointments.updatedAt,
  localId: appointments.localId,
  criadoPorRecepcao: appointments.criadoPorRecepcao, // só o marcador (R-500); a recepção pode lê-lo, não o muda
};

/** Consulta travada para escrita; outro tenant ou outro paciente (RLS) → não encontrada. */
export async function lerConsultaParaEscrita(tx: Tx, id: string): Promise<ConsultaTravada> {
  if (!idValido(id)) throw new ConsultaNaoEncontradaError();
  const [c] = await tx.select(COLUNAS_SEM_MOTIVO).from(appointments).where(eq(appointments.id, id)).for('update');
  if (!c) throw new ConsultaNaoEncontradaError();
  return c;
}

/**
 * D17: "Alterar data e hora" pela nutricionista — a mesma consulta. Se o início muda, volta a "agendada" e
 * perde a confirmação e o pedido de remarcação (eram do horário antigo); mudar só a duração, a modalidade
 * ou o link mantém a situação (R3). Ordem das travas: paciente → local → consulta. Plano 23: o local entra na alteração
 * (RN-407; a consulta antiga sem local ganha o escolhido); o link vazio de uma consulta online é a sala do local, nunca o
 * link que a consulta tinha (o formulário só reapresenta o link gravado com o mesmo local). AG-D82: na consulta marcada pelo
 * paciente, num local online com sala, o link é a sala (o enviado é ignorado; o campo é só leitura na tela).
 */
export async function moverConsulta(ctx: TenantContext, tenant: TenantAgenda, id: string, input: EntradaConsulta, deps: Deps = {}): Promise<{ avisos: AvisoAgenda[] }> {
  exigirEquipe(ctx);
  const erros: Record<string, string> = {};
  const now = deps.now ?? new Date();
  const d = validarData(tenant, input, erros, now);
  if (!d) throw new ConsultaError(erros);
  const db = deps.db ?? getDb();
  try {
    return await repetirSeDeadlock(() => withTenant(
      ctx,
      async (tx) => {
        if (!idValido(id)) throw new ConsultaNaoEncontradaError();
        // `origem`: nenhuma escrita do app a muda depois de gravada; lida antes da trava (ordem paciente → local → consulta)
        // `temLink`: só se há link (nunca o link): a recepção não seleciona `link_online` (RN-509, revisão RLS #1)
        const [antes] = await tx.select({ patientId: appointments.patientId, origem: appointments.origem, localId: appointments.localId, temLink: sql<boolean>`${appointments.linkOnline} is not null` }).from(appointments).where(eq(appointments.id, id));
        if (!antes) throw new ConsultaNaoEncontradaError();
        if (ctx.role === 'recepcao') await carregarPacienteDaRecepcaoParaEscrita(tx, antes.patientId);
        else await carregarPacienteParaEscrita(tx, antes.patientId);
        // a recepção não vê o link da consulta (a tela o devolve vazio): no mesmo local, vazio = o link que já estava, nunca a sala.
        // Mantém-se SEM ler o link: um https qualquer só para passar na validação de `comLocal`, e o UPDATE não grava o link.
        const manterLink = ctx.role === 'recepcao' && !textoAparado(input.linkOnline) && input.localId === antes.localId && antes.temLink;
        const entrada = manterLink ? { ...input, linkOnline: 'https://mantido.invalid' } : input;
        const v = await comLocal(tx, entrada, d, antes.origem === 'paciente', ctx.role);
        const c = await lerConsultaParaEscrita(tx, id);
        // Plano 23 (§4.3): o pedido (`solicitada`) não se altera — aceitar ou recusar antes
        if (!STATUS_ATIVOS.includes(c.status as StatusConsulta)) throw new ConsultaError({ geral: MSG_AGENDA.naoAlteravel });
        const choque = await mensagemDeConflito(tx, v, tenant.fuso, id);
        if (choque) throw new ConsultaError({ geral: choque });
        const inicioMudou = v.inicio.getTime() !== c.inicio.getTime();
        const horarioNovo = inicioMudou ? { status: 'agendada', confirmadaVia: null, pedidoRemarcacaoEm: null } : {};
        await tx
          .update(appointments)
          .set({ inicio: v.inicio, fim: v.fim, modalidade: v.modalidade, localId: v.localId, linkOnline: manterLink && v.modalidade === 'online' ? undefined : v.linkOnline, ...horarioNovo, updatedAt: now })
          .where(eq(appointments.id, id));
        if (inicioMudou) {
          // R3 / D17: lembretes do horário novo como linhas novas (os pendentes do horário antigo viram ignorados
          // `consulta_remarcada`; os já enviados ficam como estão: linha enviada é imutável, D6), "Consulta marcada"
          // ao paciente e o pedido de envio já. Mudar só a duração, a modalidade ou o link não passa por aqui: os
          // pendentes saem com os dados novos, lidos no envio.
          const alvo = { tenantId: ctx.tenantId, patientId: c.patientId, appointmentId: id, inicio: v.inicio };
          await agendarLembretes(tx, alvo, tenant.fuso, now);
          if (avisaMarcada(ctx, v.modalidade)) await avisarPaciente(tx, alvo, 'consulta_marcada', now);
          await dispararEnvio(tx, ctx.tenantId);
        }
        return { avisos: await avisosDoHorario(tx, v, tenant.fuso) };
      },
      db,
    ));
  } catch (e) {
    if (ehSobreposicao(e)) return comoConflito(ctx, d, tenant.fuso, db, id);
    throw e;
  }
}

/**
 * Plano 26 (RNF-484 h): por colunas, nunca `appointments` inteira — a recepção lê estas leituras e `motivo_cancelamento` é só
 * da nutricionista (RE-D44). É o que `comoConsulta` usa, nada mais.
 */
const COLUNAS_DA_CONSULTA = {
  id: appointments.id,
  patientId: appointments.patientId,
  inicio: appointments.inicio,
  fim: appointments.fim,
  modalidade: appointments.modalidade,
  linkOnline: appointments.linkOnline,
  status: appointments.status,
  origem: appointments.origem,
  confirmadaVia: appointments.confirmadaVia,
  canceladoPor: appointments.canceladoPor,
  pedidoRemarcacaoEm: appointments.pedidoRemarcacaoEm,
  remarcadaDe: appointments.remarcadaDe,
  localId: appointments.localId,
  criadoPorRecepcao: appointments.criadoPorRecepcao,
};
/**
 * Plano 26 (RN-509, revisão RLS #1): `semLink` — a recepção nunca seleciona `link_online` (pode ser a sala fixa do local, que não
 * sai do módulo): a coluna vem como `null`. Os dois formatos têm o mesmo tipo.
 */
const colunas = (semLink: boolean) => ({
  c: semLink ? { ...COLUNAS_DA_CONSULTA, linkOnline: sql<string | null>`null` } : COLUNAS_DA_CONSULTA,
  paciente: patients.nome,
  origemPaciente: patients.origem,
  nascimento: patients.dataNascimento,
});
/** Plano 23: o nome e o tipo do local, só nas leituras da equipe (`locais_atendimento` é staff_only, RN-406). */
const colunasComLocal = (semLink: boolean) => ({ ...colunas(semLink), localNome: locaisAtendimento.nome, localTipo: locaisAtendimento.tipo });
const doLocal = and(eq(locaisAtendimento.tenantId, appointments.tenantId), eq(locaisAtendimento.id, appointments.localId));
type Linha = { c: { [K in keyof typeof COLUNAS_DA_CONSULTA]: AppointmentRow[K] }; paciente: string; origemPaciente: string; nascimento: string | null; localNome?: string | null; localTipo?: LocalRow['tipo'] | null };
const comoConsulta = ({ c, paciente, origemPaciente, nascimento, localNome, localTipo }: Linha): Consulta => ({
  id: c.id,
  patientId: c.patientId,
  paciente,
  pacienteNovoPublico: origemPaciente === 'agendamento_publico' && !nascimento,
  inicio: c.inicio,
  fim: c.fim,
  modalidade: c.modalidade as Modalidade,
  linkOnline: c.linkOnline,
  status: c.status as StatusConsulta,
  origem: c.origem as Consulta['origem'],
  confirmadaVia: c.confirmadaVia as Consulta['confirmadaVia'],
  canceladoPor: c.canceladoPor as Consulta['canceladoPor'],
  pedidoRemarcacaoEm: c.pedidoRemarcacaoEm,
  remarcadaDe: c.remarcadaDe,
  localId: c.localId,
  criadoPorRecepcao: c.criadoPorRecepcao,
  local: localNome && localTipo ? { nome: localNome, tipo: localTipo as TipoDeLocal } : null,
});

/** D10: a agenda (nome, hora, situação) não é leitura auditada — mesmo critério da lista de pacientes. Só a equipe. */
export async function listarAgenda(ctx: TenantContext, de: Date, ate: Date, db: Db = getDb()): Promise<Consulta[]> {
  return withTenant(ctx, (tx) => listarAgendaNaTransacao(tx, de, ate, { semLink: ctx.role === 'recepcao' }), db);
}

/** listarAgenda dentro de uma transação já aberta (o Início lê tudo numa só). Só na sessão da equipe (lê o local). */
export async function listarAgendaNaTransacao(tx: Tx, de: Date, ate: Date, o: { semLink?: boolean } = {}): Promise<Consulta[]> {
  const rs = await tx
    .select(colunasComLocal(o.semLink ?? false))
    .from(appointments)
    .innerJoin(patients, eq(patients.id, appointments.patientId))
    .leftJoin(locaisAtendimento, doLocal)
    .where(and(lt(appointments.inicio, ate), gt(appointments.fim, de)))
    .orderBy(asc(appointments.inicio));
  return rs.map(comoConsulta);
}

/**
 * Listas do painel (pendências, novidades) e do portal: mesmo formato da agenda, com o nome numa consulta só; sem leitura
 * auditada (D10). O local (nome e tipo) só na sessão `nutri`.
 */
export async function listarConsultas(ctx: TenantContext, onde: SQL | undefined, o: { ordem: 'asc' | 'desc'; limite: number }, db: Db = getDb()): Promise<Consulta[]> {
  return withTenant(ctx, (tx) => listarConsultasNaTransacao(tx, onde, { ...o, comLocal: ctx.role === 'nutri' || ctx.role === 'recepcao', semLink: ctx.role === 'recepcao' }), db);
}

export async function listarConsultasNaTransacao(tx: Tx, onde: SQL | undefined, o: { ordem: 'asc' | 'desc'; limite: number; comLocal?: boolean; semLink?: boolean }): Promise<Consulta[]> {
  const base = o.comLocal
    ? tx.select(colunasComLocal(o.semLink ?? false)).from(appointments).innerJoin(patients, eq(patients.id, appointments.patientId)).leftJoin(locaisAtendimento, doLocal)
    : tx.select(colunas(o.semLink ?? false)).from(appointments).innerJoin(patients, eq(patients.id, appointments.patientId));
  const rs = await base
    .where(onde)
    .orderBy(o.ordem === 'asc' ? asc(appointments.inicio) : desc(appointments.inicio))
    .limit(o.limite);
  return rs.map(comoConsulta);
}

/**
 * Plano 26 (RN-515): as consultas de um paciente, da mais recente para a mais antiga (a aba "Consultas" do cadastro da
 * recepção): a lista da agenda filtrada, sem leitura auditada (D10). Só a equipe (RN-509: nutricionista e recepção).
 */
export async function consultasDoPaciente(ctx: TenantContext, patientId: string, limite = 100, db: Db = getDb()): Promise<Consulta[]> {
  exigirEquipe(ctx);
  if (!idValido(patientId)) return [];
  return listarConsultas(ctx, eq(appointments.patientId, patientId), { ordem: 'desc', limite }, db);
}

/** A consulta; o local (nome e tipo) só na sessão `nutri` (o portal lê pela projeção). */
export async function buscarConsulta(ctx: TenantContext, id: string, db: Db = getDb()): Promise<Consulta | null> {
  if (!idValido(id)) return null;
  const [r] = await withTenant(ctx, (tx) => listarConsultasNaTransacao(tx, eq(appointments.id, id), { ordem: 'asc', limite: 1, comLocal: ctx.role === 'nutri' || ctx.role === 'recepcao', semLink: ctx.role === 'recepcao' }), db);
  return r ?? null;
}

/**
 * Revisão final: o motivo que a nutricionista escreveu ao cancelar ("Só você vê." no formulário), para a página da consulta
 * no painel. Só dela: sessão de outro papel é erro de programação; o motivo do paciente ("Remarcada pelo paciente") não
 * entra. Nunca vai para o link da consulta, e-mail, WhatsApp, PWA nem para a exportação (exportacao-job leva só o do
 * paciente). Leitura da agenda: sem auditRead (D10). Plano 23 (AG-D23): também o motivo da recusa de um pedido
 * (`pedido_recusado`), que só a nutricionista vê.
 */
export async function motivoDoCancelamentoDaNutri(ctx: TenantContext, id: string, db: Db = getDb()): Promise<string | null> {
  if (ctx.role !== 'nutri') throw new Error('o motivo do cancelamento é só da nutricionista');
  if (!idValido(id)) return null;
  const [r] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ motivo: appointments.motivoCancelamento })
        .from(appointments)
        .where(and(eq(appointments.id, id), eq(appointments.status, 'cancelada'), inArray(appointments.canceladoPor, ['nutri', 'pedido_recusado']))),
    db,
  );
  return r?.motivo ?? null;
}

/**
 * D11: horários livres no contexto `publico` (sem ator): lê regras, bloqueios e só início/fim das consultas
 * não canceladas, e devolve só intervalos — nunca quem ocupa. A margem de 8 h depois de `ate` pega
 * bloqueio/consulta que começa depois do fim da janela mas cruza o último horário.
 * Plano 23 (RN-409, RN-410a, AG-D62): os locais vêm da projeção `app_locais_para_agendamento()` (todos os ativos, sem a sala);
 * cada regra vale no local da RN-410a e só os locais com "Aceita agendamento pelo paciente" oferecem horário (recorte depois
 * da atribuição); os pedidos da pessoa nova aguardando também ocupam (`app_pedidos_aguardando`, só intervalos). `localId`
 * recorta um local. Cada horário leva só `inicio`, `fim`, `modalidades` e `localId` (CS-401).
 */
export async function horariosLivres(tenant: Pick<TenantAgenda, 'id' | 'fuso'>, de: Date, ate: Date, opts: { db?: Db; ignorarConsultaId?: string; localId?: string } = {}): Promise<Horario[]> {
  const margem = new Date(ate.getTime() + 8 * 3_600_000);
  return withTenant(
    { tenantId: tenant.id, role: 'publico' },
    async (tx) => {
      const regras = await lerRegras(tx);
      const locais: LocalDaGeracao[] = (await locaisParaAgendamento(tx)).map((l) => ({ id: l.id, tipo: l.tipo, principal: l.principal, agendamentoOnline: l.agendamentoOnline }));
      const bloqueios = await lerBloqueiosSemMotivo(tx, de, margem);
      const ocupadas = await tx
        .select({ id: appointments.id, inicio: appointments.inicio, fim: appointments.fim })
        .from(appointments)
        .where(and(ne(appointments.status, 'cancelada'), lt(appointments.inicio, margem), gt(appointments.fim, de)));
      const aguardando = await tx.execute<{ inicio: Date | string; fim: Date | string }>(sql`select lower(r) as inicio, upper(r) as fim from app_pedidos_aguardando(${de}, ${margem}) as t(r)`);
      const ocupados: Intervalo[] = [
        ...ocupadas.filter((o) => o.id !== opts.ignorarConsultaId).map(({ inicio, fim }) => ({ inicio, fim })),
        ...aguardando.rows.map((r) => ({ inicio: new Date(r.inicio), fim: new Date(r.fim) })),
      ];
      const hs = gerarHorarios({ regras, locais, bloqueios, ocupados, de, ate, fuso: tenant.fuso, soAgendamentoOnline: true });
      return opts.localId ? hs.filter((h) => h.localId === opts.localId) : hs;
    },
    opts.db ?? getDb(),
  );
}
