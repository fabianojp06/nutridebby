import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant } from '../../../../test/pacientes';
import { arquivoExiste, relatorioPendente, tarefaDe } from '../../../../test/bia';
import { patients } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { ponteiroDeTarefa, soltarRelatoriosEncerrados } from './varredura';

/**
 * Plano 21B (T3, RN-667, RN-660): a varredura (a) solta o relatório de tarefa em situação final com mais de 7 dias; (b) o
 * de titular bloqueado ou anonimizado em situação final, já; a `processando` de titular bloqueado fica; o recente fica.
 */
const app = makeDb(inject('appDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-varredura-bia-'));
afterAll(async () => {
  rmSync(dataDir, { recursive: true, force: true });
  await app.pool.end();
});
const agora = new Date();
const dias = (n: number) => new Date(agora.getTime() - n * 24 * 3600_000);
const worker = (tenantId: string) => ({ tenantId, role: 'worker' as const });

async function cena(status: 'falhou' | 'descartada' | 'cancelada' | 'expirada' | 'processando' | 'na_fila', haDias: number) {
  const T = await novoTenant(app.db);
  const p = await novoPaciente(app.db, T.ctx);
  const r = await relatorioPendente(app.db, T.ctx, p.id, { dataDir, status, extra: status === 'falhou' ? { erro: 'interrompida' } : undefined });
  // o instante da situação final, pelo dono (a tarefa já está no estado final)
  const { Pool } = await import('pg');
  const owner = new Pool({ connectionString: inject('ownerDatabaseUrl') });
  await owner.query('update ia_tarefas set updated_at = $2, concluido_em = $2, encerrado_em = $2 where id = $1', [r.tarefaId, dias(haDias)]);
  await owner.end();
  return { T, p, ...r };
}
const bloquear = async (c: Awaited<ReturnType<typeof cena>>) =>
  withTenant(worker(c.T.tenantId), (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: agora, anonimizarApos: '2099-01-01' }).where(eq(patients.id, c.p.id)), app.db);

describe('soltarRelatoriosEncerrados (RN-667)', () => {
  it.each(['falhou', 'descartada', 'cancelada', 'expirada'] as const)('(a) %s com mais de 7 dias: o arquivo sai, o espaço volta e o ponteiro some; com menos, fica', async (status) => {
    const velha = await cena(status, 8);
    const nova = await cena(status, 6);
    expect(await soltarRelatoriosEncerrados(worker(velha.T.tenantId), { db: app.db, dataDir, agora })).toBe(1);
    expect(await arquivoExiste(app.db, velha.T.ctx, velha.caminho)).toBe(false);
    expect(existsSync(path.join(dataDir, velha.caminho))).toBe(false);
    expect((await tarefaDe(app.db, velha.T.ctx, velha.tarefaId)).laudoPath).toBeNull();
    expect(await soltarRelatoriosEncerrados(worker(nova.T.tenantId), { db: app.db, dataDir, agora })).toBe(0);
    expect(await arquivoExiste(app.db, nova.T.ctx, nova.caminho)).toBe(true);
    expect((await tarefaDe(app.db, nova.T.ctx, nova.tarefaId)).laudoPath).toBe(nova.caminho);
  });

  it('(b) titular bloqueado em situação final: sai já; processando de titular bloqueado fica (o worker resolve)', async () => {
    const final = await cena('falhou', 0);
    await bloquear(final);
    expect(await soltarRelatoriosEncerrados(worker(final.T.tenantId), { db: app.db, dataDir, agora })).toBe(1);
    expect(await arquivoExiste(app.db, final.T.ctx, final.caminho)).toBe(false);
    const proc = await cena('processando', 0);
    await bloquear(proc);
    expect(await soltarRelatoriosEncerrados(worker(proc.T.tenantId), { db: app.db, dataDir, agora })).toBe(0);
    expect((await tarefaDe(app.db, proc.T.ctx, proc.tarefaId)).laudoPath).toBe(proc.caminho);
  });

  it('o titular ativo com a tarefa ainda em andamento nunca é tocado, nem passados os 7 dias da criação', async () => {
    const c = await cena('na_fila', 30);
    expect(await soltarRelatoriosEncerrados(worker(c.T.tenantId), { db: app.db, dataDir, agora })).toBe(0);
    expect(await arquivoExiste(app.db, c.T.ctx, c.caminho)).toBe(true);
  });

  it('só o contexto worker', async () => {
    const c = await cena('falhou', 8);
    await expect(soltarRelatoriosEncerrados(c.T.ctx, { db: app.db, dataDir, agora })).rejects.toThrow(/worker/);
  });

  it('ponteiroDeTarefa: o caminho está (ou não) em ia_tarefas.laudo_path', async () => {
    const c = await cena('falhou', 0);
    expect(await withTenant(c.T.ctx, (tx) => ponteiroDeTarefa(tx, c.caminho), app.db)).toBe(true);
    expect(await withTenant(c.T.ctx, (tx) => ponteiroDeTarefa(tx, `${c.T.tenantId}/avaliacao_laudo/outro.pdf`), app.db)).toBe(false);
  });
});
