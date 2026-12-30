import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { em } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { consultaRealizada, lerPesquisa, ligarNps, pesquisaDireta, pesquisaExpirada } from '../../../test/nps';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { closeDb } from '@/db/client';
import { notifications, npsEnvios, tenants } from '@/db/schema';
import { stopBoss } from '@/jobs/boss';
import { QUEUES } from '@/jobs/queues';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { processarPesquisasNps } from './envio-job';

/**
 * PD-135 (RN-NPS-02 a RN-NPS-04, RN-NPS-09): a fila `nps-pesquisas` — cria a pesquisa ~24 h depois da consulta realizada (com
 * a pesquisa ligada, das 9h às 20h no fuso do consultório, titular com conta, uma por paciente a cada 90 dias), avisa por
 * e-mail e push (tipo `nps_pesquisa`) e expira as abertas vencidas. O `agora` do teste é meio-dia de hoje no fuso de São Paulo
 * (o horário do envio); o gatilho usa o relógio do banco para os 90 dias e o prazo.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const H = 3_600_000;
const DIA = 24 * H;
const SP = 'America/Sao_Paulo';
const MEIO_DIA = em(hojeNoFuso(SP, new Date()), '12:00');
const rodar = (T: TenantDeTeste, agora = MEIO_DIA) => processarPesquisasNps(app.db, agora, { tenantId: T.tenantId });
const pesquisasDe = (patientId: string) => owner.db.select().from(npsEnvios).where(eq(npsEnvios.patientId, patientId));
const avisosDe = (patientId: string) => owner.db.select({ canal: notifications.canal, tipo: notifications.tipo, appointmentId: notifications.appointmentId }).from(notifications).where(eq(notifications.patientId, patientId));
const bloquear = (patientId: string) => owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${patientId}`);

async function cenario(ligado = true) {
  const T = await novoTenant(app.db);
  if (ligado) await ligarNps(owner.db, T.tenantId);
  return T;
}

describe('nps-pesquisas: criar (RN-NPS-02, RN-NPS-03, RN-NPS-09)', () => {
  it('consulta realizada há 30 h, titular com conta: uma pesquisa, ligada à consulta, com e-mail e push neutros; a segunda rodada não repete', async () => {
    const T = await cenario();
    const { paciente: p } = await pacienteComConta(app.db, T);
    const c = await consultaRealizada(app.db, T.ctx, p.id, new Date(MEIO_DIA.getTime() - 30 * H));
    expect(await rodar(T)).toEqual({ criadas: 1, expiradas: 0, falhas: 0 });
    const [e] = await pesquisasDe(p.id);
    expect(e).toMatchObject({ appointmentId: c, status: 'enviada', nota: null, motivo: null });
    expect(e.expiraEm.getTime() - e.enviadoEm.getTime()).toBe(14 * DIA);
    expect((await avisosDe(p.id)).sort((a, b) => a.canal.localeCompare(b.canal))).toEqual([
      { canal: 'email', tipo: 'nps_pesquisa', appointmentId: null },
      { canal: 'push', tipo: 'nps_pesquisa', appointmentId: null },
    ]);
    expect(await rodar(T)).toEqual({ criadas: 0, expiradas: 0, falhas: 0 });
    expect(await pesquisasDe(p.id)).toHaveLength(1);
  });

  it('uma por paciente na rodada (a consulta mais recente) e uma para cada paciente', async () => {
    const T = await cenario();
    const [a, b] = [await pacienteComConta(app.db, T), await pacienteComConta(app.db, T)];
    await consultaRealizada(app.db, T.ctx, a.paciente.id, new Date(MEIO_DIA.getTime() - 50 * H));
    const recente = await consultaRealizada(app.db, T.ctx, a.paciente.id, new Date(MEIO_DIA.getTime() - 30 * H));
    await consultaRealizada(app.db, T.ctx, b.paciente.id, new Date(MEIO_DIA.getTime() - 40 * H));
    expect(await rodar(T)).toMatchObject({ criadas: 2, falhas: 0 });
    expect((await pesquisasDe(a.paciente.id)).map((e) => e.appointmentId)).toEqual([recente]);
    expect(await pesquisasDe(b.paciente.id)).toHaveLength(1);
  });

  it('não cria: consulta há menos de 24 h ou há mais de 72 h, não realizada, de paciente sem conta, bloqueado ou com pesquisa nos 90 dias', async () => {
    const T = await cenario();
    const cedo = await pacienteComConta(app.db, T);
    await consultaRealizada(app.db, T.ctx, cedo.paciente.id, new Date(MEIO_DIA.getTime() - 10 * H));
    const antiga = await pacienteComConta(app.db, T);
    await consultaRealizada(app.db, T.ctx, antiga.paciente.id, new Date(MEIO_DIA.getTime() - 100 * H));
    const semConta = await novoPaciente(app.db, T.ctx);
    await consultaRealizada(app.db, T.ctx, semConta.id, new Date(MEIO_DIA.getTime() - 30 * H));
    const bloqueado = await pacienteComConta(app.db, T);
    await consultaRealizada(app.db, T.ctx, bloqueado.paciente.id, new Date(MEIO_DIA.getTime() - 30 * H));
    await bloquear(bloqueado.paciente.id);
    const recente = await pacienteComConta(app.db, T);
    await pesquisaExpirada(owner.db, T, recente.paciente.id, new Date(Date.now() - 60 * DIA));
    await consultaRealizada(app.db, T.ctx, recente.paciente.id, new Date(MEIO_DIA.getTime() - 30 * H));
    const agendada = await pacienteComConta(app.db, T);
    await owner.db.execute(sql`insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem) values (${T.tenantId}, ${agendada.paciente.id}, ${new Date(MEIO_DIA.getTime() - 40 * H).toISOString()}::timestamptz, ${new Date(MEIO_DIA.getTime() - 39 * H).toISOString()}::timestamptz, 'presencial', 'nutri')`);
    expect(await rodar(T)).toEqual({ criadas: 0, expiradas: 0, falhas: 0 });
    for (const p of [cedo.paciente.id, antiga.paciente.id, semConta.id, bloqueado.paciente.id, agendada.paciente.id]) expect(await pesquisasDe(p), p).toEqual([]);
    expect(await pesquisasDe(recente.paciente.id)).toHaveLength(1); // só a antiga
  });

  it('opt-in: desligada, nada sai; ligada depois da consulta, a consulta anterior não recebe (nada retroativo)', async () => {
    const T = await cenario(false);
    const { paciente: p } = await pacienteComConta(app.db, T);
    await consultaRealizada(app.db, T.ctx, p.id, new Date(MEIO_DIA.getTime() - 30 * H));
    expect(await rodar(T)).toMatchObject({ criadas: 0 });
    await ligarNps(owner.db, T.tenantId, new Date(MEIO_DIA.getTime() - 20 * H));
    expect(await rodar(T)).toMatchObject({ criadas: 0 });
    expect(await pesquisasDe(p.id)).toEqual([]);
  });

  it('fora do horário (antes das 9h ou a partir das 20h no fuso do consultório), nada sai; consultório suspenso também não', async () => {
    const T = await cenario();
    const { paciente: p } = await pacienteComConta(app.db, T);
    await consultaRealizada(app.db, T.ctx, p.id, new Date(MEIO_DIA.getTime() - 30 * H));
    const dia = hojeNoFuso(SP, new Date());
    expect(await rodar(T, em(dia, '08:59'))).toMatchObject({ criadas: 0 });
    expect(await rodar(T, em(dia, '20:00'))).toMatchObject({ criadas: 0 });
    await owner.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, T.tenantId));
    expect(await rodar(T)).toMatchObject({ criadas: 0, falhas: 0 });
    expect(await pesquisasDe(p.id)).toEqual([]);
  });

  it('E2-05: consultório em "só exportar" não manda pesquisa, como o suspenso', async () => {
    const T = await cenario();
    const { paciente: p } = await pacienteComConta(app.db, T);
    await consultaRealizada(app.db, T.ctx, p.id, new Date(MEIO_DIA.getTime() - 30 * H));
    await owner.db.update(tenants).set({ assinaturaEstado: 'so_exportar' }).where(eq(tenants.id, T.tenantId));
    expect(await rodar(T)).toMatchObject({ criadas: 0, falhas: 0 });
    expect(await pesquisasDe(p.id)).toEqual([]);
  });

  it('titular travado por outra transação (ex.: o bloqueio em curso): a rodada não espera — pula e tenta na próxima', async () => {
    const T = await cenario();
    const { paciente: p } = await pacienteComConta(app.db, T);
    await consultaRealizada(app.db, T.ctx, p.id, new Date(MEIO_DIA.getTime() - 30 * H));
    const c = await owner.pool.connect();
    try {
      await c.query('begin');
      await c.query('select 1 from patients where id = $1 for update', [p.id]);
      const inicio = Date.now();
      expect(await rodar(T)).toEqual({ criadas: 0, expiradas: 0, falhas: 0 });
      expect(Date.now() - inicio).toBeLessThan(10_000);
    } finally {
      await c.query('rollback');
      c.release();
    }
    expect(await rodar(T)).toMatchObject({ criadas: 1 });
  });
});

describe('nps-pesquisas: manutenção (RN-NPS-04)', () => {
  it('a aberta vencida e a de titular bloqueado vão a expirada; a do prazo, de titular ativo, fica; também no consultório suspenso', async () => {
    const T = await cenario();
    const [a, b, c] = [await pacienteComConta(app.db, T), await pacienteComConta(app.db, T), await pacienteComConta(app.db, T)];
    const vencida = await pesquisaDireta(owner.db, T, a.paciente.id, { enviadoEm: new Date(Date.now() - 20 * DIA), expiraEm: new Date(Date.now() - DIA) });
    const doBloqueado = await pesquisaDireta(owner.db, T, b.paciente.id);
    const aberta = await pesquisaDireta(owner.db, T, c.paciente.id);
    await bloquear(b.paciente.id);
    await owner.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, T.tenantId));
    expect(await rodar(T, new Date())).toEqual({ criadas: 0, expiradas: 2, falhas: 0 });
    expect((await lerPesquisa(owner.db, vencida))?.status).toBe('expirada');
    expect((await lerPesquisa(owner.db, doBloqueado))?.status).toBe('expirada');
    expect((await lerPesquisa(owner.db, aberta))?.status).toBe('enviada');
  });
});

describe('nps-pesquisas: fila, agenda e guarda de fonte', () => {
  it('a fila existe com retryLimit 1 e expireInSeconds 300; o worker agenda de hora em hora no fuso de São Paulo', () => {
    expect(QUEUES['nps-pesquisas']).toMatchObject({ retryLimit: 1, expireInSeconds: 300 });
    const worker = readFileSync('src/worker/index.ts', 'utf8');
    expect(worker).toContain(`boss.schedule('nps-pesquisas', '7 * * * *', {}, { tz: 'America/Sao_Paulo' })`);
    expect(worker).toMatch(/work\('nps-pesquisas'/);
  });

  it('envio-job.ts nunca trava tenants e só trava com SKIP LOCKED (nunca espera linha alheia), fora a trava consultiva do titular', () => {
    const codigo = readFileSync('src/modules/nps/envio-job.ts', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(codigo).not.toMatch(/for\s+(no\s+key\s+|key\s+)?(share|update)/i);
    const travas = codigo.match(/\.for\([^)]*\)/g) ?? [];
    expect(travas.length).toBe(3);
    for (const t of travas) expect(t).toMatch(/skipLocked: true/);
    for (const comando of codigo.split(';').filter((c) => c.includes('.for('))) expect(comando).not.toMatch(/\btenants\b/);
  });
});
