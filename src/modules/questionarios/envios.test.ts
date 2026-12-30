import { afterAll, describe, expect, inject, it } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import { consultaDireta } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { ctxPaciente, emailsNaFila, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { pedidoDoPaciente } from '../../../test/questionarios';
import { definirAssinaturaDeTeste } from '../../../test/planos';
import { RecursoForaDoPlano } from '@/modules/planos/recursos';
import { closeDb } from '@/db/client';
import { anamnesisTemplates, appointments, auditLog, notifications, patients, questionarioEnvios, type NotificationRow, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { renderEmail } from '@/email/templates';
import type { EmailJobData } from '@/email/types';
import { getBoss, stopBoss } from '@/jobs/boss';
import { pushDaNotificacao } from '@/modules/notificacoes/mensagens';
import { salvarModelo } from '@/modules/pacientes/anamnese';
import { ENVIO_VISIVEL, MSG_ENVIO as M, NOME_QUESTIONARIO_PADRAO } from './constantes';
import { abrirEnvio, cancelarEnvio, EnvioError, enviarQuestionario, listarEnvios, opcoesDeEnvio, reenviar } from './envios';
import { lerLink, macDoLinkConfere } from './link-token';
import { arquivarQuestionario, listarQuestionarios, salvarQuestionario } from './modelos';

/**
 * Plano 27, Tarefa 3 (US-521, RN-523 a RN-526, RN-530, RN-559): envio manual pela ficha e pela consulta, avisos na mesma
 * transação, cancelar e reenviar, a lista e a abertura (auditadas) e o filtro do envio aberto (`ENVIO_VISIVEL`).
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
const DIA = 24 * 60 * 60 * 1000;
const deps = { db: app.db, appUrl: APP_URL };
const MARCADOR = 'Questionário gestante MARCADOR-CS521';

const erros = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof EnvioError) return e.erros;
    throw e;
  }
  throw new Error('esperava EnvioError');
};

type Cenario = TenantDeTeste & { modeloId: string };
/** Consultório com o "Questionário pré-consulta" (a primeira leitura cria) e um segundo modelo com nome que diz uma condição. */
async function cenario(): Promise<Cenario & { marcadorId: string }> {
  const T = await novoTenant(app.db);
  const [padrao] = await listarQuestionarios(T.ctx, app.db);
  const marcadorId = await salvarQuestionario(T.ctx, null, { nome: MARCADOR, introducao: 'Abertura', perguntas: [{ tipo: 'texto_curto', rotulo: 'Semanas de gestação?', obrigatoria: true }] }, app.db);
  return { ...T, modeloId: padrao.id, marcadorId };
}
let seq = 0;
/** Consulta futura (em `dias` dias, horário único por chamada para não colidir no EXCLUDE). */
const consulta = (C: TenantDeTeste, patientId: string, dias = 3, extra: Partial<typeof appointments.$inferInsert> = {}) =>
  consultaDireta(app.db, C.ctx, patientId, new Date(Date.now() + dias * DIA + ++seq * 2 * 3_600_000), 60, extra);
const envio = async (C: TenantDeTeste, id: string) => (await owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.id, id)))[0];
const pushes = (patientId: string) => owner.db.select().from(notifications).where(eq(notifications.patientId, patientId));
const leituras = (patientId: string) =>
  owner.db
    .select({ entidade: auditLog.entidade, entidadeId: auditLog.entidadeId, ator: auditLog.actorUserId })
    .from(auditLog)
    .where(and(eq(auditLog.patientId, patientId), eq(auditLog.acao, 'ler')));
const responder = (C: TenantDeTeste, envioId: string, patientId: string) =>
  withTenant(
    ctxPaciente(C.tenantId, patientId),
    (tx) => tx.execute(sql`update questionario_envios set situacao = 'respondido', respostas = '{"x":"Emagrecer"}'::jsonb, respondido_via = 'app' where id = ${envioId}`),
    app.db,
  );
const bloquear = (patientId: string) =>
  owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${patientId}`);

describe('enviarQuestionario (US-521, RN-523, RN-524)', () => {
  it('pela ficha, ligado a uma consulta: snapshot, origem "nutri", enviado_por = a usuária, expira_em = início da consulta', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const consultaId = await consulta(C, p.id);
    const { id } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.marcadorId, appointmentId: consultaId }, deps);
    const e = await envio(C, id);
    const [c] = await owner.db.select({ inicio: appointments.inicio }).from(appointments).where(eq(appointments.id, consultaId));
    expect(e).toMatchObject({ patientId: p.id, appointmentId: consultaId, modeloId: C.marcadorId, origem: 'nutri', enviadoPor: C.nutriId, situacao: 'enviado', respostas: null });
    expect(e.expiraEm.getTime()).toBe(c.inicio.getTime());
    expect(e.modeloSnapshot).toEqual({ nome: MARCADOR, introducao: 'Abertura', perguntas: [expect.objectContaining({ rotulo: 'Semanas de gestação?', tipo: 'texto_curto', obrigatoria: true })] });
  });

  it('sem consulta ("Sem consulta ligada"): vence 14 dias depois', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const { id } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: '' }, deps);
    const e = await envio(C, id);
    expect(e.appointmentId).toBeNull();
    expect(Math.abs(e.expiraEm.getTime() - e.enviadoEm.getTime() - 14 * DIA)).toBeLessThan(60_000);
  });

  it('avisos na mesma transação (RN-526): um e-mail "questionario_link" com o link assinado (e-mail atual) e, com conta, um push sem consulta', async () => {
    const C = await cenario();
    const { paciente: comConta, email } = await pacienteComConta(app.db, C, { nome: 'Ana Souza' });
    const consultaId = await consulta(C, comConta.id);
    const { id } = await enviarQuestionario(C.ctx, comConta.id, { modeloId: C.marcadorId, appointmentId: consultaId }, deps);
    const msgs = await emailsNaFila('questionario_link', email);
    expect(msgs).toHaveLength(1);
    const msg = msgs[0];
    // as chaves da mensagem: nada do modelo (nome, perguntas) nem do paciente além do primeiro nome e do e-mail de destino
    expect(Object.keys(msg).sort()).toEqual(['consulta', 'consultorio', 'link', 'nome', 'para', 'tipo', 'validoAte']);
    expect(msg).toMatchObject({ para: email, nome: 'Ana', consultorio: 'Debby Silva' });
    expect(msg.link.startsWith(`${APP_URL}/questionario/`)).toBe(true);
    const l = lerLink(msg.link.slice(`${APP_URL}/questionario/`.length))!;
    expect(l).toMatchObject({ tenantId: C.tenantId, patientId: comConta.id, envioId: id });
    expect(macDoLinkConfere(l, email)).toBe(true);
    expect(macDoLinkConfere(l, 'outra@ex.com')).toBe(false);
    // o job da fila: só o tenant e o conteúdo cifrado
    const jobs = (await (await getBoss()).findJobs<EmailJobData>('email')).filter((j) => j.data.tenantId === C.tenantId);
    expect(jobs).toHaveLength(1);
    expect(Object.keys(jobs[0].data).sort()).toEqual(['selado', 'tenantId']);
    expect(JSON.stringify(jobs[0].data)).not.toContain(MARCADOR);
    // push: canal push, tipo questionario_novo, sem consulta
    const [n] = await pushes(comConta.id);
    expect(n).toMatchObject({ canal: 'push', tipo: 'questionario_novo', appointmentId: null, status: 'pendente' });
    // CS-521: nem o e-mail renderizado nem o push levam o nome do modelo ou as perguntas
    const r = renderEmail(msg);
    for (const t of [MARCADOR, 'gestante', 'Semanas de gestação']) expect(r.subject + r.text + r.html, t).not.toContain(t);
    const [t] = await owner.db.execute(sql`select * from tenants where id = ${C.tenantId}`).then((x) => x.rows);
    const push = pushDaNotificacao({ n: n as NotificationRow, paciente: comConta as PatientRow, consulta: null, tenant: t as unknown as TenantRow, agora: new Date() }, { appUrl: APP_URL, chaveLinks: Buffer.alloc(32) })!;
    expect(push.corpo).toBe('Sua nutricionista enviou um questionário para você responder.');
    for (const x of [MARCADOR, 'gestante']) expect(JSON.stringify(push), x).not.toContain(x);
  });

  it('sem conta no app: só o e-mail, nenhuma linha de push', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    expect(await emailsNaFila('questionario_link', p.email)).toHaveLength(1);
    expect(await pushes(p.id)).toEqual([]);
  });

  it('paciente arquivado, bloqueado, anonimizado e sem e-mail: recusados com os textos da §6.2, nada gravado nem enfileirado', async () => {
    const C = await cenario();
    const arquivado = await novoPaciente(app.db, C.ctx, { status: 'arquivado' });
    const bloqueado = await novoPaciente(app.db, C.ctx);
    await bloquear(bloqueado.id);
    const anonimizado = await novoPaciente(app.db, C.ctx);
    await owner.db.execute(sql`update patients set anonimizado_em = now() where id = ${anonimizado.id}`);
    const semEmail = await novoPaciente(app.db, C.ctx, { email: '' });
    expect(await erros(enviarQuestionario(C.ctx, arquivado.id, { modeloId: C.modeloId }, deps))).toEqual({ geral: M.arquivado });
    expect(await erros(enviarQuestionario(C.ctx, bloqueado.id, { modeloId: C.modeloId }, deps))).toEqual({ geral: M.bloqueado });
    expect(await erros(enviarQuestionario(C.ctx, anonimizado.id, { modeloId: C.modeloId }, deps))).toEqual({ geral: M.bloqueado });
    expect(await erros(enviarQuestionario(C.ctx, semEmail.id, { modeloId: C.modeloId }, deps))).toEqual({ geral: M.semEmail });
    expect(M.arquivado).toBe('Paciente arquivado: reative o cadastro para enviar questionários.');
    expect(M.bloqueado).toBe('Paciente bloqueado: só consulta.');
    expect(M.semEmail).toBe('Cadastre o e-mail do paciente para enviar questionários.');
    expect(await owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.tenantId, C.tenantId))).toEqual([]);
    expect((await (await getBoss()).findJobs<EmailJobData>('email')).filter((j) => j.data.tenantId === C.tenantId)).toEqual([]);
  });

  it('modelo de anamnese, arquivado, de outro consultório, inexistente ou malformado → "Modelo de questionário não encontrado."', async () => {
    const C = await cenario();
    const D = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const anamnese = await salvarModelo(C.ctx, null, { nome: 'Anamnese geral', perguntas: [{ tipo: 'texto_curto', rotulo: 'Queixa', obrigatoria: false }] }, app.db);
    await arquivarQuestionario(C.ctx, C.marcadorId, app.db);
    for (const modeloId of [anamnese, C.marcadorId, D.modeloId, '0b6c3c9e-8a3f-4a1d-9a54-6f7c2a1e9d11', 'xyz', undefined, 42])
      expect(await erros(enviarQuestionario(C.ctx, p.id, { modeloId }, deps)), String(modeloId)).toEqual({ modeloId: 'Modelo de questionário não encontrado.' });
  });

  it('consulta de outro paciente, passada, cancelada, realizada, faltou ou malformada → "Escolha uma consulta futura deste paciente."', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const outro = await novoPaciente(app.db, C.ctx);
    const doOutro = await consulta(C, outro.id);
    const passada = await consulta(C, p.id, -3);
    const cancelada = await consulta(C, p.id, 4, { status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() });
    // o módulo só aceita `agendada`/`confirmada` (lista fechada); a `solicitada` do Plano 23 tem o caso dela logo abaixo
    const realizada = await consulta(C, p.id, 5, { status: 'realizada' });
    const faltou = await consulta(C, p.id, 6, { status: 'faltou' });
    const D = await cenario();
    const deOutroConsultorio = await consulta(D, (await novoPaciente(app.db, D.ctx)).id);
    for (const appointmentId of [doOutro, passada, cancelada, realizada, faltou, deOutroConsultorio, 'xyz', 7])
      expect(await erros(enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId }, deps)), String(appointmentId)).toEqual({
        appointmentId: 'Escolha uma consulta futura deste paciente.',
      });
    // confirmada vale
    const confirmada = await consulta(C, p.id, 7, { status: 'confirmada', confirmadaVia: 'link' });
    await expect(enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: confirmada }, deps)).resolves.toHaveProperty('id');
  });

  it('pedido do paciente ainda não aceito (`solicitada`, Plano 23) → "Escolha uma consulta futura deste paciente.", fora do seletor e nada gravado; aceito, vale', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const pedido = await pedidoDoPaciente(app.db, C, p.id, new Date(Date.now() + 3 * DIA));
    expect(await erros(enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: pedido }, deps))).toEqual({
      appointmentId: 'Escolha uma consulta futura deste paciente.',
    });
    expect((await opcoesDeEnvio(C.ctx, p.id, deps)).consultas).toEqual([]);
    expect(await owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.patientId, p.id))).toEqual([]);
    // a nutricionista aceita o pedido (solicitada → agendada): a consulta passa a valer, no seletor e no envio
    await withTenant(C.ctx, (tx) => tx.update(appointments).set({ status: 'agendada' }).where(eq(appointments.id, pedido)), app.db);
    expect((await opcoesDeEnvio(C.ctx, p.id, deps)).consultas.map((c) => c.id)).toEqual([pedido]);
    await expect(enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: pedido }, deps)).resolves.toHaveProperty('id');
  });

  it('um por consulta: com envio "enviado" ou "respondido" → "Esta consulta já tem questionário."; o cancelado não conta', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const c1 = await consulta(C, p.id);
    const primeiro = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: c1 }, deps);
    expect(await erros(enviarQuestionario(C.ctx, p.id, { modeloId: C.marcadorId, appointmentId: c1 }, deps))).toEqual({ appointmentId: 'Esta consulta já tem questionário.' });
    await responder(C, primeiro.id, p.id);
    expect(await erros(enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: c1 }, deps))).toEqual({ appointmentId: 'Esta consulta já tem questionário.' });
    const c2 = await consulta(C, p.id, 9);
    const doC2 = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: c2 }, deps);
    await cancelarEnvio(C.ctx, p.id, doC2.id, deps);
    await expect(enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: c2 }, deps)).resolves.toHaveProperty('id');
    // dois envios simultâneos para a mesma consulta: um só passa (a trava do paciente serializa)
    const c3 = await consulta(C, p.id, 10);
    const r = await Promise.allSettled([1, 2, 3].map(() => enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: c3 }, deps)));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    for (const x of r.filter((y) => y.status === 'rejected')) expect((x as PromiseRejectedResult).reason).toBeInstanceOf(EnvioError);
  });

  it('só a sessão nutri, conferido antes de abrir a transação', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    for (const ctx of [ctxPaciente(C.tenantId, p.id), { tenantId: C.tenantId, role: 'worker' } as TenantContext])
      await expect(enviarQuestionario(ctx, p.id, { modeloId: C.modeloId }, deps)).rejects.toThrow('questionarios: só a sessão nutri');
  });
});

describe('opcoesDeEnvio (RN-522, RN-539)', () => {
  it('consultório sem nenhum modelo de questionário: cria o padrão e o devolve selecionado (sem abrir Configurações)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const o = await opcoesDeEnvio(T.ctx, p.id, deps);
    expect(o.modelos).toEqual([{ id: expect.any(String), nome: NOME_QUESTIONARIO_PADRAO, padrao: true }]);
    expect(o.selecionado).toBe(o.modelos[0].id);
    expect(o.aviso).toBeNull();
    expect(o.impedimento).toBeNull();
    const [m] = await owner.db.select().from(anamnesisTemplates).where(and(eq(anamnesisTemplates.tenantId, T.tenantId), eq(anamnesisTemplates.finalidade, 'questionario')));
    expect(m.padrao).toBe(true);
  });

  it('todos arquivados: lista vazia com o texto da §6.2 (arquivar não recria o padrão)', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    await arquivarQuestionario(C.ctx, C.modeloId, app.db);
    await arquivarQuestionario(C.ctx, C.marcadorId, app.db);
    const o = await opcoesDeEnvio(C.ctx, p.id, deps);
    expect(o.modelos).toEqual([]);
    expect(o.selecionado).toBeNull();
    expect(o.aviso).toBe('Nenhum questionário ativo. Crie um em Configurações › Questionários pré-consulta.');
  });

  it('consultas: só as futuras agendadas/confirmadas deste paciente e sem envio aberto ou respondido, em ordem; o impedimento do paciente', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const outro = await novoPaciente(app.db, C.ctx);
    const livre = await consulta(C, p.id, 3);
    const comEnvio = await consulta(C, p.id, 2);
    await consulta(C, p.id, -2);
    await consulta(C, p.id, 5, { status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() });
    await consulta(C, outro.id, 4);
    await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: comEnvio }, deps);
    const o = await opcoesDeEnvio(C.ctx, p.id, deps);
    expect(o.consultas.map((c) => c.id)).toEqual([livre]);
    expect(o.consultas[0].rotulo).toMatch(/^\d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}$/);
    expect(o.modelos.map((m) => m.nome)).toEqual([NOME_QUESTIONARIO_PADRAO, MARCADOR]); // o padrão primeiro
    const arquivado = await novoPaciente(app.db, C.ctx, { status: 'arquivado' });
    expect((await opcoesDeEnvio(C.ctx, arquivado.id, deps)).impedimento).toBe(M.arquivado);
    const semEmail = await novoPaciente(app.db, C.ctx, { email: '' });
    expect((await opcoesDeEnvio(C.ctx, semEmail.id, deps)).impedimento).toBe(M.semEmail);
    await bloquear(outro.id);
    expect((await opcoesDeEnvio(C.ctx, outro.id, deps)).impedimento).toBe(M.bloqueado);
  });
});

describe('cancelarEnvio e reenviar (RN-525, RN-559)', () => {
  it('cancelar: só de "enviado", só a sessão nutri; vira cancelado (motivo nutri, por quem cancelou)', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const { id } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    await expect(cancelarEnvio(ctxPaciente(C.tenantId, p.id), p.id, id, deps)).rejects.toThrow('questionarios: só a sessão nutri');
    await cancelarEnvio(C.ctx, p.id, id, deps);
    expect(await envio(C, id)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'nutri', canceladoPor: C.nutriId });
    expect(M.cancelado).toBe('Envio cancelado.');
    // de novo: não está mais aguardando
    expect(await erros(cancelarEnvio(C.ctx, p.id, id, deps))).toEqual({ geral: M.naoAberto });
    const respondido = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    await responder(C, respondido.id, p.id);
    expect(await erros(cancelarEnvio(C.ctx, p.id, respondido.id, deps))).toEqual({ geral: 'Este envio já foi respondido.' });
    expect((await envio(C, respondido.id)).situacao).toBe('respondido');
  });

  it('o paciente responde entre a leitura e a gravação (duas conexões): "Este envio já foi respondido.", nada muda', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const { id } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    const conexao: PoolClient = await app.pool.connect();
    try {
      await conexao.query('begin');
      await conexao.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'paciente', true), set_config('app.patient_id', $2, true), set_config('app.user_id', $3, true)`, [
        C.tenantId,
        p.id,
        C.nutriId, // qualquer ator: a sessão com conta
      ]);
      // a resposta (responderQuestionario): trava o titular FOR KEY SHARE e grava; o commit fica segurado
      await conexao.query('select 1 from patients where id = $1 for key share', [p.id]);
      await conexao.query(`update questionario_envios set situacao = 'respondido', respostas = '{"x":"y"}'::jsonb, respondido_via = 'app' where id = $1`, [id]);
      const cancelar = cancelarEnvio(C.ctx, p.id, id, deps).then(
        () => null,
        (e: unknown) => e,
      );
      // o cancelamento fica parado na trava do paciente (FOR UPDATE × FOR KEY SHARE) até a resposta confirmar
      for (let i = 0; i < 400; i++) {
        const { rows } = await owner.pool.query(`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query ilike '%from "patients"%for update%'`);
        if (rows[0].n > 0) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      await conexao.query('commit');
      const e = await cancelar;
      expect(e).toBeInstanceOf(EnvioError);
      expect((e as EnvioError).erros).toEqual({ geral: 'Este envio já foi respondido.' });
    } finally {
      await conexao.query('rollback').catch(() => undefined);
      conexao.release();
    }
    expect(await envio(C, id)).toMatchObject({ situacao: 'respondido', canceladoEm: null, canceladoMotivo: null });
  });

  it('reenviar de cancelado ou expirado: envio novo com o mesmo modelo e a mesma consulta (se ainda servir); sem consulta que sirva, sem consulta', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const c1 = await consulta(C, p.id);
    const a = await enviarQuestionario(C.ctx, p.id, { modeloId: C.marcadorId, appointmentId: c1 }, deps);
    expect(await erros(reenviar(C.ctx, p.id, a.id, deps))).toEqual({ geral: M.naoAberto }); // ainda aguardando: não reenvia
    await cancelarEnvio(C.ctx, p.id, a.id, deps);
    const b = await reenviar(C.ctx, p.id, a.id, deps);
    expect(b.id).not.toBe(a.id);
    expect(b.appointmentId).toBe(c1); // a consulta do envio novo volta a quem chamou (o bloco da consulta decide a volta)
    expect(await envio(C, b.id)).toMatchObject({ modeloId: C.marcadorId, appointmentId: c1, situacao: 'enviado', origem: 'nutri' });
    expect((await envio(C, a.id)).situacao).toBe('cancelado'); // nunca reabre o antigo
    // expirado (pelo worker), com a consulta já cancelada: o novo sai sem consulta
    await cancelarEnvio(C.ctx, p.id, b.id, deps);
    await withTenant(C.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() }).where(eq(appointments.id, c1)), app.db);
    const semConsulta = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    await owner.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update questionario_envios set situacao = 'expirado' where id = ${semConsulta.id}`);
    });
    const c = await reenviar(C.ctx, p.id, b.id, deps);
    expect(c.appointmentId).toBeNull();
    expect(await envio(C, c.id)).toMatchObject({ modeloId: C.marcadorId, appointmentId: null });
    const d = await reenviar(C.ctx, p.id, semConsulta.id, deps);
    expect(await envio(C, d.id)).toMatchObject({ modeloId: C.modeloId, situacao: 'enviado' });
    // de paciente arquivado: o texto do arquivado
    await withTenant(C.ctx, (tx) => tx.update(patients).set({ status: 'arquivado' }).where(eq(patients.id, p.id)), app.db);
    expect(await erros(reenviar(C.ctx, p.id, a.id, deps))).toEqual({ geral: M.arquivado });
  });
});

describe('listarEnvios, abrirEnvio (RN-530)', () => {
  it('lista: um auditRead de lista (entidade questionario) só com linhas; com o nome do modelo, a situação e as datas', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    expect(await listarEnvios(C.ctx, p.id, deps)).toEqual([]);
    expect(await leituras(p.id)).toEqual([]);
    const c1 = await consulta(C, p.id);
    const a = await enviarQuestionario(C.ctx, p.id, { modeloId: C.marcadorId, appointmentId: c1 }, deps);
    const b = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    const lista = await listarEnvios(C.ctx, p.id, deps);
    expect(lista.map((e) => e.id)).toEqual([b.id, a.id]); // mais recente primeiro
    expect(lista[1]).toMatchObject({ nomeModelo: MARCADOR, situacao: 'enviado', origem: 'nutri', consultaInicio: expect.any(Date) });
    expect(await leituras(p.id)).toEqual([{ entidade: 'questionario', entidadeId: null, ator: C.nutriId }]);
  });

  it('abrir: um auditRead com o id do envio; de outro paciente ou inexistente → null, sem trilha', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const outro = await novoPaciente(app.db, C.ctx);
    const { id } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.marcadorId }, deps);
    expect(await abrirEnvio(C.ctx, outro.id, id, deps)).toBeNull();
    expect(await abrirEnvio(C.ctx, p.id, 'xyz', deps)).toBeNull();
    expect(await leituras(outro.id)).toEqual([]);
    const e = (await abrirEnvio(C.ctx, p.id, id, deps))!;
    expect(e).toMatchObject({ id, situacao: 'enviado', snapshot: { nome: MARCADOR }, respostas: null, respondidoVia: null });
    expect(await leituras(p.id)).toEqual([{ entidade: 'questionario', entidadeId: id, ator: C.nutriId }]);
  });
});

describe('ENVIO_VISIVEL (RN-524, QP-D53)', () => {
  it('aberto: enviado, não vencido e, com consulta, a consulta não cancelada e ainda não começada (mesmo com expira_em no futuro)', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const futura = await consulta(C, p.id, 3);
    const aCancelar = await consulta(C, p.id, 4);
    const aMover = await consulta(C, p.id, 5);
    const aberto = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: futura }, deps);
    const deCancelada = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: aCancelar }, deps);
    const deMovida = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId, appointmentId: aMover }, deps);
    const avulso = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    const respondido = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    await responder(C, respondido.id, p.id);
    // a consulta cancelada e a movida para um horário que já passou, antes da rodada do worker (o envio continua "enviado" e
    // com expira_em no futuro)
    await withTenant(C.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() }).where(eq(appointments.id, aCancelar)), app.db);
    const passou = new Date(Date.now() - 2 * 3_600_000);
    await withTenant(C.ctx, (tx) => tx.update(appointments).set({ inicio: passou, fim: new Date(passou.getTime() + 3_600_000) }).where(eq(appointments.id, aMover)), app.db);
    expect((await envio(C, deCancelada.id)).situacao).toBe('enviado');
    expect((await envio(C, deMovida.id)).expiraEm.getTime()).toBeGreaterThan(Date.now());
    const visiveis = async (ctx: TenantContext, agora = new Date()) =>
      (await withTenant(ctx, (tx) => tx.select({ id: questionarioEnvios.id }).from(questionarioEnvios).where(and(eq(questionarioEnvios.patientId, p.id), ENVIO_VISIVEL(agora))), app.db))
        .map((x) => x.id)
        .sort();
    const esperado = [aberto.id, avulso.id].sort();
    // na sessão do paciente (com e sem login) e na da nutricionista, o mesmo resultado
    expect(await visiveis(ctxPaciente(C.tenantId, p.id))).toEqual(esperado);
    expect(await visiveis({ tenantId: C.tenantId, role: 'paciente', patientId: p.id, semConta: true })).toEqual(esperado);
    expect(await visiveis(C.ctx)).toEqual(esperado);
    // depois do prazo (sem consulta: 14 dias) e do início da consulta: nada
    expect(await visiveis(C.ctx, new Date(Date.now() + 15 * DIA))).toEqual([]);
  });
});

describe('plano do consultório (Planos e Cobrança, E1-03)', () => {
  const totalDeEnvios = async (C: TenantDeTeste) => (await owner.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.tenantId, C.tenantId))).length;

  it('ativa/essencial: não envia nem reenvia, e nada é gravado', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    // um envio de antes da troca de plano, cancelado, para o reenvio
    const { id } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    await cancelarEnvio(C.ctx, p.id, id, deps);
    await definirAssinaturaDeTeste(owner.db, C.tenantId, 'ativa', 'essencial');
    const antes = await totalDeEnvios(C);
    await expect(enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps)).rejects.toBeInstanceOf(RecursoForaDoPlano);
    await expect(reenviar(C.ctx, p.id, id, deps)).rejects.toBeInstanceOf(RecursoForaDoPlano);
    expect(await totalDeEnvios(C)).toBe(antes);
  });

  it('ativa/consultorio envia; isenta envia e reenvia (nada muda para as contas atuais)', async () => {
    for (const [estado, plano] of [['ativa', 'consultorio'], ['isenta', null]] as const) {
      const C = await cenario();
      await definirAssinaturaDeTeste(owner.db, C.tenantId, estado, plano);
      const p = await novoPaciente(app.db, C.ctx);
      const { id } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
      await cancelarEnvio(C.ctx, p.id, id, deps);
      await reenviar(C.ctx, p.id, id, deps);
      expect(await totalDeEnvios(C)).toBe(2);
    }
  });

  it('o envio já feito continua cancelável depois que o plano cai para o Essencial', async () => {
    const C = await cenario();
    const p = await novoPaciente(app.db, C.ctx);
    const { id } = await enviarQuestionario(C.ctx, p.id, { modeloId: C.modeloId }, deps);
    await definirAssinaturaDeTeste(owner.db, C.tenantId, 'ativa', 'essencial');
    await cancelarEnvio(C.ctx, p.id, id, deps);
    expect((await envio(C, id)).situacao).toBe('cancelado');
  });
});
