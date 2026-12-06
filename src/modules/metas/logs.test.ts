import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { metaNoBanco } from '../../../test/metas';
import { ctxPaciente, novoPaciente, novoTenant } from '../../../test/pacientes';
import { auditLog } from '@/db/schema';
import { logger } from '@/lib/logger';
import { filtrarEvento } from '@/lib/sentry-filtro';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { atribuirMeta, detalheDaMeta, editarMeta, encerrarMeta, MetaError, metasDoPaciente } from './equipe';
import { salvarModeloMeta } from './modelos';
import { metasDeHoje, minhasMetas, registrarMeta } from './paciente';

/**
 * CS-521 / RNF-524 / QP-D62 (molde `src/modules/ia/logs.test.ts`): o título e o "Como fazer" da meta, marcadores, ao
 * atribuir (do modelo e do formulário), editar, encerrar, ler e nas recusas (validação, limite, meta encerrada), nunca
 * aparecem em log, nas mensagens de erro, no `audit_log` nem no evento do Sentry. T8: o registro do paciente (hoje, ontem,
 * troca) e as leituras do portal (card de Hoje e "Minhas metas"), com as recusas (meta encerrada, outro paciente, pedido
 * inválido): nada em log, nos resultados de recusa nem no `audit_log`.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const TITULO = 'MARCADOR-TITULO-M27';
const COMO = 'MARCADOR-COMO-M27';
const marcadores = (s: string) => [TITULO, COMO].filter((m) => s.includes(m)).concat(s.includes('MARCADOR-') ? ['MARCADOR-'] : []);
const TENANT = { fuso: 'America/Sao_Paulo' };
const deps = { db: app.db };

describe('CS-521: nada do título da meta em log, erro, audit_log ou Sentry', () => {
  it('atribuir, editar, encerrar, ler e as recusas', async () => {
    const espioes = (['info', 'warn', 'error', 'debug'] as const).map((n) => vi.spyOn(logger, n));
    const recusas: unknown[] = [];
    const recusar = async (p: Promise<unknown>) => {
      try {
        await p;
      } catch (e) {
        recusas.push(e instanceof MetaError ? { erros: e.erros, message: e.message } : { message: (e as Error).message });
        return;
      }
      throw new Error('esperava recusa');
    };
    try {
      const T = await novoTenant(app.db);
      const p = await novoPaciente(app.db, T.ctx);
      const hoje = hojeNoFuso(TENANT.fuso);
      const modeloId = await salvarModeloMeta(T.ctx, null, { titulo: `${TITULO} modelo`, comoFazer: COMO, categoria: 'agua', lembreteSugerido: 'agua' }, app.db);
      const { id } = await atribuirMeta(T.ctx, p.id, { modeloId, inicio: hoje }, TENANT, deps);
      for (let i = 0; i < 7; i++) await atribuirMeta(T.ctx, p.id, { titulo: `${TITULO} ${i}`, comoFazer: `${COMO} ${i}`, categoria: 'habitos', inicio: hoje }, TENANT, deps);
      await editarMeta(T.ctx, p.id, id, { titulo: `${TITULO} editado`, comoFazer: `${COMO} editado`, categoria: 'agua', fim: somarDias(hoje, 30) }, TENANT, deps);
      await metasDoPaciente(T.ctx, p.id, TENANT, deps);
      await detalheDaMeta(T.ctx, p.id, id, TENANT, deps);
      // recusas: título longo com o marcador, limite de 8, data fora, meta encerrada
      await recusar(atribuirMeta(T.ctx, p.id, { titulo: `${TITULO} ${'x'.repeat(90)}`, comoFazer: `${COMO} ${'y'.repeat(310)}`, categoria: 'agua', inicio: hoje }, TENANT, deps));
      await recusar(atribuirMeta(T.ctx, p.id, { titulo: `${TITULO} nona`, comoFazer: COMO, categoria: 'agua', inicio: hoje }, TENANT, deps));
      await recusar(atribuirMeta(T.ctx, p.id, { titulo: `${TITULO} data`, categoria: 'agua', inicio: somarDias(hoje, 40) }, TENANT, deps));
      await encerrarMeta(T.ctx, p.id, id, 'alcancada', deps);
      await recusar(editarMeta(T.ctx, p.id, id, { titulo: `${TITULO} depois`, categoria: 'agua' }, TENANT, deps));
      await recusar(encerrarMeta(T.ctx, p.id, id, 'encerrada', deps));
      expect(recusas).toHaveLength(5);

      // erros devolvidos à tela: só os textos da spec
      expect(marcadores(JSON.stringify(recusas))).toEqual([]);
      // log
      expect(marcadores(JSON.stringify(espioes.map((s) => s.mock.calls)))).toEqual([]);
      // audit_log: só ids, ator e IP
      const log = await owner.db.select().from(auditLog).where(eq(auditLog.patientId, p.id));
      expect(log.length).toBeGreaterThan(8);
      expect(marcadores(JSON.stringify(log))).toEqual([]);
      // Sentry
      const evento = filtrarEvento({ message: TITULO, extra: { titulo: TITULO, comoFazer: COMO }, tags: { rota: '/painel', motivo: COMO }, exception: { values: [{ type: 'Error', value: `${TITULO} ${COMO}` }] } });
      expect(marcadores(JSON.stringify(evento))).toEqual([]);
    } finally {
      for (const s of espioes) s.mockRestore();
    }
  });

  it('T8: registrar (hoje, ontem, troca), metasDeHoje, minhasMetas e as recusas do registro', async () => {
    const espioes = (['info', 'warn', 'error', 'debug'] as const).map((n) => vi.spyOn(logger, n));
    try {
      const T = await novoTenant(app.db);
      const p = await novoPaciente(app.db, T.ctx);
      const pac = ctxPaciente(T.tenantId, p.id);
      const hoje = hojeNoFuso(TENANT.fuso);
      const id = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje, -3), titulo: `${TITULO} portal`, comoFazer: COMO });
      const encerrada = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje, -3), titulo: `${TITULO} fechada`, situacao: 'encerrada' });
      const doOutro = await metaNoBanco(owner.db, T, (await novoPaciente(app.db, T.ctx)).id, { inicio: hoje, titulo: `${TITULO} outro` });
      const resultados: unknown[] = [];
      resultados.push(await registrarMeta(pac, id, 'hoje', true, deps));
      resultados.push(await registrarMeta(pac, id, 'hoje', false, deps));
      resultados.push(await registrarMeta(pac, id, 'ontem', true, deps));
      await metasDeHoje(pac, deps);
      await minhasMetas(pac, deps);
      resultados.push(await registrarMeta(pac, encerrada, 'hoje', true, deps));
      resultados.push(await registrarMeta(pac, doOutro, 'hoje', true, deps));
      resultados.push(await registrarMeta(pac, id, `${TITULO} quando`, true, deps));
      expect(resultados.filter((r) => (r as { ok: boolean }).ok)).toHaveLength(3);
      expect(marcadores(JSON.stringify(resultados))).toEqual([]);
      expect(marcadores(JSON.stringify(espioes.map((s) => s.mock.calls)))).toEqual([]);
      const log = await owner.db.select().from(auditLog).where(eq(auditLog.patientId, p.id));
      expect(log.filter((l) => l.entidade === 'metas_registro').length).toBe(3); // criar, alterar e o criar de ontem
      expect(log.filter((l) => l.acao === 'ler' && l.entidade === 'metas').length).toBe(2);
      expect(marcadores(JSON.stringify(log))).toEqual([]);
    } finally {
      for (const s of espioes) s.mockRestore();
    }
  });
});
