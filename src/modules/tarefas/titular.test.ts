import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { withTenant, type TenantContext } from '@/db/tenant';
import { concluirTarefa, criarTarefa } from './tarefas';
import { tarefasParaExportacao } from './titular';

/**
 * Plano 29 (RN-612): a seção `tarefas` do `dados.json` (título, detalhes, prazo, criada em, concluída em; nunca quem criou
 * nem quem concluiu), no contexto `worker` (o job da exportação). A rede dos anonimizados (TN-D64) fica em
 * `pacientes/lgpd.ts` (RN-611: o portal alcança lgpd.ts) e é testada em `lgpd.test.ts`.
 */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

const agora = new Date('2026-11-18T02:30:00Z'); // 17/11/2026 23:30 em São Paulo
const deps = { db: app.db, agora };
const worker = (T: TenantDeTeste): TenantContext => ({ tenantId: T.tenantId, role: 'worker' });
let minuto = 0;
/** Cada tarefa com o relógio um minuto à frente (o created_at vem do `agora` injetado; sem empate na ordem). */
const criar = async (T: TenantDeTeste, input: Record<string, unknown>) => (await criarTarefa(T.ctx, input, { db: app.db, agora: new Date(agora.getTime() + 60_000 * minuto++) })).id;
const marcar = (T: TenantDeTeste, patientId: string, set: ReturnType<typeof sql>) => withTenant(worker(T), (tx) => tx.execute(sql`update patients set ${set} where id = ${patientId}`), app.db);
const bloquear = (T: TenantDeTeste, p: string) => marcar(T, p, sql`status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01'`);

describe('tarefasParaExportacao (RN-612)', () => {
  it('as cinco chaves, nesta ordem, da mais antiga à mais nova; só as do titular; sem quem criou nem quem concluiu', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const primeira = await criar(T, { titulo: 'Ligar  para   remarcar', detalhes: 'Depois das 14h', prazo: '2026-11-20', paciente: p.id });
    const segunda = await criar(T, { titulo: 'Enviar cardápio', paciente: p.id });
    await concluirTarefa(T.ctx, segunda, deps);
    await criar(T, { titulo: 'Da Bia', paciente: outro.id });
    await criar(T, { titulo: 'Sem paciente' });

    const linhas = await withTenant(worker(T), (tx) => tarefasParaExportacao(tx, p.id), app.db);
    expect(linhas).toHaveLength(2);
    for (const l of linhas) expect(Object.keys(l)).toEqual(['titulo', 'detalhes', 'prazo', 'criadaEm', 'concluidaEm']);
    const [a, b] = linhas;
    expect(a).toEqual({ titulo: 'Ligar para remarcar', detalhes: 'Depois das 14h', prazo: '2026-11-20', criadaEm: expect.any(String), concluidaEm: null });
    expect(b).toMatchObject({ titulo: 'Enviar cardápio', detalhes: null, prazo: null });
    // datas em ISO 8601
    for (const l of linhas) expect(new Date(l.criadaEm).toISOString()).toBe(l.criadaEm);
    expect(new Date(b.concluidaEm!).toISOString()).toBe(b.concluidaEm);
    expect(a.criadaEm < b.criadaEm).toBe(true);
    // nunca a usuária da equipe
    expect(JSON.stringify(linhas)).not.toContain(T.nutriId);
    expect(primeira).toBeTruthy();
  });

  it('titular sem tarefa → []; o titular bloqueado continua com as dele na cópia (guardadas, RN-612)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    expect(await withTenant(worker(T), (tx) => tarefasParaExportacao(tx, p.id), app.db)).toEqual([]);
    await criar(T, { titulo: 'Ligar', paciente: p.id });
    await bloquear(T, p.id);
    expect((await withTenant(worker(T), (tx) => tarefasParaExportacao(tx, p.id), app.db)).map((l) => l.titulo)).toEqual(['Ligar']);
  });

  it('outro consultório: o worker de A não lê as tarefas do paciente de B', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const pb = await novoPaciente(app.db, B.ctx);
    await criar(B, { titulo: 'De B', paciente: pb.id });
    expect(await withTenant(worker(A), (tx) => tarefasParaExportacao(tx, pb.id), app.db)).toEqual([]);
  });
});

describe('guarda de fonte (regra 3)', () => {
  it('o módulo do titular não loga nem grava trilha (a exportação já registra o "exportar")', () => {
    const src = readFileSync(path.resolve('src/modules/tarefas/titular.ts'), 'utf8');
    expect(src).not.toMatch(/logger/);
    expect(src).not.toMatch(/auditRead|recordAudit/);
  });
});
