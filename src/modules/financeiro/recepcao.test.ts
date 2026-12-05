import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { consultaDireta, em, localPrincipal } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { auditLog, finLancamentos } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { cobrancaDaConsulta, registrarCobrancaManual } from './cobranca';
import { listarCategorias, salvarConfiguracoes } from './configuracoes';
import { LancamentoNaoEncontradoError } from './erros';
import { cancelarLancamento, criarLancamento, listarLancamentos, marcarRecebido } from './lancamentos';

/**
 * Plano 26 (T11b, RN-506, RE-D61, RE-D40): o Financeiro na sessão da recepção, no banco de verdade. Com a permissão, lança,
 * recebe e cancela com o ator dela; sem ela, o banco devolve vazio e recusa; a Cobrança da consulta, as Configurações e o paciente
 * escondido continuam fora dela.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(() => Promise.all([app.pool.end(), owner.pool.end()]));
const agora = new Date('2026-11-20T15:00:00Z');
const deps = { db: app.db, agora };

let T: TenantDeTeste;
let rec: TenantContext & { role: 'recepcao' };
let ana: string;
let consultas: string;
const permissao = (v: boolean) => withTenant(T.ctx, (tx) => tx.execute(sql`update equipe_membros set financeiro = ${v} where user_id = ${rec.actorUserId}`), app.db);
const lancar = (x: Record<string, unknown> = {}) =>
  criarLancamento(rec, T.tenant, { tipo: 'entrada', valor: '120,00', categoriaId: consultas, vencimento: '2026-11-25', pacienteId: ana, ...x }, deps);

beforeAll(async () => {
  T = await novoTenant(app.db);
  const recId = randomUUID();
  await owner.pool.query(`insert into "user" (id, name, email, app_role, tenant_id) values ($1, 'Carla Lima', $2, 'recepcao', $3)`, [recId, `rec-${recId.slice(0, 8)}@teste.dev`, T.tenantId]);
  await withTenant(T.ctx, (tx) => tx.execute(sql`insert into equipe_membros (tenant_id, user_id, papel, financeiro, convidada_por) values (${T.tenantId}, ${recId}, 'recepcao', true, ${T.nutriId})`), app.db);
  rec = { tenantId: T.tenantId, role: 'recepcao', actorUserId: recId, ip: '203.0.113.36' };
  await salvarConfiguracoes(T.ctx, T.tenant, { saldoInicialEm: '2026-01-01', saldoInicial: '0,00', valorConsulta: '250,00' }, deps);
  consultas = (await listarCategorias(T.ctx, deps)).find((c) => c.chave === 'consultas')!.id;
  ana = (await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' })).id;
});

describe('Financeiro pela recepção (RN-506)', () => {
  it('com a permissão: lança, recebe e cancela, com o ator dela no audit_log', async () => {
    const r = await lancar();
    await marcarRecebido(rec, T.tenant, r.id, { pagoEm: '2026-11-20', forma: 'pix' }, deps);
    const outro = await lancar({ vencimento: '2026-11-30' });
    await cancelarLancamento(rec, outro.id, 'Lançado em duplicidade', deps);
    const [l] = await withTenant(T.ctx, (tx) => tx.select().from(finLancamentos).where(eq(finLancamentos.id, r.id)), app.db);
    expect(l.criadoPor).toBe(rec.actorUserId);
    expect(l.pagoEm).toBe('2026-11-20');
    const trilha = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.entidade, 'financeiro'), eq(auditLog.entidadeId, r.id))), app.db);
    expect(trilha.length).toBeGreaterThan(0);
    expect(new Set(trilha.map((t) => t.actorUserId))).toEqual(new Set([rec.actorUserId]));
    const lista = await listarLancamentos(rec, T.tenant, {}, deps);
    expect(lista.linhas.length).toBeGreaterThan(0);
  });

  it('paciente bloqueado: "não encontrado" (falha fechada, RE-D40); o lançamento dele não aparece nem se cancela', async () => {
    const b = (await novoPaciente(app.db, T.ctx, { nome: 'Bia Escondida' })).id;
    const l = await criarLancamento(T.ctx, T.tenant, { tipo: 'entrada', valor: '90,00', categoriaId: consultas, vencimento: '2026-11-26', pacienteId: b }, deps);
    await owner.pool.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [b]);
    await expect(lancar({ pacienteId: b })).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
    await expect(cancelarLancamento(rec, l.id, 'tentativa', deps)).rejects.toBeInstanceOf(LancamentoNaoEncontradoError);
    const lista = await listarLancamentos(rec, T.tenant, {}, deps);
    expect(lista.linhas.some((x) => x.id === l.id)).toBe(false);
    expect((await listarLancamentos(T.ctx, T.tenant, {}, deps)).linhas.some((x) => x.id === l.id)).toBe(true);
  });

  it('sem a permissão: a lista volta vazia e a gravação é recusada pelo banco; com a permissão tirada entre a leitura e a gravação, nada é gravado', async () => {
    const r = await lancar({ vencimento: '2026-12-02' });
    await permissao(false);
    try {
      expect((await listarLancamentos(rec, T.tenant, {}, deps)).linhas).toEqual([]);
      await expect(lancar()).rejects.toBeDefined();
      await expect(marcarRecebido(rec, T.tenant, r.id, { pagoEm: '2026-11-20', forma: 'pix' }, deps)).rejects.toBeDefined();
      const [depois] = await withTenant(T.ctx, (tx) => tx.select().from(finLancamentos).where(eq(finLancamentos.id, r.id)), app.db);
      expect(depois.pagoEm).toBeNull();
    } finally {
      await permissao(true);
    }
  });

  it('as Configurações e a Cobrança da consulta continuam só da nutricionista (RE-D61): recusa antes de qualquer leitura', async () => {
    await expect(salvarConfiguracoes(rec, T.tenant, { saldoInicialEm: '2026-01-01', saldoInicial: '0,00', valorConsulta: '1,00' }, deps)).rejects.toThrow(/só a sessão nutri/);
    await localPrincipal(app.db, T.ctx);
    const consulta = await consultaDireta(app.db, T.ctx, ana, em('2026-11-10', '09:00'), 60, { status: 'realizada' });
    await expect(cobrancaDaConsulta(rec, { fuso: 'America/Sao_Paulo' } as never, consulta, deps)).rejects.toThrow(/só a sessão nutri/);
    await expect(registrarCobrancaManual(rec, T.tenant, consulta, '10,00', deps)).rejects.toThrow(/só a sessão nutri/);
  });
});

describe('guarda de fonte: o papel de cada módulo do Financeiro (RE-D61)', () => {
  const fonte = (f: string) => readFileSync(`src/modules/financeiro/${f}.ts`, 'utf8');
  it('lancamentos, resumo, telas e exportacao usam exigirFinanceiro; configuracoes e cobranca, exigirNutri; titular, nenhum dos dois', () => {
    for (const f of ['lancamentos', 'resumo', 'telas', 'exportacao']) {
      expect(fonte(f), f).toMatch(/exigirFinanceiro\(ctx\)/);
      expect(fonte(f), f).not.toMatch(/exigirNutri\(ctx\)/);
    }
    for (const f of ['configuracoes', 'cobranca']) {
      expect(fonte(f), f).toMatch(/exigirNutri\(ctx\)/);
      expect(fonte(f), f).not.toMatch(/exigirFinanceiro/);
    }
    expect(fonte('titular')).not.toMatch(/exigirNutri|exigirFinanceiro/);
  });
});
