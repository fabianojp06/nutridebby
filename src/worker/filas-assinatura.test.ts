import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PgBoss } from 'pg-boss';
import { describe, expect, it, vi } from 'vitest';
import type { Db } from '@/db/client';
import { QUEUES } from '@/jobs/queues';
import { FILA_DA_EXPORTACAO_DO_CONSULTORIO, FILA_DO_MOTOR, FILA_DO_RESUMO, registrarFilasDaAssinatura } from './assinatura';

/** Planos e Cobrança, Entrega 2 (E2-02): as filas da assinatura, as opções delas e o registro no worker. */
describe('filas da assinatura', () => {
  it('as três filas estão em QUEUES com as opções do plano', () => {
    expect(QUEUES[FILA_DO_MOTOR]).toEqual({ retryLimit: 2, retryDelay: 600, expireInSeconds: 1800 });
    expect(QUEUES[FILA_DO_RESUMO]).toEqual({ retryLimit: 3, retryDelay: 600, expireInSeconds: 900 });
    expect(QUEUES[FILA_DA_EXPORTACAO_DO_CONSULTORIO]).toEqual({ retryLimit: 2, retryDelay: 300, expireInSeconds: 3600, deleteAfterSeconds: 86_400 });
  });

  it('agenda o motor às 08:00 e o resumo às 08:30 de Brasília; o motor, o resumo e a exportação completa têm handler (por workSemDetalhe)', async () => {
    const schedule = vi.fn(async () => undefined);
    const work = vi.fn(async () => 'id');
    const boss = { schedule, work } as unknown as PgBoss;
    await registrarFilasDaAssinatura(boss, { getDb: () => ({}) as Db, appUrl: 'https://x.dev', paraAdmins: async () => 0, dataDir: '/tmp/x' });
    expect(schedule.mock.calls).toEqual([
      [FILA_DO_MOTOR, '0 8 * * *', {}, { tz: 'America/Sao_Paulo' }],
      [FILA_DO_RESUMO, '30 8 * * *', {}, { tz: 'America/Sao_Paulo' }],
    ]);
    expect((work.mock.calls as unknown[][]).map((c) => c[0])).toEqual([FILA_DO_MOTOR, FILA_DO_RESUMO, FILA_DA_EXPORTACAO_DO_CONSULTORIO]);
  });

  it('o worker chama registrarFilasDaAssinatura uma vez; o arquivo não chama `boss.work(` direto', () => {
    const indice = readFileSync(path.join(import.meta.dirname, 'index.ts'), 'utf8').replace(/\/\/.*$/gm, '');
    expect(indice.match(/registrarFilasDaAssinatura\(/g)).toHaveLength(1);
    const fonte = readFileSync(path.join(import.meta.dirname, 'assinatura.ts'), 'utf8').replace(/\/\/.*$/gm, '');
    expect(fonte).not.toMatch(/boss\.work\(/);
  });
});
