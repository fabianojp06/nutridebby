import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { auditLog } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getAuth } from '@/lib/auth';
import { relatorioPendente } from '../../../../../../../../../../test/bia';
import { nutriComDpa } from '../../../../../../../../../../test/nutri';
import { novoPaciente } from '../../../../../../../../../../test/pacientes';
import { GET, HEAD } from './route';

// Plano 21B (T6, RN-649, RN-659): "Abrir o relatório" pendente — 303 para a URL assinada com `auditRead`; 404 sem `auditRead`
// quando o paciente, o tipo ou o ponteiro não conferem ou a navegação vem de outro site; HEAD não existe.
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
afterAll(() => closeDb());

async function cenario() {
  const N = await nutriComDpa(db, auth);
  const p = await novoPaciente(db, N.ctx);
  const r = await relatorioPendente(db, N.ctx, p.id, { status: 'falhou', extra: { erro: 'recusa' } });
  return { N, p, ...r };
}
const abrir = (id: string, tarefaId: string, o: { cookie?: string; site?: string } = {}) =>
  GET(new Request(`http://localhost:3000/api/painel/pacientes/${id}/avaliacoes/importacoes/${tarefaId}/relatorio`, { headers: { ...(o.cookie ? { cookie: o.cookie } : {}), ...(o.site ? { 'sec-fetch-site': o.site } : {}) } }), {
    params: Promise.resolve({ id, tarefaId }),
  });
const leituras = (ctx: Parameters<typeof withTenant>[0], tarefaId: string) =>
  withTenant(ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidade, 'ia'), eq(auditLog.entidadeId, tarefaId))), db);

describe('GET …/importacoes/[tarefaId]/relatorio', () => {
  it('303 para a URL assinada, no-store, um `ler`; same-origin e none (link aberto) passam, sem o cabeçalho também', async () => {
    const { N, p, tarefaId } = await cenario();
    for (const site of [undefined, 'same-origin', 'none']) {
      const r = await abrir(p.id, tarefaId, { cookie: N.cookie, site });
      expect(r.status, String(site)).toBe(303);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.headers.get('location')).toBeTruthy();
    }
    expect(await leituras(N.ctx, tarefaId)).toHaveLength(3);
  });
  it('404 sem auditRead: paciente de outro, tarefa inexistente, cross-site e same-site', async () => {
    const { N, p, tarefaId } = await cenario();
    const outro = await novoPaciente(db, N.ctx);
    expect((await abrir(outro.id, tarefaId, { cookie: N.cookie })).status).toBe(404);
    expect((await abrir(p.id, '00000000-0000-4000-8000-000000000001', { cookie: N.cookie })).status).toBe(404);
    expect((await abrir(p.id, 'nao-e-id', { cookie: N.cookie })).status).toBe(404);
    for (const site of ['cross-site', 'same-site']) expect((await abrir(p.id, tarefaId, { cookie: N.cookie, site })).status, site).toBe(404);
    expect(await leituras(N.ctx, tarefaId)).toHaveLength(0);
  });
  it('401 sem sessão e HEAD → 405', async () => {
    const { p, tarefaId } = await cenario();
    expect((await abrir(p.id, tarefaId)).status).toBe(401);
    expect(HEAD().status).toBe(405);
  });
});
