import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { auditLog, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss, getBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { CONSULTA_AUTOMATICA } from '@/lib/consulta-automatica';
import { pedirFormulario } from '@/modules/formularios/formularios';
import { nutriComDpa } from '../../../../../../test/nutri';
import { criarEEntrar } from '../../../../../../test/sessao';
import { GET } from './route';

vi.mock('server-only', () => ({}));

/** Plano 29, T7 (spec §4.1): a situação do PDF para a tela se atualizar — só `{ status }`, sem auditoria, sem cache. */
const db = getDb();
const auth = getAuth();
afterAll(async () => {
  await stopBoss();
  await closeDb();
});

const get = (id: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/painel/formularios/${id}`, { headers: { ...(cookie ? { cookie } : {}), ...(CONSULTA_AUTOMATICA.headers as Record<string, string>) } }), {
    params: Promise.resolve({ id }),
  });

describe('GET /api/painel/formularios/[id] (situação do PDF)', () => {
  it('devolve só { status }, sem cache e sem audit_log; 404 para outro tenant e id inválido; 401 sem sessão; 403 sem o DPA', async () => {
    const A = await nutriComDpa(db, auth);
    const B = await nutriComDpa(db, auth);
    const { formularioId } = await pedirFormulario(A.ctx, { tipo: 'avaliacao_fisica', modeloId: null }, { db, boss: await getBoss() });
    const auditoria = () => withTenant(A.ctx, async (tx) => (await tx.select({ id: auditLog.id }).from(auditLog).where(eq(auditLog.tenantId, A.tenantId))).length, db);
    const antes = await auditoria();

    const ok = await get(formularioId, A.cookie);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(await ok.json()).toEqual({ status: 'pendente' });
    expect(await auditoria()).toBe(antes);

    expect((await get(formularioId, B.cookie)).status).toBe(404); // outro consultório (RLS)
    expect((await get('abc', A.cookie)).status).toBe(404);
    expect((await get(formularioId)).status).toBe(401);
    // nutricionista sem o DPA aceito: 403
    const [t] = await db.insert(tenants).values({ slug: `fx-${crypto.randomUUID().slice(0, 8)}`, nomeExibicao: 'Sem DPA' }).returning();
    const semDpa = await criarEEntrar(db, auth, { appRole: 'nutri', tenantId: t.id });
    expect((await get(formularioId, semDpa.cookie)).status).toBe(403);
    // paciente e admin: 403
    const admin = await criarEEntrar(db, auth, { appRole: 'admin' });
    expect((await get(formularioId, admin.cookie)).status).toBe(403);
  });
});
