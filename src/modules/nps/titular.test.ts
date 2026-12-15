import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { lerPesquisa, ligarNps, pesquisaDireta, respostaDireta } from '../../../test/nps';
import { ctxPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { closeDb } from '@/db/client';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { montarDados } from '@/modules/pacientes/exportacao-job';
import { anonimizarVencidos, atenderPedidoExclusao } from '@/modules/pacientes/lgpd';
import { listarTenantsParaVarredura } from '@/modules/plataforma/tenant-status';
import { responderPesquisa } from './paciente';

vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});

/**
 * PD-135 (RN-NPS-13, RN-NPS-14): a pesquisa de satisfação na LGPD do titular — o `dados.json` leva as pesquisas dele (nos dois
 * escopos, com a nota e o motivo que ele escreveu, sem id interno) e a anonimização anula o motivo (texto livre) e deixa a
 * linha (a nota e as datas), também pela rede de cada varredura.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-nps-lgpd-'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});
const now = new Date('2026-12-01T15:00:00Z');
const anonimizarSo = (T: TenantDeTeste) => {
  vi.mocked(listarTenantsParaVarredura).mockResolvedValueOnce([{ id: T.tenantId, fuso: T.tenant.fuso }]);
  return anonimizarVencidos(app.db, now, { dataDir });
};

describe('PD-135 (RN-NPS-14): o dados.json do titular leva as pesquisas de satisfação', () => {
  it('nos dois escopos: situação, datas, nota e motivo; nenhum id interno nem a consulta; outro paciente fica de fora', async () => {
    const T = await novoTenant(app.db);
    await ligarNps(owner.db, T.tenantId);
    const { paciente: p, userId } = await pacienteComConta(app.db, T);
    const { paciente: outro } = await pacienteComConta(app.db, T);
    await respostaDireta(owner.db, T, p.id, { nota: 7, motivo: null, respondidoEm: new Date('2026-06-01T12:00:00Z') });
    const id = await pesquisaDireta(owner.db, T, p.id);
    await responderPesquisa(ctxPaciente(T.tenantId, p.id, userId), id, { nota: '10', motivo: 'Ótimo acompanhamento' }, { db: app.db });
    await respostaDireta(owner.db, T, outro.id, { nota: 1, motivo: 'DE-OUTRO', respondidoEm: new Date('2026-06-02T12:00:00Z') });
    for (const escopo of ['equipe', 'titular'] as const) {
      const { dados } = await withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => montarDados(tx, p.id, now, T.tenant.fuso, escopo), app.db);
      expect(dados.pesquisasDeSatisfacao.map((e) => [e.situacao, e.nota, e.motivo]), escopo).toEqual([
        ['respondida', 7, null],
        ['respondida', 10, 'Ótimo acompanhamento'],
      ]);
      for (const e of dados.pesquisasDeSatisfacao) expect(Object.keys(e).sort()).toEqual(['dispensadaEm', 'enviadaEm', 'expiraEm', 'motivo', 'nota', 'respondidaEm', 'situacao']);
      expect(JSON.stringify(dados)).not.toContain('DE-OUTRO');
      expect(JSON.stringify(dados.pesquisasDeSatisfacao)).not.toContain(id);
    }
  });
});

describe('PD-135 (RN-NPS-13): a exclusão atendida apaga o motivo na hora (não é prontuário)', () => {
  it('na transação do bloqueio, o motivo das pesquisas do titular vai a nulo; a nota fica; outro titular não muda', async () => {
    const T = await novoTenant(app.db);
    await ligarNps(owner.db, T.tenantId);
    const { paciente: p } = await pacienteComConta(app.db, T);
    const { paciente: outro } = await pacienteComConta(app.db, T);
    const a = await respostaDireta(owner.db, T, p.id, { nota: 3, motivo: 'texto de saúde', respondidoEm: new Date('2026-06-01T12:00:00Z') });
    const b = await respostaDireta(owner.db, T, outro.id, { nota: 9, motivo: 'fica', respondidoEm: new Date('2026-06-01T12:00:00Z') });
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, { db: app.db, now });
    expect(await lerPesquisa(owner.db, a)).toMatchObject({ status: 'respondida', nota: 3, motivo: null });
    expect(await lerPesquisa(owner.db, b)).toMatchObject({ motivo: 'fica' });
  });

  it('a rede da varredura anula o motivo de titular bloqueado que sobrou (resposta gravada concorrente com o bloqueio)', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p } = await pacienteComConta(app.db, T);
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p.id}`);
    const a = await respostaDireta(owner.db, T, p.id, { nota: 5, motivo: 'concorrente', respondidoEm: new Date('2026-06-01T12:00:00Z') });
    await anonimizarSo(T);
    expect(await lerPesquisa(owner.db, a)).toMatchObject({ nota: 5, motivo: null });
  });
});

describe('PD-135 (RN-NPS-13): a anonimização anula o motivo e deixa a nota', () => {
  it('o titular vencido perde o motivo das pesquisas (a nota e a situação ficam); o de outro titular não muda', async () => {
    const T = await novoTenant(app.db);
    await ligarNps(owner.db, T.tenantId);
    const { paciente: vencido } = await pacienteComConta(app.db, T);
    const { paciente: outro } = await pacienteComConta(app.db, T);
    const a = await respostaDireta(owner.db, T, vencido.id, { nota: 4, motivo: 'texto de saúde do titular', respondidoEm: new Date('2026-06-01T12:00:00Z') });
    const b = await respostaDireta(owner.db, T, outro.id, { nota: 9, motivo: 'fica', respondidoEm: new Date('2026-06-01T12:00:00Z') });
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-09-01' where id = ${vencido.id}`);
    expect(await anonimizarSo(T)).toEqual({ anonimizados: 1 });
    expect(await lerPesquisa(owner.db, a)).toMatchObject({ status: 'respondida', nota: 4, motivo: null });
    expect(await lerPesquisa(owner.db, b)).toMatchObject({ motivo: 'fica' });
  });

  it('a rede da varredura anula o motivo de titular já anonimizado (imagem antiga no deploy)', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p } = await pacienteComConta(app.db, T);
    const a = await respostaDireta(owner.db, T, p.id, { nota: 2, motivo: 'sobrou', respondidoEm: new Date('2026-06-01T12:00:00Z') });
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01', anonimizado_em = now() where id = ${p.id}`);
    await anonimizarSo(T);
    expect(await lerPesquisa(owner.db, a)).toMatchObject({ nota: 2, motivo: null });
  });
});
