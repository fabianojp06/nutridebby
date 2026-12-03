import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { and, eq, inArray, like } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { consultaDireta } from '../../../test/agenda';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { envioDireto, esperarTravaDe, lerEnvio } from '../../../test/questionarios';
import { closeDb } from '@/db/client';
import { auditLog, notifications, tenants, type PatientRow } from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import { EMAIL_FINALIDADE } from '@/email/queue';
import { renderEmail } from '@/email/templates';
import type { EmailJobData, EmailMessage } from '@/email/types';
import { getBoss, stopBoss } from '@/jobs/boss';
import { openSecret } from '@/lib/crypto';
import { logger } from '@/lib/logger';
import { filtrarEvento } from '@/lib/sentry-filtro';
import { pushDaNotificacao } from '@/modules/notificacoes/mensagens';
import { POST as responderNaRota } from '@/app/api/questionario/[token]/route';
import { processarQuestionariosAutomaticos } from './automatico-job';
import { enviarQuestionario } from './envios';
import { abrirPeloLink, responderPeloLink } from './link';
import { assinarLink } from './link-token';
import { configurarEnvioAutomatico, salvarQuestionario } from './modelos';
import { abrirParaResponder, responderQuestionario } from './paciente';

/**
 * CS-521 / RNF-524 / QP-D62 (molde `src/modules/ia/logs.test.ts`): respostas e nome de modelo marcadores — envio manual,
 * resposta pelo app e pelo link, recusa (campo inválido, envio fechado) e erro (corpo inválido na rota, evento do Sentry) —
 * nunca aparecem em log, fila, e-mail, push, `audit_log` nem no evento do Sentry. O envio automático (Tarefa 5, RN-551):
 * o job `questionarios-automaticos` — criação, recusa do titular bloqueado e falha da manutenção — também não.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const MODELO = 'MARCADOR-MODELO-Q27';
const PERGUNTA = 'MARCADOR-PERGUNTA-Q27';
const RESPOSTA = 'MARCADOR-RESPOSTA-Q27';
const marcadores = (s: string) => [MODELO, PERGUNTA, RESPOSTA].filter((m) => s.includes(m)).concat(s.includes('MARCADOR-') ? ['MARCADOR-'] : []);

describe('CS-521: nada do questionário em log, fila, e-mail, push, audit_log ou Sentry', () => {
  it('envio manual, resposta pelo app e pelo link, recusa e erro', async () => {
    const espioes = (['info', 'warn', 'error', 'debug'] as const).map((n) => vi.spyOn(logger, n));
    try {
      const T = await novoTenant(app.db);
      const modeloId = await salvarQuestionario(
        T.ctx,
        null,
        { nome: `Questionário ${MODELO}`, introducao: `Abertura ${MODELO}`, perguntas: [{ tipo: 'texto_longo', rotulo: PERGUNTA, obrigatoria: true }, { tipo: 'numero', rotulo: `Peso ${PERGUNTA}`, obrigatoria: false }] },
        app.db,
      );
      // envio manual (e-mail e push na mesma transação)
      const { paciente: p, userId, email } = await pacienteComConta(app.db, T);
      const { id: envioApp } = await enviarQuestionario(T.ctx, p.id, { modeloId }, { db: app.db, appUrl: 'https://x' });
      const [snapshot] = (await lerEnvio(owner.db, envioApp)).modeloSnapshot.perguntas;
      const ctx: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: p.id, actorUserId: userId, ip: '198.51.100.9' };
      // app: recusa (número inválido com o marcador), depois a resposta
      expect(await responderQuestionario(ctx, envioApp, { [snapshot.id]: RESPOSTA, [(await lerEnvio(owner.db, envioApp)).modeloSnapshot.perguntas[1].id]: RESPOSTA }, { db: app.db })).toMatchObject({ ok: false });
      expect((await abrirParaResponder(ctx, envioApp, { db: app.db }))?.estado).toBe('aberto');
      expect(await responderQuestionario(ctx, envioApp, { [snapshot.id]: `${RESPOSTA} app` }, { db: app.db })).toEqual({ ok: true });
      // link: abertura, resposta e a recusa do envio já respondido
      const envioLink = await envioDireto(app.db, T, p.id, { snapshot: (await lerEnvio(owner.db, envioApp)).modeloSnapshot });
      const token = assinarLink({ tenantId: T.tenantId, patientId: p.id, envioId: envioLink, email, emitidoEm: new Date() });
      const deps = { db: app.db, ip: '203.0.113.5', ipDoLimite: `logs-${envioLink}` };
      expect((await abrirPeloLink(token, deps)).estado).toBe('aberto');
      expect(await responderPeloLink(token, { [snapshot.id]: `${RESPOSTA} link` }, deps)).toEqual({ ok: true });
      expect(await responderPeloLink(token, { [snapshot.id]: `${RESPOSTA} de novo` }, deps)).toEqual({ ok: false, estado: 'respondido' });
      // erro: corpo que não é JSON, com o marcador, na rota do link
      const r = await responderNaRota(
        new Request(`http://localhost:3000/api/questionario/${token}`, { method: 'POST', body: `{"respostas": "${RESPOSTA}`, headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.127.77' } }),
        { params: Promise.resolve({ token }) },
      );
      expect(r.status).toBe(400);
      expect(JSON.stringify(await r.json())).not.toContain('MARCADOR');

      // log
      expect(marcadores(JSON.stringify(espioes.map((s) => s.mock.calls)))).toEqual([]);
      // fila (o job e a mensagem decifrada do e-mail)
      const jobs = (await (await getBoss()).findJobs<EmailJobData>('email')).filter((j) => j.data.tenantId === T.tenantId);
      expect(jobs.length).toBeGreaterThan(0);
      expect(marcadores(JSON.stringify(jobs.map((j) => j.data)))).toEqual([]);
      const mensagens = jobs.map((j) => JSON.parse(openSecret(j.data.selado, EMAIL_FINALIDADE)) as EmailMessage);
      expect(marcadores(JSON.stringify(mensagens))).toEqual([]);
      expect(marcadores(JSON.stringify(mensagens.map((m) => renderEmail(m))))).toEqual([]);
      // push
      const pushes = await owner.db.select().from(notifications).where(eq(notifications.patientId, p.id));
      expect(pushes.length).toBe(1);
      const [tenant] = await owner.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
      const push = pushDaNotificacao({ n: pushes[0], paciente: p as PatientRow, consulta: null, tenant, agora: new Date() }, { appUrl: 'https://x', chaveLinks: Buffer.alloc(32) });
      expect(push).not.toBeNull();
      expect(marcadores(JSON.stringify([pushes, push]))).toEqual([]);
      // audit_log: só ids, ator e IP
      expect(marcadores(JSON.stringify(await owner.db.select().from(auditLog).where(eq(auditLog.patientId, p.id))))).toEqual([]);
      // Sentry
      const evento = filtrarEvento({ message: RESPOSTA, extra: { respostas: RESPOSTA, modelo: MODELO }, tags: { rota: '/api/questionario', motivo: PERGUNTA }, exception: { values: [{ type: 'Error', value: `${MODELO} ${RESPOSTA}` }] } });
      expect(marcadores(JSON.stringify(evento))).toEqual([]);
    } finally {
      for (const s of espioes) s.mockRestore();
    }
  });

  it('envio automático (Tarefa 5): criação, recusa no SAVEPOINT e falha da manutenção sem o nome do modelo nem dado do paciente', async () => {
    const espioes = (['info', 'warn', 'error', 'debug'] as const).map((n) => vi.spyOn(logger, n));
    try {
      const T = await novoTenant(app.db);
      const modeloId = await salvarQuestionario(T.ctx, null, { nome: `Questionário ${MODELO}`, introducao: `Abertura ${MODELO}`, perguntas: [{ tipo: 'texto_longo', rotulo: PERGUNTA, obrigatoria: true }] }, app.db);
      await configurarEnvioAutomatico(T.ctx, { ligado: true, modeloId, quando: 'todas', dias: 2 }, { db: app.db });
      // o primeiro nome vai no e-mail (RN-526); o marcador fica no sobrenome
      const NOME = 'Ana MARCADOR-PACIENTE-Q27';
      const { paciente: p } = await pacienteComConta(app.db, T, { nome: NOME });
      const bloqueado = await novoPaciente(app.db, T.ctx, { nome: NOME });
      await consultaDireta(app.db, T.ctx, p.id, new Date(Date.now() + 10 * 3_600_000), 30);
      await consultaDireta(app.db, T.ctx, bloqueado.id, new Date(Date.now() + 12 * 3_600_000), 30);
      // o titular bloqueado entre a leitura e o INSERT: o gatilho recusa (42501) só aquele envio, e o log leva só o código
      const a = await app.pool.connect();
      let r: unknown;
      try {
        await a.query('begin');
        await a.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [T.tenantId, T.nutriId]);
        // como atenderPedidoExclusao: o titular FOR UPDATE (o UPDATE sozinho é NO KEY UPDATE e não seguraria o KEY SHARE do gatilho)
        await a.query('select 1 from patients where id = $1 for update', [bloqueado.id]);
        await a.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [bloqueado.id]);
        const job = processarQuestionariosAutomaticos(app.db, new Date(), { appUrl: 'https://x', tenantId: T.tenantId });
        await esperarTravaDe(owner.pool, '%insert into "questionario_envios"%');
        await a.query('commit');
        r = await job;
      } finally {
        await a.query('rollback').catch(() => undefined);
        a.release();
      }
      expect(r).toMatchObject({ criados: 1, falhas: 1 });
      // a manutenção recusada pelo gatilho (o envio ainda não venceu pelo relógio do banco): o log leva só o código
      expect((await processarQuestionariosAutomaticos(app.db, new Date(Date.now() + 30 * 86_400_000), { appUrl: 'https://x', tenantId: T.tenantId })).falhas).toBeGreaterThan(0);
      const chamadas = JSON.stringify(espioes.map((s) => s.mock.calls));
      expect(chamadas).toContain('42501');
      expect(marcadores(chamadas)).toEqual([]);
      // fila, e-mail, push e audit_log
      const jobs = (await (await getBoss()).findJobs<EmailJobData>('email')).filter((j) => j.data.tenantId === T.tenantId);
      expect(jobs).toHaveLength(1);
      const mensagens = jobs.map((j) => JSON.parse(openSecret(j.data.selado, EMAIL_FINALIDADE)) as EmailMessage);
      expect(marcadores(JSON.stringify([jobs.map((j) => j.data), mensagens, mensagens.map((m) => renderEmail(m))]))).toEqual([]);
      const filas = (await (await getBoss()).findJobs('notificacoes')).filter((j) => JSON.stringify(j.data).includes(T.tenantId));
      expect(marcadores(JSON.stringify(filas.map((j) => j.data)))).toEqual([]);
      const pushes = await owner.db.select().from(notifications).where(eq(notifications.patientId, p.id));
      expect(pushes).toHaveLength(1);
      const [tenant] = await owner.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
      const push = pushDaNotificacao({ n: pushes[0], paciente: p as PatientRow, consulta: null, tenant, agora: new Date() }, { appUrl: 'https://x', chaveLinks: Buffer.alloc(32) });
      expect(marcadores(JSON.stringify([pushes, push]))).toEqual([]);
      expect(marcadores(JSON.stringify(await owner.db.select().from(auditLog).where(and(inArray(auditLog.patientId, [p.id, bloqueado.id]), like(auditLog.entidade, 'questionario%')))))).toEqual([]);
    } finally {
      for (const s of espioes) s.mockRestore();
    }
  });
});
