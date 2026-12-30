import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import { consultaDireta, em, localPrincipal, SP, tenantAgenda } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { ctxPaciente, emailsNaFila, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../test/planos';
import { pacienteComConta } from '../../../test/portal';
import { conexaoCom, esperarTravaDe, pedidoDoPaciente, SNAPSHOT } from '../../../test/questionarios';
import { closeDb } from '@/db/client';
import { appointments, consultations, notifications, questionarioEnvios, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import type { EmailJobData } from '@/email/types';
import { getBoss, stopBoss } from '@/jobs/boss';
import { QUEUES } from '@/jobs/queues';
import { moverConsulta } from '@/modules/agenda/consultas';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { listAccessHistory, rotuloDaAcao } from '@/modules/plataforma/audit';
import { consultaDoLote, LOTE_POR_TENANT, processarQuestionariosAutomaticos, type ResultadoAutomatico } from './automatico-job';
import { NOME_QUESTIONARIO_PADRAO } from './constantes';
import { cancelarEnvio, enviarQuestionario } from './envios';
import { configurarEnvioAutomatico, listarQuestionarios, modeloAutomaticoNaTransacao } from './modelos';

/**
 * Plano 27, Tarefa 5 (RN-533 a RN-535, spec §4.8, QP-D52, QP-D53, RN-559, R-523): a fila `questionarios-automaticos` —
 * criar (janela, regras `primeira`/`todas`, um por paciente, lote, avisos só com a linha devolvida), expirar, cancelar,
 * remarcar e realinhar, a concorrência com o bloqueio e com o envio manual, e o fuso. Cada rodada fica no tenant do teste
 * (`tenantId`): o banco é dividido com os outros arquivos.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const APP_URL = 'https://nutri.exemplo.com';
const MIN = 60_000;
const H = 60 * MIN;
const DIA = 24 * H;
const rodar = (C: TenantDeTeste, agora = new Date()) => processarQuestionariosAutomaticos(app.db, agora, { appUrl: APP_URL, tenantId: C.tenantId });

type Cenario = TenantDeTeste & { modeloId: string };
/** Consultório com o "Questionário pré-consulta" (a primeira leitura cria); `quando` nulo = envio automático desligado. */
async function cenario(quando: 'primeira' | 'todas' | null = 'todas', dias = 2): Promise<Cenario> {
  const T = await novoTenant(app.db);
  const [padrao] = await listarQuestionarios(T.ctx, app.db);
  if (quando) await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId: padrao.id, quando, dias }, { db: app.db });
  return { ...T, modeloId: padrao.id };
}
/** Consulta de 30 min daqui a `ms` (cada teste escolhe horários que não se sobrepõem: o EXCLUDE da agenda é por tenant). */
const consulta = (C: TenantDeTeste, patientId: string, ms: number, extra: Partial<typeof appointments.$inferInsert> = {}) =>
  consultaDireta(app.db, C.ctx, patientId, new Date(Date.now() + ms), 30, extra);
const enviosDo = (C: TenantDeTeste) => owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.tenantId, C.tenantId));
const enviosDoPaciente = (patientId: string) => owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.patientId, patientId));
const lerEnvio = async (id: string) => (await owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.id, id)))[0];
const inicioDa = async (id: string) => (await owner.db.select({ inicio: appointments.inicio }).from(appointments).where(eq(appointments.id, id)))[0].inicio;
/** R-523: os jobs de e-mail do tenant na fila (um por envio criado). */
const emailsDo = async (C: TenantDeTeste) => (await (await getBoss()).findJobs<EmailJobData>('email')).filter((j) => j.data.tenantId === C.tenantId).length;
const bloquear = (patientId: string) => owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${patientId}`);
const cancelarConsulta = (C: TenantDeTeste, id: string) =>
  withTenant(C.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() }).where(eq(appointments.id, id)), app.db);
/** Envio manual de um modelo (a nutricionista), sem avisos. */
const envioManual = async (C: Cenario, patientId: string, appointmentId: string | null = null, modeloId: string | null = C.modeloId) => {
  const [e] = await withTenant(
    C.ctx,
    (tx) =>
      tx
        .insert(questionarioEnvios)
        .values({ tenantId: C.tenantId, patientId, appointmentId, modeloId, modeloSnapshot: SNAPSHOT, origem: 'nutri', enviadoPor: C.nutriId, expiraEm: new Date(Date.now() + 7 * DIA) })
        .returning({ id: questionarioEnvios.id }),
    app.db,
  );
  return e.id;
};
const responder = (C: TenantDeTeste, patientId: string, envioId: string) =>
  withTenant(
    ctxPaciente(C.tenantId, patientId),
    (tx) => tx.execute(sql`update questionario_envios set situacao = 'respondido', respostas = '{"x":"Emagrecer"}'::jsonb, respondido_via = 'app' where id = ${envioId}`),
    app.db,
  );
const erroCodigo = (e: unknown): string | undefined => {
  const x = e as { code?: string; cause?: { code?: string } };
  return x?.code ?? x?.cause?.code;
};

describe('questionarios-automaticos: criar (RN-533)', () => {
  it('janela: em 2 dias com antecedência 2 → envia; em 3 → não; em 5 h → envia na hora, com expira_em = início; origem "automatico", sem autora', async () => {
    const C = await cenario('todas', 2);
    const [p1, p2, p3] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const c1 = await consulta(C, p1.id, 2 * DIA - H);
    await consulta(C, p2.id, 3 * DIA);
    const c3 = await consulta(C, p3.id, 5 * H);
    const r = await rodar(C);
    expect(r).toMatchObject({ criados: 2, falhas: 0 });
    const envios = await enviosDo(C);
    expect(envios.map((e) => e.appointmentId).sort()).toEqual([c1, c3].sort());
    for (const e of envios) {
      expect(e).toMatchObject({ origem: 'automatico', enviadoPor: null, situacao: 'enviado', modeloId: C.modeloId });
      expect(e.modeloSnapshot.nome).toBe(NOME_QUESTIONARIO_PADRAO);
      expect(e.expiraEm.getTime()).toBe((await inicioDa(e.appointmentId!)).getTime());
    }
    // os avisos (RN-526): um e-mail por envio, ao e-mail atual, com a data da consulta
    expect(await emailsDo(C)).toBe(2);
    const [msg] = await emailsNaFila('questionario_link', p3.email);
    expect(msg.consulta).not.toBeNull();
    expect(msg.link.startsWith(`${APP_URL}/questionario/`)).toBe(true);
  });

  it('`primeira` (RN-533, decisão da orquestradora 24/11): duas consultas na janela → um envio, e nenhum segundo enquanto o primeiro está aberto', async () => {
    const C = await cenario('primeira', 3);
    const p = await novoPaciente(app.db, C.ctx);
    await consulta(C, p.id, 2 * DIA);
    const perto = await consulta(C, p.id, 10 * H);
    expect((await rodar(C)).criados).toBe(1);
    expect((await enviosDo(C)).map((e) => e.appointmentId)).toEqual([perto]);
    expect((await rodar(C)).criados).toBe(0);
    expect(await enviosDo(C)).toHaveLength(1);
  });

  it('`todas`: duas consultas do mesmo paciente na janela → um envio na rodada (a mais próxima); a seguinte espera o aberto sair', async () => {
    const C = await cenario('todas', 3);
    const p = await novoPaciente(app.db, C.ctx);
    await consulta(C, p.id, 2 * DIA);
    const perto = await consulta(C, p.id, 10 * H);
    expect((await rodar(C)).criados).toBe(1);
    expect((await enviosDo(C)).map((e) => e.appointmentId)).toEqual([perto]);
    expect((await rodar(C)).criados).toBe(0);
    expect(await enviosDo(C)).toHaveLength(1);
  });

  it('`primeira`: paciente com atendimento registrado ou com envio respondido deste modelo → não envia; o paciente novo recebe', async () => {
    const C = await cenario('primeira', 3);
    const [comAtendimento, comResposta, novo] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    await withTenant(C.ctx, (tx) => tx.insert(consultations).values({ tenantId: C.tenantId, patientId: comAtendimento.id, data: '2026-01-10' }), app.db);
    await responder(C, comResposta.id, await envioManual(C, comResposta.id));
    await consulta(C, comAtendimento.id, 1 * DIA);
    await consulta(C, comResposta.id, 1 * DIA + 2 * H);
    const c = await consulta(C, novo.id, 1 * DIA + 4 * H);
    expect((await rodar(C)).criados).toBe(1);
    expect((await enviosDo(C)).filter((e) => e.origem === 'automatico').map((e) => e.appointmentId)).toEqual([c]);
  });

  it('`todas`: respondido nos 7 dias anteriores ou envio aberto deste modelo → não envia; respondido há 8 dias → envia', async () => {
    const C = await cenario('todas', 2);
    const [recente, aberto] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    await responder(C, recente.id, await envioManual(C, recente.id));
    await envioManual(C, aberto.id);
    await consulta(C, recente.id, 1 * DIA);
    await consulta(C, aberto.id, 1 * DIA + 2 * H);
    expect((await rodar(C)).criados).toBe(0);

    // a resposta de agora, vista por uma rodada 8 dias depois: a consulta na janela daquela rodada recebe
    const D = await cenario('todas', 2);
    const antigo = await novoPaciente(app.db, D.ctx);
    await responder(D, antigo.id, await envioManual(D, antigo.id));
    const c = await consulta(D, antigo.id, 9 * DIA);
    expect((await rodar(D, new Date(Date.now() + 8 * DIA))).criados).toBe(1);
    expect((await enviosDoPaciente(antigo.id)).filter((e) => e.origem === 'automatico').map((e) => e.appointmentId)).toEqual([c]);
  });

  it('consulta cancelada, realizada, faltou ou com envio cancelado pela nutricionista → não envia (a `solicitada` do Plano 23 fica fora pela lista positiva)', async () => {
    const C = await cenario('todas', 3);
    const ps = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const cancelada = await consulta(C, ps[0].id, 1 * DIA);
    await cancelarConsulta(C, cancelada);
    await consulta(C, ps[1].id, 1 * DIA + 2 * H, { status: 'realizada' });
    await consulta(C, ps[2].id, 1 * DIA + 4 * H, { status: 'faltou' });
    const comCancelado = await consulta(C, ps[3].id, 1 * DIA + 6 * H);
    const { id } = await enviarQuestionario(C.ctx, ps[3].id, { modeloId: C.modeloId, appointmentId: comCancelado }, { db: app.db, appUrl: APP_URL });
    await cancelarEnvio(C.ctx, ps[3].id, id, { db: app.db, appUrl: APP_URL });
    expect((await rodar(C)).criados).toBe(0);
    expect((await enviosDo(C)).filter((e) => e.origem === 'automatico')).toEqual([]);
  });

  it('paciente sem e-mail, arquivado ou bloqueado → não envia', async () => {
    const C = await cenario('todas', 3);
    const semEmail = await novoPaciente(app.db, C.ctx, { email: '' });
    const arquivado = await novoPaciente(app.db, C.ctx, { status: 'arquivado' });
    const bloqueado = await novoPaciente(app.db, C.ctx);
    await consulta(C, semEmail.id, 1 * DIA);
    await consulta(C, arquivado.id, 1 * DIA + 2 * H);
    await consulta(C, bloqueado.id, 1 * DIA + 4 * H);
    await bloquear(bloqueado.id);
    expect(await rodar(C)).toMatchObject({ criados: 0, falhas: 0 });
    expect(await enviosDo(C)).toEqual([]);
  });

  it('duas rodadas seguidas e duas em paralelo → um envio por consulta e um job de e-mail por envio (R-523)', async () => {
    const C = await cenario('todas', 3);
    const [p1, p2] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    await consulta(C, p1.id, 1 * DIA);
    await consulta(C, p2.id, 1 * DIA + 2 * H);
    const [a, b] = await Promise.all([rodar(C), rodar(C)]);
    expect(a.criados + b.criados).toBe(2);
    expect(a.falhas + b.falhas).toBe(0);
    expect((await rodar(C)).criados).toBe(0);
    expect(await enviosDo(C)).toHaveLength(2);
    expect(await emailsDo(C)).toBe(2);
  });

  it(`lote de ${LOTE_POR_TENANT} por tenant e rodada; o que sobra sai na rodada seguinte`, async () => {
    const C = await cenario('todas', 7);
    const n = LOTE_POR_TENANT + 1;
    await withTenant(
      C.ctx,
      async (tx) => {
        await tx.execute(sql`insert into patients (tenant_id, nome, data_nascimento, sexo, email)
          select ${C.tenantId}, 'Paciente ' || i, '1990-01-01', 'F', 'lote-' || i || '-' || ${C.tenantId} || '@ex.com' from generate_series(1, ${n}) i`);
        // 15 min cada, em sequência, a partir de daqui a 1 h (todas dentro da janela de 7 dias)
        await tx.execute(sql`insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem)
          select ${C.tenantId}, p.id, now() + interval '1 hour' + (r.i * interval '15 minutes'), now() + interval '1 hour' + (r.i * interval '15 minutes') + interval '15 minutes', 'presencial', 'nutri'
            from (select id, row_number() over (order by email) as i from patients where tenant_id = ${C.tenantId}) r join patients p on p.id = r.id`);
      },
      app.db,
    );
    // Estatísticas do planner: as 201 linhas acabaram de nascer e o autovacuum ainda não passou (no banco compartilhado da
    // suíte, nunca passa a tempo). Sem ANALYZE o planner estima 1 linha por tenant e escolhe nested loops em cascata na
    // consulta do lote (consulta × envio aberto × consulta nova): ~8 milhões de visitas, 4,9 s local e, quando o plano
    // desce para varredura nas tabelas grandes do CI, minutos (o "travou" de 300 s). Com ANALYZE a rodada 2 cai de ~5 s
    // para ~60 ms. A rodada 1 também cria envios, então a tabela é analisada de novo antes da 2.
    await owner.pool.query('analyze patients, appointments, questionario_envios');
    expect((await rodar(C)).criados).toBe(LOTE_POR_TENANT);
    await owner.pool.query('analyze questionario_envios');
    expect((await rodar(C)).criados).toBe(1);
    expect(await enviosDo(C)).toHaveLength(n);
    expect(await emailsDo(C)).toBe(n);
    // 201 pacientes e consultas em duas rodadas: sob a carga do CI passa dos 30 s do padrão (flaky no #97)
  }, 300_000);

  /** `n` pacientes com e-mail, uma consulta de 15 min cada em sequência a partir de daqui a 1 h (todas na janela de 7 dias). */
  const povoar = (C: TenantDeTeste, n: number) =>
    withTenant(
      C.ctx,
      async (tx) => {
        await tx.execute(sql`insert into patients (tenant_id, nome, data_nascimento, sexo, email)
          select ${C.tenantId}, 'Paciente ' || i, '1990-01-01', 'F', 'lote-' || i || '-' || ${C.tenantId} || '@ex.com' from generate_series(1, ${n}) i`);
        await tx.execute(sql`insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem)
          select ${C.tenantId}, p.id, now() + interval '1 hour' + (r.i * interval '15 minutes'), now() + interval '1 hour' + (r.i * interval '15 minutes') + interval '15 minutes', 'presencial', 'nutri'
            from (select id, row_number() over (order by email) as i from patients where tenant_id = ${C.tenantId}) r join patients p on p.id = r.id`);
      },
      app.db,
    );

  /** As linhas que o plano visita (resultado + descartadas por filtro, vezes as passadas do nó), somadas em todos os nós. */
  type No = { 'Actual Rows'?: number; 'Actual Loops'?: number; 'Rows Removed by Filter'?: number; 'Rows Removed by Index Recheck'?: number; Plans?: No[] };
  const visitas = (n: No): number =>
    ((n['Actual Rows'] ?? 0) + (n['Rows Removed by Filter'] ?? 0) + (n['Rows Removed by Index Recheck'] ?? 0)) * (n['Actual Loops'] ?? 1) + (n.Plans ?? []).reduce((t, f) => t + visitas(f), 0);

  it('o plano da consulta do lote não depende de estatísticas: sem ANALYZE, com 200 envios abertos, as linhas visitadas ficam lineares (RN-533)', async () => {
    const C = await cenario('todas', 7);
    const n = LOTE_POR_TENANT + 1;
    await povoar(C, n);
    // sem ANALYZE de propósito: é o estado do banco logo depois de uma carga (o autovacuum ainda não passou). A rodada 1
    // cria os 200 envios abertos; o plano medido é o da rodada 2, a do "travou": a remarcação pendente reavaliada por consulta
    // visitava ~8 milhões de linhas (consulta × envio aberto × consulta nova) e deixava a rodada em segundos, ou em minutos no CI.
    expect((await rodar(C)).criados).toBe(LOTE_POR_TENANT);
    const plano = await withTenant(
      C.ctx,
      async (tx) => {
        const modelo = (await modeloAutomaticoNaTransacao(tx))!;
        const r = await tx.execute(sql`explain (analyze, format json) ${consultaDoLote(tx, modelo, new Date())}`);
        return (r.rows[0] as { 'QUERY PLAN': { Plan: No }[] })['QUERY PLAN'][0].Plan;
      },
      app.db,
    );
    // linear = algumas passadas por tabela (o banco da suíte é dividido: as tabelas têm as linhas dos outros arquivos);
    // quadrático, no volume de 200 × 200 × as consultas do tenant, passava de 8 milhões
    expect(visitas(plano)).toBeLessThan(1_500_000);
    expect((await rodar(C)).criados).toBe(1);
    expect(await enviosDo(C)).toHaveLength(n);
  }, 300_000);

  it('remarcação pendente (RN-535 (1)): só o paciente com envio aberto de consulta cancelada e consulta nova que serve fica fora do lote; os outros recebem', async () => {
    const C = await cenario('todas', 5);
    const [pendente, novaCancelada, respondido, semEnvio, outroPaciente] = await Promise.all(Array.from({ length: 5 }, () => novoPaciente(app.db, C.ctx)));
    // envio aberto SEM modelo: não é "deste modelo", então só a remarcação pendente segura o paciente (o ENVIO_VISIVEL não vê)
    const aberto = (patientId: string, appointmentId: string) => envioManual(C, patientId, appointmentId, null);
    // 1) pendente: envio aberto da consulta cancelada + nova ativa, futura e depois do envio, ligada por `remarcada_de`
    const a1 = await consulta(C, pendente.id, 1 * DIA);
    const envioPendente = await aberto(pendente.id, a1);
    await cancelarConsulta(C, a1);
    const n1 = await consulta(C, pendente.id, 2 * DIA, { remarcadaDe: a1 });
    await consulta(C, pendente.id, 2 * DIA + 2 * H); // outra consulta na janela: também não recebe
    // 2) a nova da remarcação foi cancelada: não serve → não está pendente (o envio aberto vai para o cancelamento na manutenção)
    const a2 = await consulta(C, novaCancelada.id, 1 * DIA + 4 * H);
    const envio2 = await aberto(novaCancelada.id, a2);
    await cancelarConsulta(C, a2);
    const n2 = await consulta(C, novaCancelada.id, 2 * DIA + 4 * H, { remarcadaDe: a2 });
    await cancelarConsulta(C, n2);
    const c2 = await consulta(C, novaCancelada.id, 3 * DIA);
    // 3) o envio da consulta cancelada já foi respondido: não é "aberto" → não está pendente
    const a3 = await consulta(C, respondido.id, 1 * DIA + 6 * H);
    const envio3 = await aberto(respondido.id, a3);
    await responder(C, respondido.id, envio3);
    await cancelarConsulta(C, a3);
    const n3 = await consulta(C, respondido.id, 2 * DIA + 6 * H, { remarcadaDe: a3 });
    // 4) e 5) pacientes sem envio nenhum: a pendência de outro paciente não os segura
    const c4 = await consulta(C, semEnvio.id, 3 * DIA + 2 * H);
    const c5 = await consulta(C, outroPaciente.id, 3 * DIA + 4 * H);
    expect(await rodar(C)).toMatchObject({ criados: 4, remarcados: 1, cancelados: 1, falhas: 0 });
    // o pendente: só o envio dele, movido para a consulta nova (nenhum envio automático nasceu para ele)
    expect(await enviosDoPaciente(pendente.id)).toEqual([expect.objectContaining({ id: envioPendente, situacao: 'enviado', appointmentId: n1 })]);
    expect(await lerEnvio(envio2)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'consulta_cancelada' });
    const automaticos = (await enviosDo(C)).filter((e) => e.origem === 'automatico');
    expect(automaticos.map((e) => e.appointmentId).sort()).toEqual([n3, c2, c4, c5].sort());
  });

  it('consulta marcada pelo paciente → envio "automatico", sem autora; o Histórico mostra "Enviou questionário" (sistema) e esconde o alterar do worker', async () => {
    const C = await cenario('todas', 2);
    const { paciente: p } = await pacienteComConta(app.db, C);
    const c = await consulta(C, p.id, 6 * H, { origem: 'paciente' });
    expect((await rodar(C)).criados).toBe(1);
    const [e] = await enviosDoPaciente(p.id);
    expect(e).toMatchObject({ appointmentId: c, origem: 'automatico', enviadoPor: null });
    // com conta no app: o push neutro, sem consulta
    const pushes = await owner.db.select().from(notifications).where(eq(notifications.patientId, p.id));
    expect(pushes.filter((n) => n.tipo === 'questionario_novo')).toEqual([expect.objectContaining({ canal: 'push', appointmentId: null })]);
    // a consulta passa (movida para trás): o worker expira; o alterar de ator nulo fica fora do Histórico
    await withTenant(C.ctx, (tx) => tx.execute(sql`update appointments set inicio = now() - interval '2 hours', fim = now() - interval '1 hour' where id = ${c}`), app.db);
    expect((await rodar(C)).expirados).toBe(1);
    const h = await listAccessHistory(C.ctx, p.id, 1, app.db);
    const doQuestionario = h.itens.filter((i) => i.entidade === 'questionario');
    expect(doQuestionario.map((i) => [rotuloDaAcao(i), i.entidadeId, i.ator])).toEqual([['Enviou questionário', e.id, null]]);
    const brutos = await owner.db.execute(sql`select acao, actor_user_id from audit_log where entidade = 'questionario' and entidade_id = ${e.id} order by criado_em`);
    expect(brutos.rows).toEqual([
      { acao: 'criar', actor_user_id: null },
      { acao: 'alterar', actor_user_id: null },
    ]);
  });

  it('fuso: consulta às 08h BRT de amanhã, com o worker às 22h BRT (01h UTC) e antecedência 1 → envia; a de depois de amanhã, não', async () => {
    const C = await cenario('todas', 1);
    const [p1, p2] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const agora = em('2030-03-10', '22:00');
    expect(agora.toISOString()).toBe('2030-03-11T01:00:00.000Z');
    const amanha = await consultaDireta(app.db, C.ctx, p1.id, em('2030-03-11', '08:00'), 30);
    await consultaDireta(app.db, C.ctx, p2.id, em('2030-03-12', '08:00'), 30);
    expect((await rodar(C, agora)).criados).toBe(1);
    expect((await enviosDo(C)).map((e) => e.appointmentId)).toEqual([amanha]);
  });
});

describe('questionarios-automaticos: tenant suspenso (§4.8)', () => {
  it('não cria envio, mas expira e cancela os abertos', async () => {
    const C = await cenario('todas', 3);
    const [p1, p2, p3] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const vaiPassar = await consulta(C, p1.id, 2 * DIA);
    const vaiCancelar = await consulta(C, p2.id, 2 * DIA + 2 * H);
    const deps = { db: app.db, appUrl: APP_URL };
    const { id: e1 } = await enviarQuestionario(C.ctx, p1.id, { modeloId: C.modeloId, appointmentId: vaiPassar }, deps);
    const { id: e2 } = await enviarQuestionario(C.ctx, p2.id, { modeloId: C.modeloId, appointmentId: vaiCancelar }, deps);
    await withTenant(C.ctx, (tx) => tx.execute(sql`update appointments set inicio = now() - interval '2 hours', fim = now() - interval '1 hour' where id = ${vaiPassar}`), app.db);
    await cancelarConsulta(C, vaiCancelar);
    await consulta(C, p3.id, 1 * DIA);
    await owner.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, C.tenantId));
    expect(await rodar(C)).toMatchObject({ criados: 0, expirados: 1, cancelados: 1, falhas: 0 });
    expect(await enviosDoPaciente(p3.id)).toEqual([]);
    expect((await lerEnvio(e1)).situacao).toBe('expirado');
    expect(await lerEnvio(e2)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'consulta_cancelada', canceladoPor: null });
  });
});

describe('questionarios-automaticos: expirar, cancelar, remarcar e realinhar (RN-534, RN-535)', () => {
  const deps = { db: app.db, appUrl: APP_URL };
  /** moverConsulta pela agenda (D22: aceita data passada), no fuso do consultório. */
  const mover = async (C: TenantDeTeste, id: string, ms: number) => {
    const p = partesNoFuso(new Date(Date.now() + ms), SP);
    return moverConsulta(C.ctx, tenantAgenda(C), id, { data: p.data, hora: p.hora, duracaoMin: '30', localId: await localPrincipal(app.db, C.ctx), modalidade: 'presencial' }, { db: app.db });
  };

  it('remarcação: o envio aberto passa para a consulta nova (expira_em = início dela); o respondido fica com a antiga', async () => {
    const C = await cenario(null);
    const [p1, p2] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const antiga1 = await consulta(C, p1.id, 2 * DIA);
    const antiga2 = await consulta(C, p2.id, 2 * DIA + 2 * H);
    const { id: aberto } = await enviarQuestionario(C.ctx, p1.id, { modeloId: C.modeloId, appointmentId: antiga1 }, deps);
    const { id: respondido } = await enviarQuestionario(C.ctx, p2.id, { modeloId: C.modeloId, appointmentId: antiga2 }, deps);
    await responder(C, p2.id, respondido);
    await cancelarConsulta(C, antiga1);
    await cancelarConsulta(C, antiga2);
    const nova1 = await consulta(C, p1.id, 3 * DIA, { remarcadaDe: antiga1 });
    await consulta(C, p2.id, 3 * DIA + 2 * H, { remarcadaDe: antiga2 });
    expect(await rodar(C)).toMatchObject({ remarcados: 1, cancelados: 0, falhas: 0 });
    const e = await lerEnvio(aberto);
    expect(e).toMatchObject({ situacao: 'enviado', appointmentId: nova1 });
    expect(e.expiraEm.getTime()).toBe((await inicioDa(nova1)).getTime());
    expect(await lerEnvio(respondido)).toMatchObject({ situacao: 'respondido', appointmentId: antiga2 });
  });

  it('remarcação com a consulta nova já com envio → o antigo é cancelado (consulta_cancelada); consulta cancelada sem remarcação → cancelado', async () => {
    const C = await cenario(null);
    const [p1, p2] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const antiga = await consulta(C, p1.id, 2 * DIA);
    const semRemarcar = await consulta(C, p2.id, 2 * DIA + 2 * H);
    const { id: velho } = await enviarQuestionario(C.ctx, p1.id, { modeloId: C.modeloId, appointmentId: antiga }, deps);
    const { id: outro } = await enviarQuestionario(C.ctx, p2.id, { modeloId: C.modeloId, appointmentId: semRemarcar }, deps);
    await cancelarConsulta(C, antiga);
    await cancelarConsulta(C, semRemarcar);
    const nova = await consulta(C, p1.id, 3 * DIA, { remarcadaDe: antiga });
    const { id: daNova } = await enviarQuestionario(C.ctx, p1.id, { modeloId: C.modeloId, appointmentId: nova }, deps);
    expect(await rodar(C)).toMatchObject({ remarcados: 0, cancelados: 2, falhas: 0 });
    expect(await lerEnvio(velho)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'consulta_cancelada', canceladoPor: null, appointmentId: antiga });
    expect(await lerEnvio(outro)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'consulta_cancelada' });
    expect(await lerEnvio(daNova)).toMatchObject({ situacao: 'enviado', appointmentId: nova });
  });

  it.each(['todas', 'primeira'] as const)(
    'remarcação com o automático ligado (`%s`) e a consulta nova na janela: o envio aberto é movido, nenhum envio novo nasce e nenhum e-mail novo vai para a fila (RN-535, QP-D10)',
    async (quando) => {
      const C = await cenario(quando, 3);
      const p = await novoPaciente(app.db, C.ctx);
      const antiga = await consulta(C, p.id, 2 * DIA);
      const { id: aberto } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: antiga }, deps);
      await cancelarConsulta(C, antiga);
      const nova = await consulta(C, p.id, 1 * DIA, { remarcadaDe: antiga });
      // outra consulta do mesmo paciente na janela: a rodada também não manda para ela (um por paciente; o aberto vai para a nova)
      await consulta(C, p.id, 2 * DIA + 4 * H);
      const emailsAntes = await emailsDo(C);
      expect(await rodar(C)).toMatchObject({ criados: 0, remarcados: 1, cancelados: 0, falhas: 0 });
      const envios = await enviosDoPaciente(p.id);
      expect(envios).toEqual([expect.objectContaining({ id: aberto, situacao: 'enviado', appointmentId: nova })]);
      expect(envios[0].expiraEm.getTime()).toBe((await inicioDa(nova)).getTime());
      expect(await emailsDo(C)).toBe(emailsAntes);
    },
  );

  it('consulta movida (moverConsulta): para depois → expira_em = início novo; para antes, ainda futura → realinhado; para um horário que já passou → expirado', async () => {
    const C = await cenario(null);
    const [p1, p2, p3] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const depois = await consulta(C, p1.id, 2 * DIA);
    const antes = await consulta(C, p2.id, 2 * DIA + 2 * H);
    const passou = await consulta(C, p3.id, 2 * DIA + 4 * H);
    const ids = [];
    for (const [p, c] of [[p1, depois], [p2, antes], [p3, passou]] as const) ids.push((await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: c }, deps)).id);
    await mover(C, depois, 4 * DIA);
    await mover(C, antes, 1 * DIA);
    await mover(C, passou, -3 * H);
    expect(await rodar(C)).toMatchObject({ realinhados: 2, expirados: 1, falhas: 0 });
    const [e1, e2, e3] = await Promise.all(ids.map(lerEnvio));
    expect(e1.situacao).toBe('enviado');
    expect(e1.expiraEm.getTime()).toBe((await inicioDa(depois)).getTime());
    expect(e2.situacao).toBe('enviado');
    expect(e2.expiraEm.getTime()).toBe((await inicioDa(antes)).getTime());
    expect(e3.situacao).toBe('expirado');
    // a segunda rodada não mexe em nada
    expect(await rodar(C)).toMatchObject({ realinhados: 0, expirados: 0, cancelados: 0, remarcados: 0, falhas: 0 });
  });

  it('o envio de consulta só vira cancelado com a consulta cancelada: o gatilho recusa o worker no resto, e a rodada não tenta', async () => {
    const C = await cenario(null);
    const p = await novoPaciente(app.db, C.ctx);
    const c = await consulta(C, p.id, 2 * DIA);
    const { id } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: c }, deps);
    const worker: TenantContext = { tenantId: C.tenantId, role: 'worker' };
    const tentativa = withTenant(
      worker,
      (tx) => tx.execute(sql`update questionario_envios set situacao = 'cancelado', cancelado_em = now(), cancelado_motivo = 'consulta_cancelada' where id = ${id}`),
      app.db,
    ).then(() => null, (e: unknown) => e);
    expect(erroCodigo(await tentativa)).toBe('42501');
    expect(await rodar(C)).toMatchObject({ cancelados: 0, expirados: 0, falhas: 0 });
    expect((await lerEnvio(id)).situacao).toBe('enviado');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Plano 23 (RN-421, chave "confirmar pedidos" ligada): o pedido do paciente nasce `solicitada`, que o gatilho do envio recusa
// (P27-01g). A rodada só escolhe consulta `agendada`/`confirmada` (ATIVAS) na criação, na remarcação e no realinhamento.
// ---------------------------------------------------------------------------------------------------------------------

describe('questionarios-automaticos: consulta `solicitada` do Plano 23 (rebase do PR 2)', () => {
  const deps = { db: app.db, appUrl: APP_URL };
  const statusDa = async (id: string) => (await owner.db.select({ s: appointments.status }).from(appointments).where(eq(appointments.id, id)))[0].s;

  it('remarcação que vira pedido (`solicitada`): o envio aberto não vai para o pedido e a rodada não acusa recusa; aceito o pedido, a rodada seguinte manda o questionário dele', async () => {
    const C = await cenario('todas', 3);
    const p = await novoPaciente(app.db, C.ctx);
    const antiga = await consulta(C, p.id, 2 * DIA);
    const { id: aberto } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: antiga }, deps);
    const pedido = await pedidoDoPaciente(app.db, C, p.id, new Date(Date.now() + 1 * DIA), { remarcadaDe: antiga });
    expect(await statusDa(antiga)).toBe('cancelada');
    expect(await statusDa(pedido)).toBe('solicitada');
    const emailsAntes = await emailsDo(C);
    // sem consulta nova que sirva (o pedido não é ATIVA): o aberto da consulta cancelada é cancelado (RN-534), sem 42501
    expect(await rodar(C)).toEqual({ criados: 0, remarcados: 0, realinhados: 0, expirados: 0, cancelados: 1, falhas: 0 });
    expect(await lerEnvio(aberto)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'consulta_cancelada', appointmentId: antiga });
    expect((await enviosDoPaciente(p.id)).map((e) => e.appointmentId)).toEqual([antiga]);
    expect(await emailsDo(C)).toBe(emailsAntes);
    // a nutricionista aceita o pedido (solicitada → agendada): agora é consulta que serve, e o automático manda um envio para ela
    await withTenant(C.ctx, (tx) => tx.update(appointments).set({ status: 'agendada' }).where(eq(appointments.id, pedido)), app.db);
    expect(await rodar(C)).toMatchObject({ criados: 1, remarcados: 0, falhas: 0 });
    expect((await enviosDoPaciente(p.id)).filter((e) => e.situacao === 'enviado').map((e) => e.appointmentId)).toEqual([pedido]);
  });

  it.each(['todas', 'primeira'] as const)('pedido (`solicitada`) na janela (`%s`) não recebe envio automático; a consulta agendada de outro paciente, sim', async (quando) => {
    const C = await cenario(quando, 3);
    const [comPedido, comConsulta] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const pedido = await pedidoDoPaciente(app.db, C, comPedido.id, new Date(Date.now() + 1 * DIA));
    const agendada = await consulta(C, comConsulta.id, 1 * DIA + 2 * H);
    expect(await rodar(C)).toEqual({ criados: 1, remarcados: 0, realinhados: 0, expirados: 0, cancelados: 0, falhas: 0 });
    expect(await enviosDoPaciente(comPedido.id)).toEqual([]);
    expect((await enviosDoPaciente(comConsulta.id)).map((e) => e.appointmentId)).toEqual([agendada]);
    expect(await rodar(C)).toMatchObject({ criados: 0, falhas: 0 });
    expect(await statusDa(pedido)).toBe('solicitada');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Concorrência (QP-D52, RN-559, R-523): o bloqueio em curso e o envio manual no meio da rodada
// ---------------------------------------------------------------------------------------------------------------------

/**
 * O bloqueio na ordem de atenderPedidoExclusao (lgpd.ts): paciente FOR UPDATE, `bloqueado`, consultas futuras ativas FOR UPDATE
 * e canceladas pelo sistema (cancelarFuturasPelaExclusao), tenant NO KEY UPDATE (cancelarTarefas), envios cancelados (RN-536).
 */
async function bloquearAteAsConsultas(a: PoolClient, patientId: string, jaTravou = false) {
  if (!jaTravou) await a.query('select 1 from patients where id = $1 for update', [patientId]);
  await a.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [patientId]);
  const futuras = await a.query<{ id: string }>(
    `select id from appointments where patient_id = $1 and status in ('agendada', 'confirmada') and inicio > now() order by id for update`,
    [patientId],
  );
  await a.query(`update appointments set status = 'cancelada', cancelado_por = 'sistema', cancelada_em = now(), pedido_remarcacao_em = null where id = any($1::uuid[])`, [
    futuras.rows.map((f) => f.id),
  ]);
}
async function bloquearDoTenantAosEnvios(a: PoolClient, C: TenantDeTeste, patientId: string) {
  await a.query('select 1 from tenants where id = $1 for no key update', [C.tenantId]);
  await a.query(
    `update questionario_envios set situacao = 'cancelado', cancelado_em = now(), cancelado_por = $2, cancelado_motivo = 'paciente_bloqueado' where patient_id = $1 and situacao = 'enviado'`,
    [patientId, C.nutriId],
  );
}
async function bloqueioAteOFim(a: PoolClient, C: TenantDeTeste, patientId: string, jaTravou = false) {
  await bloquearAteAsConsultas(a, patientId, jaTravou);
  await bloquearDoTenantAosEnvios(a, C, patientId);
}
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Envio manual com o id escolhido (a manutenção percorre a remarcação pela ordem do id). */
const envioComId = (C: Cenario, id: string, patientId: string, appointmentId: string) =>
  withTenant(
    C.ctx,
    (tx) =>
      tx
        .insert(questionarioEnvios)
        .values({ id, tenantId: C.tenantId, patientId, appointmentId, modeloId: null, modeloSnapshot: SNAPSHOT, origem: 'nutri', enviadoPor: C.nutriId, expiraEm: new Date(Date.now() + 7 * DIA) })
        .returning({ id: questionarioEnvios.id }),
    app.db,
  ).then(([e]) => e.id);
type Capturado<T> = { ok: true; v: T } | { ok: false; e: unknown };
const capturar = <T,>(p: Promise<T>): Promise<Capturado<T>> => p.then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e }));
const ESPERA_INSERT = '%insert into "questionario_envios"%';

describe('questionarios-automaticos: concorrência (QP-D52, RN-559)', () => {
  it('titular bloqueado entre a leitura e o INSERT → o envio dele não nasce (42501 só no SAVEPOINT); os outros do lote nascem', async () => {
    const C = await cenario('todas', 3);
    const [p1, p2] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    await consulta(C, p1.id, 10 * H);
    const c2 = await consulta(C, p2.id, 12 * H);
    const a = await conexaoCom(app.pool, C.ctx);
    let rodada: Capturado<ResultadoAutomatico> | undefined;
    try {
      await bloqueioAteOFim(a, C, p1.id);
      const job = capturar(rodar(C));
      await esperarTravaDe(owner.pool, ESPERA_INSERT);
      await a.query('commit');
      rodada = await job;
    } finally {
      await a.query('rollback').catch(() => undefined);
      a.release();
    }
    expect(rodada?.ok).toBe(true);
    expect(rodada?.ok && rodada.v).toMatchObject({ criados: 1, falhas: 1 });
    expect(await enviosDoPaciente(p1.id)).toEqual([]);
    expect((await enviosDoPaciente(p2.id)).map((e) => e.appointmentId)).toEqual([c2]);
    expect(await emailsDo(C)).toBe(1);
  });

  it('bloqueio em curso × rodada inteira, o bloqueio primeiro: a rodada espera; nenhum 40P01; o envio não nasce', async () => {
    const C = await cenario('primeira', 3);
    const p = await novoPaciente(app.db, C.ctx);
    const cancelada = await consulta(C, p.id, 2 * DIA);
    const aberto = await envioManual(C, p.id, cancelada);
    await cancelarConsulta(C, cancelada);
    await consulta(C, p.id, 1 * DIA);
    const a = await conexaoCom(app.pool, C.ctx);
    let rodada: Capturado<ResultadoAutomatico> | undefined;
    try {
      await bloqueioAteOFim(a, C, p.id);
      const job = capturar(rodar(C));
      await esperarTravaDe(owner.pool, ESPERA_INSERT);
      await a.query('commit');
      rodada = await job;
    } finally {
      await a.query('rollback').catch(() => undefined);
      a.release();
    }
    expect(rodada?.ok).toBe(true);
    expect(rodada?.ok && rodada.v).toMatchObject({ criados: 0, cancelados: 0 });
    expect(await enviosDoPaciente(p.id)).toEqual([expect.objectContaining({ id: aberto, situacao: 'cancelado', canceladoMotivo: 'paciente_bloqueado' })]);
  });

  it('bloqueio em curso × rodada inteira, a rodada primeiro (segurando o titular pelo gatilho): o bloqueio espera; nenhum 40P01', async () => {
    const C = await cenario('primeira', 3);
    const [p, outro] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const cancelada = await consulta(C, p.id, 2 * DIA);
    await envioManual(C, p.id, cancelada);
    await cancelarConsulta(C, cancelada);
    await consulta(C, p.id, 10 * H);
    // a consulta do outro paciente vem depois no lote: a trava dela segura a rodada já com o envio de `p` inserido
    const doOutro = await consulta(C, outro.id, 12 * H);
    const segura = await conexaoCom(app.pool, C.ctx);
    const a = await conexaoCom(app.pool, C.ctx);
    let rodada: Capturado<ResultadoAutomatico> | undefined;
    let bloqueio: Capturado<unknown> | undefined;
    try {
      await segura.query('select 1 from appointments where id = $1 for update', [doOutro]);
      const job = capturar(rodar(C));
      await esperarTravaDe(owner.pool, ESPERA_INSERT);
      const trava = capturar(a.query('select 1 from patients where id = $1 for update', [p.id]));
      await esperarTravaDe(owner.pool, '%from patients where id = $1 for update%');
      await segura.query('rollback');
      const t = await trava;
      expect(t.ok).toBe(true);
      bloqueio = await capturar(bloqueioAteOFim(a, C, p.id, true).then(() => a.query('commit')));
      rodada = await job;
    } finally {
      for (const c of [segura, a]) {
        await c.query('rollback').catch(() => undefined);
        c.release();
      }
    }
    expect(bloqueio?.ok).toBe(true);
    expect(rodada?.ok).toBe(true);
    expect(rodada?.ok && rodada.v).toMatchObject({ criados: 2, falhas: 0 });
    // o envio criado antes do bloqueio e o antigo saem do ar (o bloqueio cancela; ou a rodada cancela o da consulta cancelada)
    expect((await enviosDoPaciente(p.id)).filter((e) => e.situacao === 'enviado')).toEqual([]);
    expect((await enviosDoPaciente(outro.id)).map((e) => e.situacao)).toEqual(['enviado']);
  });

  it('remarcação × envio manual para a consulta nova no meio da rodada → 23505 só no SAVEPOINT: o antigo cancelado e o resto da rodada gravado', async () => {
    const C = await cenario(null);
    const [p1, p2] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const antiga = await consulta(C, p1.id, 2 * DIA);
    const { id: velho } = await enviarQuestionario(C.ctx, p1.id, { modeloId: C.modeloId, appointmentId: antiga }, { db: app.db, appUrl: APP_URL });
    await cancelarConsulta(C, antiga);
    const nova = await consulta(C, p1.id, 3 * DIA, { remarcadaDe: antiga });
    const passou = await consulta(C, p2.id, 2 * DIA + 2 * H);
    const { id: vencido } = await enviarQuestionario(C.ctx, p2.id, { modeloId: C.modeloId, appointmentId: passou }, { db: app.db, appUrl: APP_URL });
    await withTenant(C.ctx, (tx) => tx.execute(sql`update appointments set inicio = now() - interval '2 hours', fim = now() - interval '1 hour' where id = ${passou}`), app.db);
    const manual = await conexaoCom(app.pool, C.ctx);
    let rodada: Capturado<ResultadoAutomatico> | undefined;
    let manualId = '';
    try {
      const r = await manual.query(
        `insert into questionario_envios (tenant_id, patient_id, appointment_id, modelo_snapshot, origem, enviado_por, expira_em)
         values ($1, $2, $3, $4::jsonb, 'nutri', $5, (select inicio from appointments where id = $3)) returning id`,
        [C.tenantId, p1.id, nova, JSON.stringify(SNAPSHOT), C.nutriId],
      );
      manualId = r.rows[0].id as string;
      const job = capturar(rodar(C));
      await esperarTravaDe(owner.pool, '%update "questionario_envios"%');
      await manual.query('commit');
      rodada = await job;
    } finally {
      await manual.query('rollback').catch(() => undefined);
      manual.release();
    }
    expect(rodada?.ok).toBe(true);
    expect(rodada?.ok && rodada.v).toMatchObject({ remarcados: 0, cancelados: 1, expirados: 1, falhas: 0 });
    expect(await lerEnvio(velho)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'consulta_cancelada', appointmentId: antiga });
    expect(await lerEnvio(manualId)).toMatchObject({ situacao: 'enviado', appointmentId: nova });
    expect((await lerEnvio(vencido)).situacao).toBe('expirado');
  });

  it('bloqueio com as consultas futuras já travadas (cancelarFuturasPelaExclusao) × manutenção com remarcação e consulta movida do titular: a rodada não espera a consulta; nenhum 40P01', async () => {
    const C = await cenario(null);
    const p = await novoPaciente(app.db, C.ctx);
    const cMovida = await consulta(C, p.id, 2 * DIA);
    const antiga = await consulta(C, p.id, 2 * DIA + 2 * H);
    const eMovida = await envioManual(C, p.id, cMovida, null);
    const eRemarcada = await envioManual(C, p.id, antiga, null);
    await cancelarConsulta(C, antiga);
    await consulta(C, p.id, 4 * DIA, { remarcadaDe: antiga }); // (d) remarcação
    await withTenant(C.ctx, (tx) => tx.execute(sql`update appointments set inicio = inicio + interval '1 day', fim = fim + interval '1 day' where id = ${cMovida}`), app.db); // (e) realinhar
    const a = await conexaoCom(app.pool, C.ctx);
    let terminou = false;
    let rodada: Capturado<ResultadoAutomatico> | undefined;
    let bloqueio: Capturado<unknown> | undefined;
    try {
      // o bloqueio já segura `nova` e `cMovida` FOR UPDATE e ainda vai travar o tenant e os envios
      await bloquearAteAsConsultas(a, p.id);
      const job = capturar(rodar(C));
      // antes da correção, a rodada pegava o envio e esperava a consulta no gatilho/FK; o bloqueio, depois, esperava o envio (40P01)
      terminou = await Promise.race([job.then(() => true), dormir(5000).then(() => false)]);
      bloqueio = await capturar(bloquearDoTenantAosEnvios(a, C, p.id).then(() => a.query('commit')));
      rodada = await job;
    } finally {
      await a.query('rollback').catch(() => undefined);
      a.release();
    }
    expect(terminou).toBe(true);
    expect(bloqueio?.ok ? 'ok' : erroCodigo(bloqueio?.e)).toBe('ok');
    expect(rodada?.ok).toBe(true);
    expect(rodada?.ok && rodada.v).toMatchObject({ remarcados: 0, realinhados: 0, cancelados: 0, falhas: 0 });
    for (const id of [eMovida, eRemarcada]) expect(await lerEnvio(id)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'paciente_bloqueado' });
    expect((await lerEnvio(eRemarcada)).appointmentId).toBe(antiga);
    // a rodada seguinte não tem mais nada a fazer
    expect(await rodar(C)).toMatchObject({ remarcados: 0, realinhados: 0, expirados: 0, cancelados: 0, falhas: 0 });
  });

  it('manutenção primeiro (passou o envio do titular para a consulta nova: envio e consulta presos até o COMMIT) × bloqueio: o bloqueio espera a rodada na consulta; nenhum 40P01', async () => {
    const C = await cenario(null);
    const [p, outro] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const antigaP = await consulta(C, p.id, 2 * DIA);
    const antigaO = await consulta(C, outro.id, 2 * DIA + 2 * H);
    // (d) os dois da remarcação, o do titular primeiro (ordem do id)
    const [idP, idO] = [randomUUID(), randomUUID()].sort();
    const eRemarcadaP = await envioComId(C, idP, p.id, antigaP);
    const eRemarcadaO = await envioComId(C, idO, outro.id, antigaO);
    for (const c of [antigaP, antigaO]) await cancelarConsulta(C, c);
    const novaP = await consulta(C, p.id, 3 * DIA, { remarcadaDe: antigaP });
    const novaO = await consulta(C, outro.id, 3 * DIA + 2 * H, { remarcadaDe: antigaO });
    // pausa da rodada: o envio manual para a nova do outro paciente, sem COMMIT, prende o UPDATE da remarcação no índice —
    // a rodada já passou o envio do titular para `novaP` e segura o envio e a consulta (FOR KEY SHARE)
    const manual = await conexaoCom(app.pool, C.ctx);
    const a = await conexaoCom(app.pool, C.ctx);
    let rodada: Capturado<ResultadoAutomatico> | undefined;
    let bloqueio: Capturado<unknown> | undefined;
    let manualId = '';
    try {
      const r = await manual.query(
        `insert into questionario_envios (tenant_id, patient_id, appointment_id, modelo_snapshot, origem, enviado_por, expira_em)
         values ($1, $2, $3, $4::jsonb, 'nutri', $5, (select inicio from appointments where id = $3)) returning id`,
        [C.tenantId, outro.id, novaO, JSON.stringify(SNAPSHOT), C.nutriId],
      );
      manualId = r.rows[0].id as string;
      const job = capturar(rodar(C));
      await esperarTravaDe(owner.pool, '%update "questionario_envios" set "appointment_id"%');
      const b = capturar(bloqueioAteOFim(a, C, p.id).then(() => a.query('commit')));
      // o bloqueio para em `novaP` (cancelarFuturasPelaExclusao), presa FOR KEY SHARE pela rodada
      await esperarTravaDe(owner.pool, '%from appointments where patient_id%for update%');
      await manual.query('commit');
      rodada = await job;
      bloqueio = await b;
    } finally {
      for (const c of [manual, a]) {
        await c.query('rollback').catch(() => undefined);
        c.release();
      }
    }
    expect(bloqueio?.ok ? 'ok' : erroCodigo(bloqueio?.e)).toBe('ok');
    expect(rodada?.ok).toBe(true);
    expect(rodada?.ok && rodada.v).toMatchObject({ remarcados: 1, cancelados: 1, falhas: 0 });
    expect(await lerEnvio(eRemarcadaP)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'paciente_bloqueado', appointmentId: novaP });
    expect(await lerEnvio(eRemarcadaO)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'consulta_cancelada', appointmentId: antigaO });
    expect(await lerEnvio(manualId)).toMatchObject({ situacao: 'enviado', appointmentId: novaO });
  });

  it('bloqueio × rodada segurando um envio do titular (consulta já cancelada) e parada noutro paciente: o bloqueio espera o envio; a rodada não espera o que o bloqueio travou; nenhum 40P01', async () => {
    const C = await cenario(null);
    const [p, outro] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const cCancelada = await consulta(C, p.id, 2 * DIA);
    const antigaP = await consulta(C, p.id, 2 * DIA + 2 * H);
    const antigaO = await consulta(C, outro.id, 2 * DIA + 4 * H);
    // (c) o envio da consulta cancelada sem remarcação; (d) os dois da remarcação, o do titular primeiro (ordem do id)
    const eCancelada = await envioManual(C, p.id, cCancelada, null);
    const [idP, idO] = [randomUUID(), randomUUID()].sort();
    const eRemarcadaP = await envioComId(C, idP, p.id, antigaP);
    const eRemarcadaO = await envioComId(C, idO, outro.id, antigaO);
    for (const c of [cCancelada, antigaP, antigaO]) await cancelarConsulta(C, c);
    const novaP = await consulta(C, p.id, 3 * DIA, { remarcadaDe: antigaP });
    // a nova do titular já tem envio: o dele vai para o cancelamento (consulta_cancelada), pela consulta antiga
    const eNovaP = await envioManual(C, p.id, novaP, null);
    const novaO = await consulta(C, outro.id, 3 * DIA + 2 * H, { remarcadaDe: antigaO });
    // pausa da rodada: o envio manual para a nova do outro paciente, sem COMMIT, prende o UPDATE da remarcação no índice
    const manual = await conexaoCom(app.pool, C.ctx);
    const a = await conexaoCom(app.pool, C.ctx);
    let rodada: Capturado<ResultadoAutomatico> | undefined;
    let bloqueio: Capturado<unknown> | undefined;
    let manualId = '';
    try {
      const r = await manual.query(
        `insert into questionario_envios (tenant_id, patient_id, appointment_id, modelo_snapshot, origem, enviado_por, expira_em)
         values ($1, $2, $3, $4::jsonb, 'nutri', $5, (select inicio from appointments where id = $3)) returning id`,
        [C.tenantId, outro.id, novaO, JSON.stringify(SNAPSHOT), C.nutriId],
      );
      manualId = r.rows[0].id as string;
      const job = capturar(rodar(C));
      await esperarTravaDe(owner.pool, '%update "questionario_envios" set "appointment_id"%');
      // o bloqueio trava a consulta nova, o tenant e, no UPDATE único, espera o envio que a rodada cancelou
      const b = capturar(bloqueioAteOFim(a, C, p.id).then(() => a.query('commit')));
      await esperarTravaDe(owner.pool, '%paciente_bloqueado%');
      await manual.query('commit');
      rodada = await job;
      bloqueio = await b;
    } finally {
      for (const c of [manual, a]) {
        await c.query('rollback').catch(() => undefined);
        c.release();
      }
    }
    expect(bloqueio?.ok ? 'ok' : erroCodigo(bloqueio?.e)).toBe('ok');
    expect(rodada?.ok).toBe(true);
    // o envio da consulta cancelada (c) sai pela rodada ou, se o UPDATE do bloqueio o travou antes, pelo bloqueio (pulado)
    expect(rodada?.ok && rodada.v).toMatchObject({ remarcados: 0, falhas: 0 });
    expect([2, 3]).toContain(rodada?.ok && rodada.v.cancelados);
    expect(await lerEnvio(eRemarcadaP)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'consulta_cancelada', appointmentId: antigaP });
    expect(await lerEnvio(eRemarcadaO)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'consulta_cancelada', appointmentId: antigaO });
    expect(await lerEnvio(eNovaP)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'paciente_bloqueado' });
    expect((await lerEnvio(eCancelada)).situacao).toBe('cancelado');
    expect((await enviosDoPaciente(p.id)).filter((e) => e.situacao === 'enviado')).toEqual([]);
    expect(await lerEnvio(manualId)).toMatchObject({ situacao: 'enviado', appointmentId: novaO });
  });
});

describe('questionarios-automaticos: fila, agenda e guarda de fonte', () => {
  it('a fila existe com retryLimit 1 e expireInSeconds 300; o worker agenda de 30 em 30 min no fuso de São Paulo', () => {
    expect(QUEUES['questionarios-automaticos']).toMatchObject({ retryLimit: 1, expireInSeconds: 300 });
    const worker = readFileSync('src/worker/index.ts', 'utf8');
    expect(worker).toContain(`boss.schedule('questionarios-automaticos', '*/30 * * * *', {}, { tz: 'America/Sao_Paulo' })`);
    expect(worker).toMatch(/work\('questionarios-automaticos'/);
  });

  it('automatico-job.ts nunca trava tenants (QP-D52) nem espera trava de envio ou de consulta (RN-559): só o SKIP LOCKED do envio e, depois, o da consulta', () => {
    const codigo = readFileSync('src/modules/questionarios/automatico-job.ts', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    // nada de trava em SQL cru
    expect(codigo).not.toMatch(/for\s+(no\s+key\s+|key\s+)?(share|update)/i);
    // `pegarEnvio`: o `FOR UPDATE SKIP LOCKED` do envio e, depois, o `FOR KEY SHARE SKIP LOCKED` da consulta (sem tenants,
    // sem junção); nenhum outro comando trava
    const comTrava = codigo.split(';').filter((comando) => comando.includes('.for('));
    expect(comTrava).toHaveLength(2);
    const [envio, consulta] = comTrava;
    expect(envio.match(/\.for\([^)]*\)/g)).toEqual([`.for('update', { skipLocked: true })`]);
    expect(envio).toContain('.from(questionarioEnvios)');
    expect(consulta.match(/\.for\([^)]*\)/g)).toEqual([`.for('key share', { skipLocked: true })`]);
    expect(consulta).toContain('.from(appointments)');
    for (const comando of comTrava) expect(comando).not.toMatch(/tenants|innerJoin|leftJoin/);
  });
});

describe('questionarios-automaticos: plano do consultório (Planos e Cobrança, E1-03)', () => {
  it('ativa/essencial: consulta elegível não recebe envio novo, mas o envio que já existia expira no prazo', async () => {
    const C = await cenario('todas', 3);
    const [p1, p2] = [await novoPaciente(app.db, C.ctx), await novoPaciente(app.db, C.ctx)];
    const vaiPassar = await consulta(C, p1.id, 2 * DIA);
    const deps = { db: app.db, appUrl: APP_URL };
    const { id: antigo } = await enviarQuestionario(C.ctx, p1.id, { modeloId: C.modeloId, appointmentId: vaiPassar }, deps);
    await withTenant(C.ctx, (tx) => tx.execute(sql`update appointments set inicio = now() - interval '2 hours', fim = now() - interval '1 hour' where id = ${vaiPassar}`), app.db);
    await consulta(C, p2.id, 1 * DIA);
    await definirAssinaturaDeTeste(owner.db, C.tenantId, 'ativa', 'essencial');
    expect(await rodar(C)).toMatchObject({ criados: 0, expirados: 1, falhas: 0 });
    expect(await enviosDoPaciente(p2.id)).toEqual([]);
    expect((await lerEnvio(antigo)).situacao).toBe('expirado');
  });

  it('ativa/consultorio e isenta recebem o envio automático', async () => {
    for (const [estado, plano] of [['ativa', 'consultorio'], ['isenta', null]] as const) {
      const C = await cenario('todas', 3);
      await definirAssinaturaDeTeste(owner.db, C.tenantId, estado, plano);
      const p = await novoPaciente(app.db, C.ctx);
      await consulta(C, p.id, 1 * DIA);
      expect(await rodar(C)).toMatchObject({ criados: 1, falhas: 0 });
      expect(await enviosDoPaciente(p.id)).toHaveLength(1);
    }
  });
});
