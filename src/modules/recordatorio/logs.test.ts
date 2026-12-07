import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import { auditLog } from '@/db/schema';
import { logger } from '@/lib/logger';
import { filtrarEvento } from '@/lib/sentry-filtro';
import { idTaco } from '@/modules/alimentos/taco';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { abrirRecordatorio, listarRecordatorios, RecordatorioError, salvarRecordatorio } from './recordatorios';

/**
 * CS-521 / RNF-524 / QP-D62 (molde `src/modules/ia/logs.test.ts`): o alimento sem cadastro, o preparo e a observação,
 * marcadores, ao salvar, editar, listar e abrir e nas recusas (validação, alimento fora da lista, PK), nunca aparecem em
 * log, nas mensagens de erro, no `audit_log` nem no evento do Sentry.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const ALIMENTO = 'MARCADOR-ALIMENTO-M27';
const PREPARO = 'MARCADOR-PREPARO-M27';
const OBS = 'MARCADOR-OBS-M27';
const marcadores = (s: string) => [ALIMENTO, PREPARO, OBS].filter((m) => s.includes(m)).concat(s.includes('MARCADOR-') ? ['MARCADOR-'] : []);
const TENANT = { fuso: 'America/Sao_Paulo' };
const deps = { db: app.db };

describe('CS-521: nada do alimento, do preparo nem da observação em log, erro, audit_log ou Sentry', () => {
  it('salvar, editar, listar, abrir e as recusas', async () => {
    const espioes = (['info', 'warn', 'error', 'debug'] as const).map((n) => vi.spyOn(logger, n));
    const recusas: unknown[] = [];
    const recusar = async (p: Promise<unknown>) => {
      try {
        await p;
      } catch (e) {
        recusas.push(e instanceof RecordatorioError ? { erros: e.erros, message: e.message } : { message: (e as Error).message });
        return;
      }
      throw new Error('esperava recusa');
    };
    try {
      const T = await novoTenant(app.db);
      const p = await novoPaciente(app.db, T.ctx);
      const dia = somarDias(hojeNoFuso(TENANT.fuso), -1);
      const sem = { id: randomUUID(), foodId: null, descricao: ALIMENTO };
      const com = { id: randomUUID(), foodId: idTaco(3), quantidadeG: '50', medida: null, preparo: PREPARO };
      const corpo = (itens: unknown[], x: Record<string, unknown> = {}) => ({ diaRelatado: dia, diaAtipico: false, observacao: OBS, refeicoes: [{ refeicao: 'Almoço', itens }], ...x });
      const { id } = await salvarRecordatorio(T.ctx, p.id, null, corpo([sem, com]), TENANT, deps);
      await salvarRecordatorio(T.ctx, p.id, id, corpo([{ ...sem, descricao: `${ALIMENTO} 2` }, { ...com, quantidadeG: '60' }]), TENANT, deps);
      await listarRecordatorios(T.ctx, p.id, deps);
      await abrirRecordatorio(T.ctx, p.id, id, TENANT, deps);
      await recusar(salvarRecordatorio(T.ctx, p.id, null, corpo([{ ...com, id: randomUUID(), quantidadeG: '0' }], { observacao: `${OBS}${'x'.repeat(2001)}` }), TENANT, deps)); // validação
      await recusar(salvarRecordatorio(T.ctx, p.id, null, corpo([{ id: randomUUID(), foodId: randomUUID(), quantidadeG: '10', preparo: PREPARO }]), TENANT, deps)); // alimento fora da lista
      await recusar(salvarRecordatorio(T.ctx, p.id, null, corpo([{ ...com, quantidadeG: '10' }]), TENANT, deps)); // id de item que já existe (PK)
      await recusar(salvarRecordatorio(T.ctx, p.id, null, corpo([{ ...sem, id: 'x', descricao: ALIMENTO }]), TENANT, deps)); // item fora do formato

      const chamadas = espioes.flatMap((e) => e.mock.calls.map((c) => JSON.stringify(c)));
      expect(chamadas.flatMap(marcadores)).toEqual([]);
      expect(recusas.length).toBe(4);
      expect(marcadores(JSON.stringify(recusas))).toEqual([]);
      const trilha = await owner.db.select().from(auditLog).where(eq(auditLog.patientId, p.id));
      expect(trilha.length).toBeGreaterThan(0);
      expect(marcadores(JSON.stringify(trilha))).toEqual([]);
      // Sentry
      const evento = filtrarEvento({ message: ALIMENTO, extra: { alimento: ALIMENTO, preparo: PREPARO }, tags: { rota: '/painel', motivo: OBS }, exception: { values: [{ type: 'Error', value: `${ALIMENTO} ${PREPARO} ${OBS}` }] } });
      expect(marcadores(JSON.stringify(evento))).toEqual([]);
    } finally {
      espioes.forEach((e) => e.mockRestore());
    }
  });
});
