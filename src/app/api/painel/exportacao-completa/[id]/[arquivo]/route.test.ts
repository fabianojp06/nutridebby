import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { auditLog, patients, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getEnv } from '@/env';
import { getAuth } from '@/lib/auth';
import { stopBoss } from '@/jobs/boss';
import { nomeDoZip, pedirExportacaoCompleta } from '@/modules/assinatura/exportacao-completa';
import { gerarExportacaoCompleta } from '@/modules/assinatura/exportacao-completa-job';
import { nutriComDpa } from '../../../../../../../test/nutri';
import { novoPaciente } from '../../../../../../../test/pacientes';
import { GET } from './route';

vi.mock('server-only', () => ({}));

const db = getDb();
const auth = getAuth();
afterAll(async () => {
  await stopBoss();
  await closeDb();
});

const get = (id: string, arquivo: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/painel/exportacao-completa/${id}/${arquivo}`, { headers: cookie ? { cookie } : {} }), {
    params: Promise.resolve({ id, arquivo }),
  });

type Consultorio = Awaited<ReturnType<typeof nutriComDpa>>;

const downloads = (A: Consultorio) =>
  withTenant(A.ctx, async (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'exportar'), eq(auditLog.entidade, 'exportacao_consultorio'))), db);

/** Consultório em "só exportar" com um paciente e a exportação completa já pronta. */
async function comExportacaoPronta(agora = new Date()) {
  const A = await nutriComDpa(db, auth);
  await db.update(tenants).set({ assinaturaEstado: 'so_exportar', assinaturaEstadoEm: agora }).where(eq(tenants.id, A.tenantId));
  const p = await novoPaciente(db, A.ctx);
  const id = await pedirExportacaoCompleta(A.ctx, { db, now: agora });
  const r = await gerarExportacaoCompleta(
    { tenantId: A.tenantId, exportacaoId: id },
    { db, dataDir: getEnv().DATA_DIR, now: agora, appUrl: 'https://x.dev', enfileirar: async () => undefined },
  );
  expect(r).toBe('pronta');
  return { A, p, id };
}

describe('GET /api/painel/exportacao-completa/[id]/[arquivo] (E2-06, Review Focus 4)', () => {
  it('o ZIP do paciente: 200, attachment, sem cache e uma linha de auditoria com o paciente', async () => {
    const { A, p, id } = await comExportacaoPronta();
    const r = await get(id, nomeDoZip(p.id), A.cookie);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/zip');
    expect(r.headers.get('content-disposition')).toBe(`attachment; filename="${nomeDoZip(p.id)}"`);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect((await r.arrayBuffer()).byteLength).toBeGreaterThan(0);
    expect((await downloads(A)).map((l) => ({ entidadeId: l.entidadeId, patientId: l.patientId }))).toEqual([{ entidadeId: id, patientId: p.id }]);
  });

  it('a planilha: 200, text/csv e a auditoria sem paciente', async () => {
    const { A, id } = await comExportacaoPronta();
    const r = await get(id, 'agenda.csv', A.cookie);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect((await downloads(A)).map((l) => l.patientId)).toEqual([null]);
  });

  it('nome forjado, arquivo fora da lista, pedido de outro consultório, id inválido e pedido vencido: 404 e nenhuma auditoria', async () => {
    const { A, p, id } = await comExportacaoPronta(new Date(Date.now() - 8 * 24 * 60 * 60 * 1000));
    const B = await comExportacaoPronta();
    for (const arquivo of ['..%2F..%2Fx', '..%2Fagenda.csv', '../agenda.csv', `../${B.id}/agenda.csv`, 'x.zip', `paciente-${randomUUID()}.zip`, '.progresso.json'])
      expect((await get(B.id, arquivo, B.A.cookie)).status, arquivo).toBe(404);
    // o pedido de B, com a sessão de A
    expect((await get(B.id, 'agenda.csv', A.cookie)).status).toBe(404);
    expect((await get('nao-e-uuid', 'agenda.csv', A.cookie)).status).toBe(404);
    // o de A venceu (7 dias)
    expect((await get(id, nomeDoZip(p.id), A.cookie)).status).toBe(404);
    expect(await downloads(A)).toEqual([]);
    expect(await downloads(B.A)).toEqual([]);
  });

  it('(E2-09) paciente anonimizado depois da geração: o ZIP dele e as planilhas (com o nome de antes) dão 404, sem auditoria', async () => {
    const { A, p, id } = await comExportacaoPronta();
    await withTenant(A.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizadoEm: new Date(Date.now() + 1000) }).where(eq(patients.id, p.id)), db);
    for (const arquivo of [nomeDoZip(p.id), 'agenda.csv', 'financeiro.csv']) expect((await get(id, arquivo, A.cookie)).status, arquivo).toBe(404);
    expect(await downloads(A)).toEqual([]);
  });

  it('(E2-09) paciente anonimizado ANTES da geração não recusa a exportação', async () => {
    const A0 = await nutriComDpa(db, auth);
    const velho = await novoPaciente(db, A0.ctx, { nome: 'Velho' });
    await withTenant(A0.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizadoEm: new Date(Date.now() - 60_000) }).where(eq(patients.id, velho.id)), db);
    await db.update(tenants).set({ assinaturaEstado: 'so_exportar', assinaturaEstadoEm: new Date() }).where(eq(tenants.id, A0.tenantId));
    const id = await pedirExportacaoCompleta(A0.ctx, { db, now: new Date() });
    await gerarExportacaoCompleta({ tenantId: A0.tenantId, exportacaoId: id }, { db, dataDir: getEnv().DATA_DIR, now: new Date(), appUrl: 'https://x.dev', enfileirar: async () => undefined });
    expect((await get(id, 'agenda.csv', A0.cookie)).status).toBe(200);
  });

  it('sem sessão: 401', async () => {
    const { id } = await comExportacaoPronta();
    expect((await get(id, 'agenda.csv')).status).toBe(401);
  });
});
