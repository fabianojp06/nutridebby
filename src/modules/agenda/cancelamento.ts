import { and, asc, eq, gt, inArray } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { appointments, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getEnv } from '@/env';
import { normalizarTexto } from '@/lib/text';
import { avisarPaciente, cancelarLembretes, dispararEnvio } from '@/modules/notificacoes/agendar';
import { primeiroNome } from '@/modules/notificacoes/mensagens';
import { carregarPacienteParaEscrita, idValido } from '@/modules/pacientes/base';
import { conferirAguardando, escolherHorario, gravarConsultaDoPaciente, localRecusado, travarPedidosDoTenant } from './agendamento-paciente';
import { avisarNutri, avisarNutriDaConsulta } from './aviso-nutri';
import { MSG_AGENDA } from './constantes';
import { ConsultaError, ConsultaNaoEncontradaError, ehSobreposicao, lerConsultaParaEscrita, type ConsultaTravada, repetirSeDeadlock, STATUS_ATIVOS, type StatusConsulta, type TenantAgenda } from './consultas';
import { noInicioDoLink, normalizarEmailDoLink } from './link-consulta';
import { exigirEquipe } from './papel';
import { STATUS_OCUPA } from './status';

/**
 * `inicioDoLink` (D20, revisão da T5): o início que o link assinado carrega — ou o do lembrete do WhatsApp respondido
 * com "1"/"2" (T12). A ação só vale se a consulta ainda está nesse início — conferido sob a trava da consulta (a página
 * confere antes, mas a nutricionista pode mudar o horário entre abrir o link e clicar).
 * `naMesmaTransacao` (T12, WhatsApp): roda na transação da ação, com as mesmas travas (paciente → consulta), quando a
 * ação vale para o paciente — presença confirmada (agora ou antes) ou pedido de remarcação registrado (agora ou antes):
 * é onde o webhook grava a resposta ao paciente, que só existe se a ação valeu. `mudou` (code-review do PR #7): a ação
 * mudou a consulta agora (confirmou, desfez o pedido em aberto, registrou um pedido novo) — o webhook decide o que
 * responder com ele (`respostasDevidas`, com teto por horário da consulta: D16 ★).
 * `emailDoLink` (decisão do dono, fechamento): o e-mail (normalizado) com que o link assinado conferiu. Sob a trava do
 * paciente, a ação confere de novo — a nutricionista pode corrigir o e-mail entre abrir o link e clicar.
 */
type Deps = { db?: Db; now?: Date; appUrl?: string; inicioDoLink?: Date; emailDoLink?: string; naMesmaTransacao?: (tx: Tx, c: ConsultaTravada, mudou: boolean) => Promise<void> };

/** D20: a consulta mudou de horário depois de o link sair — o link antigo expirou para ela ("Este link expirou."). */
export class ConsultaMudouError extends Error {
  override name = 'ConsultaMudouError';
}

/** D20 + decisão do dono: o e-mail do paciente mudou depois de o link sair — o link foi revogado ("Link inválido."). */
export class LinkRevogadoError extends Error {
  override name = 'LinkRevogadoError';
}

const ativa = (status: string) => STATUS_ATIVOS.includes(status as StatusConsulta);

function conferirEmailDoLink(email: string, deps: Deps): void {
  if (deps.emailDoLink !== undefined && normalizarEmailDoLink(email) !== deps.emailDoLink) throw new LinkRevogadoError();
}

function conferirInicioDoLink(c: ConsultaTravada, deps: Deps): void {
  if (deps.inicioDoLink && !noInicioDoLink(c.inicio, deps.inicioDoLink)) throw new ConsultaMudouError();
}

/** RN-04: o paciente cancela ou remarca até `cancelamento_min_h` antes do início (no limite exato, ainda pode). */
export function podeAlterarPeloPaciente(inicio: Date, cancelamentoMinH: number, agora: Date): boolean {
  return inicio.getTime() - agora.getTime() >= cancelamentoMinH * 3_600_000;
}

/**
 * RN-08 / US-018 (rodada 1 do /code-review): paciente arquivado, bloqueado ou anonimizado não age pela agenda (link,
 * WhatsApp, PWA). Trava o paciente (`FOR SHARE`) antes da consulta — a mesma ordem de moverConsulta (paciente → consulta).
 * Devolve o nome (aviso à nutricionista) ou null.
 */
async function pacienteAtivo(tx: Tx, ctx: TenantContext, deps: Deps): Promise<{ nome: string } | null> {
  if (ctx.role !== 'paciente' || !ctx.patientId) throw new Error('ação do paciente exige sessão de paciente');
  const [p] = await tx.select({ nome: patients.nome, email: patients.email, status: patients.status, anonimizadoEm: patients.anonimizadoEm }).from(patients).where(eq(patients.id, ctx.patientId)).for('share');
  if (p) conferirEmailDoLink(p.email, deps);
  return p && p.status === 'ativo' && !p.anonimizadoEm ? { nome: p.nome } : null;
}

/**
 * Rodada 1 da T7: o caminho da nutricionista também trava o paciente ANTES da consulta — a ordem de remarcarComoPaciente
 * e moverConsulta. Sem isso, a consulta ficava travada e o INSERT em `notifications` (FK → `FOR KEY SHARE` no paciente)
 * esperava o paciente que a remarcação já segurava: deadlock (40P01). `FOR KEY SHARE` (a trava da própria FK), sem
 * `carregarPacienteParaEscrita`: a nutricionista cancela também consulta de paciente bloqueado ou anonimizado.
 */
export async function travarPacienteDaConsulta(tx: Tx, id: string): Promise<string> {
  if (!idValido(id)) throw new ConsultaNaoEncontradaError();
  const [c] = await tx.select({ patientId: appointments.patientId }).from(appointments).where(eq(appointments.id, id));
  if (!c) throw new ConsultaNaoEncontradaError();
  await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, c.patientId)).for('key share');
  return c.patientId;
}

/**
 * US-033 / RN-04: a nutricionista cancela a qualquer momento; o paciente, dentro do prazo e se ativo (RN-08). O paciente
 * recebe o aviso (só de consulta que ainda não começou); quando é ele quem cancela, a nutricionista também (D18).
 */
export async function cancelarConsulta(ctx: TenantContext, tenant: TenantAgenda, id: string, o: { por: 'nutri' | 'paciente'; motivo?: unknown }, deps: Deps = {}): Promise<void> {
  // Plano 26 (RN-509): a recepção cancela "pelo consultório" (`cancelado_por = 'nutri'`), sem motivo — o gatilho dela fixa a coluna
  if (o.por === 'nutri') exigirEquipe(ctx, 'cancelar como o consultório exige sessão da nutricionista ou da recepção');
  const recepcao = ctx.role === 'recepcao';
  const motivo = recepcao ? '' : normalizarTexto(o.motivo);
  if (motivo.length > 300) throw new ConsultaError({ motivo: MSG_AGENDA.motivoCancelamentoLongo });
  const agora = deps.now ?? new Date();
  await withTenant(
    ctx,
    async (tx) => {
      // travas: paciente → consulta, nos dois caminhos
      const paciente = o.por === 'paciente' ? await pacienteAtivo(tx, ctx, deps) : null;
      if (o.por === 'paciente' && !paciente) throw new ConsultaError({ geral: MSG_AGENDA.foraDoPrazo }); // RN-08
      const travado = o.por === 'paciente' ? ctx.patientId : await travarPacienteDaConsulta(tx, id);
      const c = await lerConsultaParaEscrita(tx, id); // RLS: o paciente só alcança a própria
      if (c.patientId !== travado) throw new ConsultaNaoEncontradaError(); // não acontece (patient_id não muda); se mudar, não segue sem a trava certa
      conferirInicioDoLink(c, deps);
      if (!ativa(c.status)) throw new ConsultaError({ geral: MSG_AGENDA.naoCancelavel });
      if (o.por === 'paciente' && !podeAlterarPeloPaciente(c.inicio, tenant.cancelamentoMinH, agora)) throw new ConsultaError({ geral: MSG_AGENDA.foraDoPrazo });
      await tx
        .update(appointments)
        .set({ status: 'cancelada', canceladoPor: o.por, canceladaEm: agora, ...(recepcao ? {} : { motivoCancelamento: motivo || null }), pedidoRemarcacaoEm: null, updatedAt: agora })
        .where(eq(appointments.id, id));
      await cancelarLembretes(tx, id, agora);
      await avisarPaciente(tx, { tenantId: ctx.tenantId, patientId: c.patientId, appointmentId: id, inicio: c.inicio }, 'consulta_cancelada', agora);
      if (paciente) await avisarNutriDaConsulta(tx, tenant, { id, inicio: c.inicio, paciente: paciente.nome }, 'cancelada', deps.appUrl ?? getEnv().APP_URL);
      await dispararEnvio(tx, ctx.tenantId);
    },
    deps.db ?? getDb(),
  );
}

/**
 * US-018 + decisão do dono (fechamento do Plano 05): ao atender o pedido de exclusão, as consultas FUTURAS ativas do
 * paciente são canceladas na transação do pedido — pelo "sistema", sem motivo e SEM aviso ao paciente (nada de
 * avisarPaciente: nenhum "Consulta cancelada"); o que ainda não saiu delas vira "ignorada" sem texto cifrado
 * (cancelarLembretes, R11) e a nutricionista recebe UM aviso (D18; só o primeiro nome e quantas, sem dado de saúde).
 * Quem chama já segura o paciente (`carregarPacienteParaEscrita`): travas paciente → consultas (por id) → notificações.
 * As escritas em `appointments` são auditadas pelo gatilho (entidade "agenda"), com o ator do pedido. Devolve quantas.
 * Plano 23 (RN-422, §4.3, critério do /code-review do #59): o pedido (`solicitada`) futuro também é cancelado, com o mesmo
 * `sistema` — o gatilho appointments_regras_pedido só aceita esse par na sessão `nutri` com o titular já `bloqueado`
 * (`atenderPedidoExclusao` bloqueia antes) — e libera o horário.
 */
export async function cancelarFuturasPelaExclusao(tx: Tx, o: { tenantId: string; patientId: string; nome: string }, agora: Date): Promise<number> {
  const futuras = await tx
    .select({ id: appointments.id })
    .from(appointments)
    .where(and(eq(appointments.patientId, o.patientId), inArray(appointments.status, [...STATUS_OCUPA]), gt(appointments.inicio, agora)))
    .orderBy(asc(appointments.id))
    .for('update');
  if (!futuras.length) return 0;
  const ids = futuras.map((f) => f.id);
  await tx
    .update(appointments)
    .set({ status: 'cancelada', canceladoPor: 'sistema', canceladaEm: agora, motivoCancelamento: null, pedidoRemarcacaoEm: null, updatedAt: agora })
    .where(inArray(appointments.id, ids));
  await cancelarLembretes(tx, ids, agora);
  await avisarNutri(tx, o.tenantId, (para) => ({ tipo: 'exclusao_consultas_canceladas', para, paciente: primeiroNome(o.nome), quantidade: ids.length }));
  return ids.length;
}

/**
 * US-033 / D17: o paciente remarca = cancela a antiga e cria a nova (`remarcada_de`) numa transação; o horário
 * novo é validado ignorando a própria consulta. Travas: paciente → consulta (mesma ordem de moverConsulta).
 * Review Focus 6 (rodada 1): `escolherHorario` abre a própria transação (contexto publico) — por isso roda ANTES desta,
 * nunca dentro (seria uma segunda conexão com a trava do paciente e da consulta presa; pool max: 10). Dentro, o
 * EXCLUDE revalida o horário (outro paciente pode ter marcado no meio: "Esse horário acabou de ser ocupado").
 * Plano 23 (US-403): o horário novo vem com o local (`localId`); trocar de local na remarcação vale. O pedido (`solicitada`)
 * não remarca (desiste e pede outro, AG-D24). Trava do tenant no começo, antes da do paciente (AG-D65).
 */
export async function remarcarComoPaciente(ctx: TenantContext, tenant: TenantAgenda, id: string, novo: { inicio: unknown; localId: unknown }, deps: Deps = {}): Promise<{ id: string; inicio: Date }> {
  if (ctx.role !== 'paciente' || !ctx.patientId) throw new Error('remarcarComoPaciente exige sessão de paciente');
  if (tenant.status !== 'ativa') throw new ConsultaError({ geral: MSG_AGENDA.contaIndisponivel });
  const db = deps.db ?? getDb();
  const agora = deps.now ?? new Date();
  try {
    // 40P01 na corrida do EXCLUDE: a escolha do horário e a transação de novo, uma vez (repetirSeDeadlock)
    return await repetirSeDeadlock(async () => {
      const h = await escolherHorario(tenant, novo.inicio, novo.localId, agora, { db, ignorarConsultaId: id });
      return withTenant(
        ctx,
        async (tx) => {
          await travarPedidosDoTenant(tx, tenant.id); // Plano 23 (AG-D65): tenant → paciente → consulta
          const p = await carregarPacienteParaEscrita(tx, ctx.patientId!); // bloqueado/anonimizado → PacienteBloqueadoError
          conferirEmailDoLink(p.email, deps);
          if (p.status !== 'ativo') throw new ConsultaError({ geral: MSG_AGENDA.naoAgendavel }); // RN-08
          const c = await lerConsultaParaEscrita(tx, id);
          conferirInicioDoLink(c, deps);
          if (!ativa(c.status)) throw new ConsultaError({ geral: MSG_AGENDA.naoAlteravel });
          if (!podeAlterarPeloPaciente(c.inicio, tenant.cancelamentoMinH, agora)) throw new ConsultaError({ geral: MSG_AGENDA.foraDoPrazo });
          await tx
            .update(appointments)
            .set({ status: 'cancelada', canceladoPor: 'paciente', canceladaEm: agora, motivoCancelamento: 'Remarcada pelo paciente', pedidoRemarcacaoEm: null, updatedAt: agora })
            .where(eq(appointments.id, id));
          await cancelarLembretes(tx, id, agora);
          await conferirAguardando(tx, h); // Plano 23 (RN-425): pedido de pessoa nova aguardando no horário novo
          // Plano 23 (AG-D24): o cancelamento acima liga o marcador da remarcação; a nova nasce agendada mesmo com a chave ligada
          const nova = await gravarConsultaDoPaciente(tx, tenant, p, h, { agora, appUrl: deps.appUrl ?? getEnv().APP_URL, evento: 'remarcada', remarcadaDe: id });
          return { id: nova.id, inicio: h.inicio };
        },
        db,
      );
    });
  } catch (e) {
    if (ehSobreposicao(e)) throw new ConsultaError({ inicio: MSG_AGENDA.ocupado });
    if (localRecusado(e)) throw new ConsultaError({ inicio: MSG_AGENDA.indisponivel }); // Plano 23: local mudou no meio (portal e link)
    throw e;
  }
}

/**
 * US-035: "1" no WhatsApp ou "Confirmar presença" no link. Idempotente; só antes do início e só de paciente ativo (RN-08).
 * Confirmar desfaz o pedido de remarcação em aberto — também quando a consulta já estava "confirmada" ("1" → "2" → "1",
 * code-review do PR #7): a via da confirmação não muda e o resultado continua "ja_confirmada".
 */
export async function confirmarPresenca(ctx: TenantContext, id: string, via: 'whatsapp' | 'link', deps: Deps = {}): Promise<'confirmada' | 'ja_confirmada' | 'nao_confirmavel'> {
  const agora = deps.now ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      if (!(await pacienteAtivo(tx, ctx, deps))) return 'nao_confirmavel';
      const c = await lerConsultaParaEscrita(tx, id);
      conferirInicioDoLink(c, deps);
      if (!ativa(c.status) || c.inicio.getTime() <= agora.getTime()) return 'nao_confirmavel';
      if (c.status === 'confirmada') {
        const desfezPedido = !!c.pedidoRemarcacaoEm;
        if (desfezPedido) await tx.update(appointments).set({ pedidoRemarcacaoEm: null, updatedAt: agora }).where(eq(appointments.id, id));
        await deps.naMesmaTransacao?.(tx, c, desfezPedido);
        return 'ja_confirmada';
      }
      await tx.update(appointments).set({ status: 'confirmada', confirmadaVia: via, pedidoRemarcacaoEm: null, updatedAt: agora }).where(eq(appointments.id, id));
      await deps.naMesmaTransacao?.(tx, c, true);
      return 'confirmada';
    },
    deps.db ?? getDb(),
  );
}

/**
 * US-035 "Preciso remarcar": marca o pedido e avisa a nutricionista — uma vez por pedido (repetir não avisa de novo; um
 * pedido novo depois de o "1" desfazer o anterior avisa); só paciente ativo.
 */
export async function pedirRemarcacao(ctx: TenantContext, tenant: TenantAgenda, id: string, deps: Deps = {}): Promise<boolean> {
  const agora = deps.now ?? new Date();
  return withTenant(
    ctx,
    async (tx) => {
      const paciente = await pacienteAtivo(tx, ctx, deps);
      if (!paciente) return false;
      const c = await lerConsultaParaEscrita(tx, id);
      conferirInicioDoLink(c, deps);
      if (!ativa(c.status) || c.inicio.getTime() <= agora.getTime()) return false;
      if (c.pedidoRemarcacaoEm) {
        await deps.naMesmaTransacao?.(tx, c, false); // já pedido (pelo link ou antes): a nutricionista não é avisada de novo
        return false;
      }
      await tx.update(appointments).set({ pedidoRemarcacaoEm: agora, updatedAt: agora }).where(eq(appointments.id, id));
      await avisarNutriDaConsulta(tx, tenant, { id, inicio: c.inicio, paciente: paciente.nome }, 'pedido_remarcacao', deps.appUrl ?? getEnv().APP_URL);
      await deps.naMesmaTransacao?.(tx, c, true);
      return true;
    },
    deps.db ?? getDb(),
  );
}
