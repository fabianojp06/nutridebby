import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { tenants } from '@/db/schema';
import { stopBoss, getBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { FILE_URL_TTL_S, verifyFileUrl } from '@/lib/signed-url';
import { gerarFormularioPdf } from '@/modules/formularios/formulario-pdf-job';
import { caminhoDoFormulario, pedirFormulario } from '@/modules/formularios/formularios';
import { nutriComDpa } from '../../../../../../../test/nutri';
import { criarEEntrar } from '../../../../../../../test/sessao';
import { GET } from './route';

vi.mock('server-only', () => ({}));

/**
 * Plano 29, T7 (RN-626, spec §4.1): "Baixar PDF" — só a linha do próprio consultório, `pronto` e com a chave atual (a lista
 * mostra a de chave velha como "Gerar PDF"), vira 302 para a URL assinada de 5 min (`signFileUrl`); o resto, 404.
 */
const db = getDb();
const auth = getAuth();
afterAll(async () => {
  await stopBoss();
  await closeDb();
});
const dataDir = process.env.DATA_DIR!;
const PDF_FALSO = async () => Buffer.from('%PDF-1.4 formulario de teste');

const get = (id: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/painel/formularios/${id}/pdf`, { headers: cookie ? { cookie } : {} }), { params: Promise.resolve({ id }) });

describe('GET /api/painel/formularios/[id]/pdf (Baixar PDF)', () => {
  it('pronto → 302 para a URL assinada de 5 min; pendente, outro tenant, id inválido e chave velha → 404; 401 sem sessão; 403 sem DPA', async () => {
    const A = await nutriComDpa(db, auth);
    const B = await nutriComDpa(db, auth);
    const { formularioId } = await pedirFormulario(A.ctx, { tipo: 'avaliacao_fisica', modeloId: null }, { db, boss: await getBoss() });
    const pendente = await get(formularioId, A.cookie);
    expect(pendente.status).toBe(404);
    expect(pendente.headers.get('cache-control')).toBe('no-store');

    await gerarFormularioPdf({ tenantId: A.tenantId, formularioId }, { db, dataDir, ultimaTentativa: false, renderizar: PDF_FALSO });
    const antes = Math.floor(Date.now() / 1000);
    const r = await get(formularioId, A.cookie);
    expect(r.status).toBe(302);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const location = r.headers.get('location') ?? '';
    expect(location).toMatch(/^\/api\/arquivos\?/);
    const params = new URL(location, 'http://localhost').searchParams;
    const v = verifyFileUrl(params);
    expect(v.ok).toBe(true);
    expect(v.ok && v.caminho).toBe((await caminhoDoFormulario(A.ctx, formularioId, { db }))?.caminho);
    const exp = Number(params.get('e'));
    expect(exp - antes).toBeGreaterThanOrEqual(FILE_URL_TTL_S - 1);
    expect(exp - antes).toBeLessThanOrEqual(FILE_URL_TTL_S + 5);
    expect(FILE_URL_TTL_S).toBe(300);

    expect((await get(formularioId, B.cookie)).status).toBe(404); // outro consultório (RLS)
    expect((await get('abc', A.cookie)).status).toBe(404);
    expect((await get(formularioId)).status).toBe(401);
    const [t] = await db.insert(tenants).values({ slug: `fp-${crypto.randomUUID().slice(0, 8)}`, nomeExibicao: 'Sem DPA' }).returning();
    const semDpa = await criarEEntrar(db, auth, { appRole: 'nutri', tenantId: t.id });
    expect((await get(formularioId, semDpa.cookie)).status).toBe(403);

    // a marca mudou: a lista mostra "Gerar PDF" e o PDF velho não é servido
    await db.update(tenants).set({ crn: 'CRN-3 55555' }).where(eq(tenants.id, A.tenantId));
    expect((await get(formularioId, A.cookie)).status).toBe(404);
  });
});
