import { afterAll, describe, expect, inject, it } from 'vitest';
import { count, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { metaNoBanco } from '../../../../test/metas';
import { novoPaciente, novoTenant } from '../../../../test/pacientes';
import { auditLog, patients, type PatientRow } from '@/db/schema';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { secoesDoInicio } from '../inicio';
import { SECOES_DA_FICHA } from './index';
import { secaoMetas } from './metas';

/**
 * Plano 27, Tarefa 7b (RN-555, §4.6, US-530): a seção "Metas" do Início — rótulo genérico (nunca o título da meta), a
 * situação com "Terminou" (QP-D55), sem `auditRead` (QP-D57), o Adicionar "Meta" em Prescrições e `podeAdicionar` pela
 * situação do paciente.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';
const TENANT = { fuso: FUSO, documentosLiberados: false, examesPacienteAtivadoEm: null };
const MARCADOR = 'Perder 5 kg MARCADOR';
const daSecao = async (T: Awaited<ReturnType<typeof novoTenant>>, p: PatientRow) =>
  (await secoesDoInicio(T.ctx, TENANT, { id: p.id, status: p.status, anonimizadoEm: p.anonimizadoEm }, { db: app.db })).find((s) => s.id === 'metas');

describe('seção Metas do Início (RN-555, §4.6)', () => {
  it('no fim de SECOES_DA_FICHA, "Ver todos" na seção Metas do Plano alimentar e o Adicionar "Meta" em Prescrições, sem leitura', () => {
    expect(SECOES_DA_FICHA.at(-2)).toBe(secaoMetas); // a última é a de Consultas (Plano 23)
    expect(secaoMetas).toMatchObject({ id: 'metas', titulo: 'Metas', aba: 'plano-alimentar' });
    expect(secaoMetas.verTodos!('abc')).toBe('/painel/pacientes/abc/plano-alimentar#metas-titulo');
    expect(secaoMetas.adicionar).toEqual([{ grupo: 'prescricoes', rotulo: 'Meta', destino: { href: 'plano-alimentar#nova-meta' } }]);
    expect(secaoMetas.leitura).toBeUndefined();
  });

  it('contador e os 3 últimos com o rótulo "Meta", o dia do início e a situação ("Ativa", "Terminou", "Alcançada", "Encerrada") — sem título e sem trilha', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const hoje = hojeNoFuso(FUSO);
    const encerrada = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje, -40), titulo: MARCADOR, situacao: 'encerrada' });
    const alcancada = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje, -30), titulo: MARCADOR, situacao: 'alcancada' });
    const terminada = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje, -20), fim: somarDias(hoje, -1), titulo: MARCADOR });
    const ativa = await metaNoBanco(owner.db, T, p.id, { inicio: somarDias(hoje, -10), titulo: MARCADOR });
    const antes = (await owner.db.select({ n: count() }).from(auditLog).where(eq(auditLog.patientId, p.id)))[0].n;
    const s = (await daSecao(T, p))!;
    expect(s.resumo.total).toBe(4);
    expect(s.resumo.ultimos).toEqual([
      { id: ativa, rotulo: 'Meta', data: somarDias(hoje, -10), situacao: 'Ativa', noApp: false, href: `plano-alimentar/metas/${ativa}` },
      { id: terminada, rotulo: 'Meta', data: somarDias(hoje, -20), situacao: 'Terminou', noApp: false, href: `plano-alimentar/metas/${terminada}` },
      { id: alcancada, rotulo: 'Meta', data: somarDias(hoje, -30), situacao: 'Alcançada', noApp: false, href: `plano-alimentar/metas/${alcancada}` },
    ]);
    expect(JSON.stringify(s)).not.toContain('MARCADOR');
    expect(JSON.stringify(s)).not.toContain(encerrada);
    expect(s.verTodos).toBe(`/painel/pacientes/${p.id}/plano-alimentar#metas-titulo`);
    expect(s.podeAdicionar).toBe(true);
    // nenhuma linha nova no audit_log (a seção nunca chama auditRead)
    expect((await owner.db.select({ n: count() }).from(auditLog).where(eq(auditLog.patientId, p.id)))[0].n).toBe(antes);
    // a encerrada aparece com "Encerrada" quando está entre as 3 últimas
    const q = await novoPaciente(app.db, T.ctx);
    await metaNoBanco(owner.db, T, q.id, { inicio: hoje, situacao: 'encerrada' });
    expect((await daSecao(T, q))!.resumo.ultimos.map((i) => i.situacao)).toEqual(['Encerrada']);
  });

  it('podeAdicionar: false com o paciente arquivado, bloqueado ou anonimizado', async () => {
    const T = await novoTenant(app.db);
    const arquivado = await novoPaciente(app.db, T.ctx, { status: 'arquivado' });
    const bloqueado = await novoPaciente(app.db, T.ctx);
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${bloqueado.id}`);
    const anonimizado = await novoPaciente(app.db, T.ctx);
    await owner.db.execute(sql`update patients set anonimizado_em = now() where id = ${anonimizado.id}`);
    for (const p of [arquivado, bloqueado, anonimizado]) {
      const [atual] = await owner.db.select().from(patients).where(eq(patients.id, p.id));
      expect((await daSecao(T, atual))!.podeAdicionar, p.id).toBe(false);
    }
    const ativo = await novoPaciente(app.db, T.ctx);
    const s = (await daSecao(T, ativo))!;
    expect(s.podeAdicionar).toBe(true);
    expect(s.resumo).toEqual({ total: 0, ultimos: [] });
  });
});
