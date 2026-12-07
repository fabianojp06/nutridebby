import { afterAll, describe, expect, inject, it } from 'vitest';
import { count, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant } from '../../../../test/pacientes';
import { auditLog, patients, recordatorioItens, recordatorios, type PatientRow } from '@/db/schema';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { secoesDoInicio } from '../inicio';
import { SECOES_DA_FICHA } from './index';
import { secaoQuestionarios } from './questionarios';
import { secaoRecordatorios } from './recordatorios';

/**
 * Plano 27, Tarefa 9b (RN-555, §4.6, US-530): a seção "Recordatórios 24 h" do Início — rótulo genérico "Recordatório" (nunca o
 * alimento nem a observação), sem `auditRead` (RN-544), sem "No app" (QP-D16), o Adicionar "Recordatório 24 h" em Avaliações e
 * `podeAdicionar: false` só com o paciente bloqueado ou anonimizado (o arquivado grava, RN-540).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';
const TENANT = { fuso: FUSO, documentosLiberados: false, examesPacienteAtivadoEm: null };
const daSecao = async (T: Awaited<ReturnType<typeof novoTenant>>, p: PatientRow) =>
  (await secoesDoInicio(T.ctx, TENANT, { id: p.id, status: p.status, anonimizadoEm: p.anonimizadoEm }, { db: app.db })).find((s) => s.id === 'recordatorios');

describe('seção Recordatórios 24 h do Início (RN-555, §4.6)', () => {
  it('na ordem da spec (Questionários, Recordatórios, Metas), "Ver todos" na aba Anamnese, o Adicionar em Avaliações, sem leitura e sem "No app"', () => {
    expect(SECOES_DA_FICHA.indexOf(secaoRecordatorios)).toBe(SECOES_DA_FICHA.indexOf(secaoQuestionarios) + 1);
    expect(secaoRecordatorios).toMatchObject({ id: 'recordatorios', titulo: 'Recordatórios 24 h', aba: 'anamnese/recordatorios' });
    expect(secaoRecordatorios.adicionar).toEqual([{ grupo: 'avaliacoes', rotulo: 'Recordatório 24 h', destino: { href: 'anamnese/recordatorios/novo' } }]);
    expect(secaoRecordatorios.leitura).toBeUndefined();
    expect(secaoRecordatorios.noApp).toBeUndefined();
  });

  it('contador e os 3 últimos com o rótulo "Recordatório" e o dia relatado — sem alimento, sem observação e sem trilha', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const hoje = hojeNoFuso(FUSO);
    const ids: string[] = [];
    for (const d of [-9, -7, -5, -3]) {
      const [r] = await owner.db.insert(recordatorios).values({ tenantId: T.tenantId, patientId: p.id, diaRelatado: somarDias(hoje, d), observacao: 'OBS-MARCADOR', criadoPor: T.nutriId }).returning({ id: recordatorios.id });
      await owner.db.insert(recordatorioItens).values({ id: crypto.randomUUID(), tenantId: T.tenantId, patientId: p.id, recordatorioId: r.id, refeicao: 'Almoço', descricao: 'ALIMENTO-MARCADOR', ordem: 0 });
      ids.push(r.id);
    }
    const antes = (await owner.db.select({ n: count() }).from(auditLog).where(eq(auditLog.patientId, p.id)))[0].n;
    const s = (await daSecao(T, p))!;
    expect(s.resumo.total).toBe(4);
    expect(s.resumo.ultimos).toEqual([
      { id: ids[3], rotulo: 'Recordatório', data: somarDias(hoje, -3), noApp: false, href: `anamnese/recordatorios/${ids[3]}` },
      { id: ids[2], rotulo: 'Recordatório', data: somarDias(hoje, -5), noApp: false, href: `anamnese/recordatorios/${ids[2]}` },
      { id: ids[1], rotulo: 'Recordatório', data: somarDias(hoje, -7), noApp: false, href: `anamnese/recordatorios/${ids[1]}` },
    ]);
    expect(JSON.stringify(s)).not.toContain('MARCADOR');
    expect(s.verTodos).toBe(`/painel/pacientes/${p.id}/anamnese/recordatorios`);
    expect((await owner.db.select({ n: count() }).from(auditLog).where(eq(auditLog.patientId, p.id)))[0].n).toBe(antes);
  });

  it('podeAdicionar: false só com o paciente bloqueado ou anonimizado; o arquivado grava', async () => {
    const T = await novoTenant(app.db);
    const arquivado = await novoPaciente(app.db, T.ctx, { status: 'arquivado' });
    const bloqueado = await novoPaciente(app.db, T.ctx);
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${bloqueado.id}`);
    const anonimizado = await novoPaciente(app.db, T.ctx);
    await owner.db.execute(sql`update patients set anonimizado_em = now() where id = ${anonimizado.id}`);
    for (const [p, esperado] of [[arquivado, true], [bloqueado, false], [anonimizado, false]] as const) {
      const [atual] = await owner.db.select().from(patients).where(eq(patients.id, p.id));
      expect((await daSecao(T, atual))!.podeAdicionar, p.id).toBe(esperado);
    }
    const ativo = await novoPaciente(app.db, T.ctx);
    const s = (await daSecao(T, ativo))!;
    expect(s.podeAdicionar).toBe(true);
    expect(s.resumo).toEqual({ total: 0, ultimos: [] });
  });
});
