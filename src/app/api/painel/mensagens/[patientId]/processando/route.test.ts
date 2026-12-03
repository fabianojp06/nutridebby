import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { CABECALHO_CONSULTA } from '@/lib/consulta-automatica';
import { salvarAnexoDaNutri } from '@/modules/mensagens/anexos';
import { makeDb } from '../../../../../../../test/db';
import { pacienteDoChat } from '../../../../../../../test/mensagens';
import { nutriComDpa } from '../../../../../../../test/nutri';
import type { TenantDeTeste } from '../../../../../../../test/pacientes';
import { GET } from './route';

// Revisão da T8b (I9): a consulta leve do painel enquanto há anexo em processamento — só `{ processando: n }`, sem cache,
// sem auditRead, sem renovar a sessão.
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
});
const JPEG = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);
const pedir = (patientId: string, ids: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/painel/mensagens/${patientId}/processando?ids=${ids}`, { headers: { ...(cookie ? { cookie } : {}), [CABECALHO_CONSULTA]: '1' } }), {
    params: Promise.resolve({ patientId }),
  });

describe('GET /api/painel/mensagens/[patientId]/processando (I9)', () => {
  it('só { processando }, sem cache; sem sessão → 401; a sessão não é renovada', async () => {
    const A = await nutriComDpa(db, auth);
    await owner.pool.query("update tenants set nome_profissional = 'Débora Nutricionista', crn = 'CRN-4 12345' where id = $1", [A.tenantId]);
    const T: TenantDeTeste = { tenantId: A.tenantId, nutriId: A.ctx.actorUserId, ctx: A.ctx, tenant: { fuso: 'America/Sao_Paulo', nomeExibicao: 'PA' } };
    const c = await pacienteDoChat(db, T);
    const m = (await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: JPEG(), nome: 'a.jpg' })) as { id: string };
    const r = await pedir(c.p, `${m.id},abc`, A.cookie);
    expect([r.status, r.headers.get('cache-control'), await r.json()]).toEqual([200, 'no-store', { processando: 1 }]);
    expect((await pedir(c.p, m.id)).status).toBe(401);
    expect(readFileSync('src/app/api/painel/mensagens/[patientId]/processando/route.ts', 'utf8')).toMatch(/requireApiNutri\(req, \{ renovar: false \}\)/);
  });
});
