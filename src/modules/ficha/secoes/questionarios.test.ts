import { afterAll, describe, expect, inject, it } from 'vitest';
import { count, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant } from '../../../../test/pacientes';
import { closeDb } from '@/db/client';
import { auditLog, patients, type PatientRow } from '@/db/schema';
import { stopBoss } from '@/jobs/boss';
import { enviarQuestionario } from '@/modules/questionarios/envios';
import { salvarQuestionario } from '@/modules/questionarios/modelos';
import { secoesDoInicio } from '../inicio';
import { SECOES_DA_FICHA } from './index';
import { secaoQuestionarios } from './questionarios';

/**
 * Plano 27, Tarefa 3 (RN-555, §4.6, US-530): a seção "Questionários" do Início — rótulo genérico (nunca o nome do modelo),
 * sem `auditRead`, o Adicionar em Avaliações e `podeAdicionar` pela situação do paciente (contrato de `ficha/tipos.ts`).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';
const TENANT = { fuso: FUSO, documentosLiberados: false, examesPacienteAtivadoEm: null };
const MARCADOR = 'Questionário gestante MARCADOR';
const deps = { db: app.db, appUrl: 'https://nutri.exemplo.com' };
const daSecao = async (T: Awaited<ReturnType<typeof novoTenant>>, p: PatientRow) =>
  (await secoesDoInicio(T.ctx, TENANT, { id: p.id, status: p.status, anonimizadoEm: p.anonimizadoEm }, { db: app.db })).find((s) => s.id === 'questionarios');

describe('seção Questionários do Início (RN-555)', () => {
  it('fica no fim de SECOES_DA_FICHA, com a aba Anamnese › Questionários e o Adicionar "Questionário pré-consulta" em Avaliações', () => {
    expect(SECOES_DA_FICHA.at(-4)).toBe(secaoQuestionarios); // depois dela, Recordatórios e Metas (Plano 27 PR 4 e PR 3) e Consultas (Plano 23)
    expect(secaoQuestionarios).toMatchObject({ id: 'questionarios', titulo: 'Questionários', aba: 'anamnese/questionarios' });
    expect(secaoQuestionarios.adicionar).toEqual([{ grupo: 'avaliacoes', rotulo: 'Questionário pré-consulta', destino: { href: 'anamnese/questionarios#enviar' } }]);
    expect(secaoQuestionarios.leitura).toBeUndefined();
  });

  it('contador e os 3 últimos com o rótulo "Questionário", o dia do envio e a situação — sem o nome do modelo e sem trilha', async () => {
    const T = await novoTenant(app.db);
    const modeloId = await salvarQuestionario(T.ctx, null, { nome: MARCADOR, perguntas: [{ tipo: 'texto_curto', rotulo: 'Semanas?', obrigatoria: false }] }, app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await enviarQuestionario(T.ctx, p.id, { modeloId }, deps)).id);
    const antes = (await owner.db.select({ n: count() }).from(auditLog).where(eq(auditLog.patientId, p.id)))[0].n;
    const s = (await daSecao(T, p))!;
    expect(s.resumo.total).toBe(4);
    expect(s.resumo.ultimos.map((i) => i.id)).toEqual(ids.slice(1).reverse());
    for (const i of s.resumo.ultimos) {
      expect(i).toEqual({ id: i.id, rotulo: 'Questionário', data: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), situacao: 'Aguardando resposta', noApp: false, href: `anamnese/questionarios/${i.id}` });
    }
    expect(JSON.stringify(s)).not.toContain('gestante');
    expect(s.verTodos).toBe(`/painel/pacientes/${p.id}/anamnese/questionarios`);
    expect(s.podeAdicionar).toBe(true);
    // nenhuma linha nova no audit_log (a seção nunca chama auditRead)
    expect((await owner.db.select({ n: count() }).from(auditLog).where(eq(auditLog.patientId, p.id)))[0].n).toBe(antes);
  });

  it('podeAdicionar: false com o paciente arquivado, sem e-mail, bloqueado ou anonimizado', async () => {
    const T = await novoTenant(app.db);
    const arquivado = await novoPaciente(app.db, T.ctx, { status: 'arquivado' });
    const semEmail = await novoPaciente(app.db, T.ctx, { email: '' });
    const bloqueado = await novoPaciente(app.db, T.ctx);
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${bloqueado.id}`);
    const anonimizado = await novoPaciente(app.db, T.ctx);
    await owner.db.execute(sql`update patients set anonimizado_em = now() where id = ${anonimizado.id}`);
    for (const p of [arquivado, semEmail, bloqueado, anonimizado]) {
      const [atual] = await owner.db.select().from(patients).where(eq(patients.id, p.id));
      expect((await daSecao(T, atual))!.podeAdicionar, p.id).toBe(false);
    }
    expect((await daSecao(T, await novoPaciente(app.db, T.ctx)))!.podeAdicionar).toBe(true);
  });
});
