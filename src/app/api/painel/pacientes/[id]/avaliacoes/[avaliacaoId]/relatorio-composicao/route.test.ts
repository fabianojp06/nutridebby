import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { novoPaciente } from '../../../../../../../../../test/pacientes';
import { nutriComDpa } from '../../../../../../../../../test/nutri';
import { closeDb, getDb } from '@/db/client';
import { getAuth } from '@/lib/auth';

// Entrega 2: a rota entrega o estado (sem auditoria) e o download (303 para a URL assinada, com auditoria). O pg-boss é de mentira.
vi.mock('server-only', () => ({}));
const h = vi.hoisted(() => ({ jobs: [] as unknown[] }));
vi.mock('@/jobs/boss', () => ({ getBoss: async () => ({ findJobs: async () => h.jobs, send: async () => 'x' }) }));
const { GET } = await import('./route');
const db = getDb();
const auth = getAuth();
afterAll(() => closeDb());

const ir = (id: string, av: string, cookie?: string, q = '') =>
  GET(new Request(`http://localhost:3000/api/painel/pacientes/${id}/avaliacoes/${av}/relatorio-composicao${q}`, { headers: cookie ? { cookie } : {} }), { params: Promise.resolve({ id, avaliacaoId: av }) });

describe('GET …/relatorio-composicao', () => {
  it('sem sessão → 401', async () => {
    expect((await ir(randomUUID(), randomUUID())).status).toBe(401);
    expect((await ir(randomUUID(), randomUUID(), undefined, '?estado=1')).status).toBe(401);
  });

  it('?estado=1: sem job → "nenhum"; com job vivo → "gerando"; sempre no-store', async () => {
    const N = await nutriComDpa(db, auth);
    const p = await novoPaciente(db, N.ctx);
    const av = randomUUID();
    h.jobs = [];
    let r = await ir(p.id, av, N.cookie, '?estado=1');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ estado: 'nenhum' });
    h.jobs = [{ state: 'active', createdOn: new Date(), output: null }];
    r = await ir(p.id, av, N.cookie, '?estado=1');
    expect(await r.json()).toEqual({ estado: 'gerando' });
  });

  it('download sem relatório pronto → 404 (nenhuma URL)', async () => {
    const N = await nutriComDpa(db, auth);
    const p = await novoPaciente(db, N.ctx);
    h.jobs = [];
    const r = await ir(p.id, randomUUID(), N.cookie);
    expect(r.status).toBe(404);
    expect(r.headers.get('location')).toBeNull();
  });
});
