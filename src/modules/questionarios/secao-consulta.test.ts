import { afterAll, describe, expect, inject, it } from 'vitest';
import { and, count, eq, sql } from 'drizzle-orm';
import { consultaDireta } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pedidoDoPaciente } from '../../../test/questionarios';
import { closeDb } from '@/db/client';
import { appointments, auditLog } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { MSG_ENVIO as M } from './constantes';
import { cancelarEnvio, enviarQuestionario, questionarioDaConsulta } from './envios';
import { listarQuestionarios } from './modelos';

/**
 * Plano 27, Tarefa 3 (RN-539, RN-535): a leitura do bloco "Questionário pré-consulta" da página da consulta — um caso por
 * estado, só situação e datas, sem `auditRead`.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const DIA = 24 * 60 * 60 * 1000;
const deps = { db: app.db, appUrl: 'https://nutri.exemplo.com' };
let seq = 0;
const consulta = (T: TenantDeTeste, patientId: string, dias: number, extra: Partial<typeof appointments.$inferInsert> = {}) =>
  consultaDireta(app.db, T.ctx, patientId, new Date(Date.now() + dias * DIA + ++seq * 2 * 3_600_000), 60, extra);
async function cenario() {
  const T = await novoTenant(app.db);
  const [m] = await listarQuestionarios(T.ctx, app.db);
  const p = await novoPaciente(app.db, T.ctx);
  return { T, p, modeloId: m.id };
}
const bloco = (T: TenantDeTeste, consultaId: string) => questionarioDaConsulta(T.ctx, consultaId, { db: app.db });
const expirar = (envioId: string) =>
  owner.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(sql`update questionario_envios set situacao = 'expirado' where id = ${envioId}`);
  });

describe('questionarioDaConsulta (RN-539)', () => {
  it('nenhum envio: consulta futura e paciente ativo → formulário', async () => {
    const { T, p } = await cenario();
    const c = await consulta(T, p.id, 3);
    expect(await bloco(T, c)).toMatchObject({ envio: null, daRemarcada: null, consultaAberta: true, podeEnviar: true, podeReenviar: false, impedimento: null });
  });

  it('aguardando, respondido, vencido e cancelado: a situação e as datas, sem conteúdo do modelo nem respostas', async () => {
    const { T, p, modeloId } = await cenario();
    const c1 = await consulta(T, p.id, 3);
    const a = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c1 }, deps);
    const aguardando = (await bloco(T, c1))!;
    expect(aguardando).toMatchObject({ envio: { id: a.id, situacao: 'enviado', respondidoEm: null }, podeEnviar: false, podeReenviar: false });
    expect(Object.keys(aguardando.envio!).sort()).toEqual(['enviadoEm', 'id', 'respondidoEm', 'situacao']);
    await withTenant(ctxPaciente(T.tenantId, p.id), (tx) => tx.execute(sql`update questionario_envios set situacao = 'respondido', respostas = '{"x":"y"}'::jsonb, respondido_via = 'app' where id = ${a.id}`), app.db);
    expect(await bloco(T, c1)).toMatchObject({ envio: { situacao: 'respondido', respondidoEm: expect.any(Date) }, podeEnviar: false });

    const c2 = await consulta(T, p.id, 4);
    const b = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c2 }, deps);
    await cancelarEnvio(T.ctx, p.id, b.id, deps);
    expect(await bloco(T, c2)).toMatchObject({ envio: { id: b.id, situacao: 'cancelado' }, podeEnviar: false, podeReenviar: true });
    // o novo envio aberto passa à frente do cancelado
    const b2 = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c2 }, deps);
    expect(await bloco(T, c2)).toMatchObject({ envio: { id: b2.id, situacao: 'enviado' } });

    const c3 = await consulta(T, p.id, 5);
    const v = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c3 }, deps);
    await expirar(v.id);
    expect(await bloco(T, c3)).toMatchObject({ envio: { situacao: 'expirado' }, podeReenviar: true });
  });

  it('"Vencido" ou "Cancelado" numa consulta passada ou cancelada: sem "Reenviar" (o envio novo sairia sem consulta, fora do bloco)', async () => {
    const { T, p, modeloId } = await cenario();
    // cancelado e, depois, a consulta já começou (o relógio da leitura passa do início)
    const c1 = await consulta(T, p.id, 3);
    const a = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c1 }, deps);
    await cancelarEnvio(T.ctx, p.id, a.id, deps);
    const depois = { db: app.db, now: new Date(Date.now() + 10 * DIA) };
    expect(await questionarioDaConsulta(T.ctx, c1, depois)).toMatchObject({ envio: { situacao: 'cancelado' }, consultaAberta: false, podeReenviar: false, impedimento: null });
    // vencido no início da consulta
    const c2 = await consulta(T, p.id, 4);
    const v = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c2 }, deps);
    await expirar(v.id);
    expect(await questionarioDaConsulta(T.ctx, c2, depois)).toMatchObject({ envio: { situacao: 'expirado' }, consultaAberta: false, podeReenviar: false });
    // consulta cancelada (o worker cancela o envio dela)
    const c3 = await consulta(T, p.id, 5);
    const e = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c3 }, deps);
    await cancelarEnvio(T.ctx, p.id, e.id, deps);
    await withTenant(T.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() }).where(eq(appointments.id, c3)), app.db);
    expect(await bloco(T, c3)).toMatchObject({ envio: { situacao: 'cancelado' }, consultaAberta: false, podeReenviar: false, impedimento: null });
  });

  it('consulta passada, cancelada, realizada ou que faltou: sem formulário', async () => {
    const { T, p } = await cenario();
    for (const c of [
      await consulta(T, p.id, -2),
      await consulta(T, p.id, 3, { status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() }),
      await consulta(T, p.id, -3, { status: 'realizada' }),
      await consulta(T, p.id, -4, { status: 'faltou' }),
    ])
      expect(await bloco(T, c), c).toMatchObject({ envio: null, consultaAberta: false, podeEnviar: false });
  });

  it('pedido do paciente ainda não aceito (`solicitada`, Plano 23), futuro: sem formulário e sem "Reenviar"; aceito, o formulário aparece', async () => {
    const { T, p } = await cenario();
    const pedido = await pedidoDoPaciente(app.db, T, p.id, new Date(Date.now() + 3 * DIA + ++seq * 2 * 3_600_000));
    expect(await bloco(T, pedido)).toMatchObject({ consulta: { status: 'solicitada' }, envio: null, daRemarcada: null, consultaAberta: false, podeEnviar: false, podeReenviar: false, impedimento: null });
    await withTenant(T.ctx, (tx) => tx.update(appointments).set({ status: 'agendada' }).where(eq(appointments.id, pedido)), app.db);
    expect(await bloco(T, pedido)).toMatchObject({ envio: null, consultaAberta: true, podeEnviar: true });
  });

  it('remarcação (RN-535): a consulta nova mostra o envio respondido da antiga, sem formulário', async () => {
    const { T, p, modeloId } = await cenario();
    const antiga = await consulta(T, p.id, 2);
    const e = await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: antiga }, deps);
    await withTenant(ctxPaciente(T.tenantId, p.id), (tx) => tx.execute(sql`update questionario_envios set situacao = 'respondido', respostas = '{"x":"y"}'::jsonb, respondido_via = 'app' where id = ${e.id}`), app.db);
    await withTenant(T.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'paciente', canceladaEm: new Date() }).where(eq(appointments.id, antiga)), app.db);
    const nova = await consulta(T, p.id, 6, { remarcadaDe: antiga });
    const [inicioAntiga] = await owner.db.select({ inicio: appointments.inicio }).from(appointments).where(eq(appointments.id, antiga));
    expect(await bloco(T, nova)).toMatchObject({ envio: null, daRemarcada: { id: e.id, consultaInicio: inicioAntiga.inicio }, podeEnviar: false });
  });

  it('paciente arquivado, sem e-mail ou bloqueado: sem formulário nem "Reenviar", com o texto da §6.2', async () => {
    const { T, modeloId } = await cenario();
    const a = await novoPaciente(app.db, T.ctx);
    const ca = await consulta(T, a.id, 3);
    const e = await enviarQuestionario(T.ctx, a.id, { modeloId, appointmentId: ca }, deps);
    await cancelarEnvio(T.ctx, a.id, e.id, deps);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update patients set status = 'arquivado' where id = ${a.id}`), app.db);
    expect(await bloco(T, ca)).toMatchObject({ envio: { situacao: 'cancelado' }, podeReenviar: false, impedimento: M.arquivado });
    const semEmail = await novoPaciente(app.db, T.ctx, { email: '' });
    expect(await bloco(T, await consulta(T, semEmail.id, 3))).toMatchObject({ podeEnviar: false, consultaAberta: true, impedimento: M.semEmail });
    const bloqueado = await novoPaciente(app.db, T.ctx);
    const cb = await consulta(T, bloqueado.id, 3);
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${bloqueado.id}`);
    expect(await bloco(T, cb)).toMatchObject({ podeEnviar: false, impedimento: M.bloqueado, soLeitura: true });
    expect(await bloco(T, ca)).toMatchObject({ soLeitura: false }); // arquivado: só o envio novo é que não sai
  });

  it('sem trilha (só situação e datas); só a sessão nutri; consulta de outro consultório → null', async () => {
    const { T, p, modeloId } = await cenario();
    const c = await consulta(T, p.id, 3);
    await enviarQuestionario(T.ctx, p.id, { modeloId, appointmentId: c }, deps);
    const antes = (await owner.db.select({ n: count() }).from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'ler'))))[0].n;
    await bloco(T, c);
    expect((await owner.db.select({ n: count() }).from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'ler'))))[0].n).toBe(antes);
    await expect(questionarioDaConsulta(ctxPaciente(T.tenantId, p.id), c, { db: app.db })).rejects.toThrow('questionarios: só a sessão nutri');
    const outro = await novoTenant(app.db);
    expect(await bloco(outro, c)).toBeNull();
    expect(await bloco(T, 'xyz')).toBeNull();
  });
});
