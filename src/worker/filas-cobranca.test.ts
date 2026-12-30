import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PgBoss } from 'pg-boss';
import { describe, expect, it, vi } from 'vitest';
import { CHAVE_DO_SIMULADOR } from '../../test/asaas-simulador';
import type { Db } from '@/db/client';
import type { WorkerEnv } from '@/env';
import { QUEUES } from '@/jobs/queues';
import { FILAS_DA_COBRANCA, registrarFilasDaCobranca } from './cobranca';

/** Planos e Cobrança, Entrega 3 (Task 4): as filas da cobrança, as opções delas e o registro no worker. */
describe('filas da cobrança', () => {
  it('as seis filas estão em QUEUES com as opções do plano', () => {
    const curta = { retryLimit: 3, retryDelay: 300, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 };
    expect(QUEUES['asaas-evento']).toEqual({ retryLimit: 5, retryDelay: 60, retryBackoff: true, expireInSeconds: 120, deleteAfterSeconds: 86_400 });
    expect(QUEUES['asaas-nota']).toEqual(curta);
    expect(QUEUES['asaas-assinatura-valor']).toEqual(curta);
    expect(QUEUES['asaas-assinatura-cancelar']).toEqual(curta);
    expect(QUEUES['cobranca-renovacao']).toEqual({ retryLimit: 2, retryDelay: 600, expireInSeconds: 1800 });
    expect(QUEUES['cobranca-conciliacao']).toEqual({ retryLimit: 1, retryDelay: 300, expireInSeconds: 1500 });
    expect([...FILAS_DA_COBRANCA].sort()).toEqual(['asaas-assinatura-cancelar', 'asaas-assinatura-valor', 'asaas-evento', 'asaas-nota', 'cobranca-conciliacao', 'cobranca-renovacao']);
  });

  const montar = () => {
    const schedule = vi.fn(async () => undefined);
    const unschedule = vi.fn(async () => undefined);
    const work = vi.fn(async () => 'id');
    return { boss: { schedule, unschedule, work } as unknown as PgBoss, schedule, unschedule, work };
  };
  const env = (extra: Partial<WorkerEnv>) => ({ APP_URL: 'https://x.dev', ...extra }) as WorkerEnv;

  it('sem o Asaas configurado: nenhum handler e as filas agendadas desagendadas', async () => {
    const b = montar();
    await registrarFilasDaCobranca(b.boss, { getDb: () => ({}) as Db, env: env({}) });
    expect(b.work).not.toHaveBeenCalled();
    expect(b.schedule).not.toHaveBeenCalled();
    expect((b.unschedule.mock.calls as unknown[][]).map((c) => c[0]).sort()).toEqual(['cobranca-conciliacao', 'cobranca-renovacao']);
  });

  it('com o Asaas: os handlers (evento, valor e cancelamento da assinatura, nota fiscal; E3-04: renovação e conciliação), por workSemDetalhe, e as duas agendadas no fuso de Brasília', async () => {
    const b = montar();
    await registrarFilasDaCobranca(b.boss, { getDb: () => ({}) as Db, env: env({ ASAAS_AMBIENTE: 'sandbox', ASAAS_API_KEY: CHAVE_DO_SIMULADOR }) });
    expect((b.work.mock.calls as unknown[][]).map((c) => c[0])).toEqual([
      'asaas-evento',
      'asaas-assinatura-valor',
      'asaas-assinatura-cancelar',
      'asaas-nota',
      'cobranca-renovacao',
      'cobranca-conciliacao',
    ]);
    expect(b.schedule.mock.calls as unknown[][]).toEqual([
      ['cobranca-renovacao', '0 7 * * *', {}, { tz: 'America/Sao_Paulo' }],
      ['cobranca-conciliacao', '30 * * * *', {}, { tz: 'America/Sao_Paulo' }],
    ]);
    expect(b.unschedule).not.toHaveBeenCalled();
  });

  it('o worker chama registrarFilasDaCobranca uma vez; o arquivo não chama `boss.work(` direto', () => {
    const indice = readFileSync(path.join(import.meta.dirname, 'index.ts'), 'utf8').replace(/\/\/.*$/gm, '');
    expect(indice.match(/registrarFilasDaCobranca\(/g)).toHaveLength(1);
    const fonte = readFileSync(path.join(import.meta.dirname, 'cobranca.ts'), 'utf8').replace(/\/\/.*$/gm, '');
    expect(fonte).not.toMatch(/boss\.work\(/);
  });
});
