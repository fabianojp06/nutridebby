import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { CABECALHO_CONSULTA } from '@/lib/consulta-automatica';
import { salvarFotoDoPaciente } from '@/modules/mensagens/anexos';
import { liberarConversa } from '@/modules/mensagens/conversa';
import { makeDb } from '../../../../../../test/db';
import { consultorioDoChat } from '../../../../../../test/mensagens';
import { ctxPaciente } from '../../../../../../test/pacientes';
import { pacienteComConta } from '../../../../../../test/portal';
import { entrar } from '../../../../../../test/sessao';
import { GET } from './route';

// Revisão da T8b (I9): a consulta leve do app enquanto há foto em processamento — o paciente vem da sessão; só
// `{ processando: n }`, sem cache, sem auditRead.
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
const pedir = (ids: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/p/mensagens/processando?ids=${ids}`, { headers: { ...(cookie ? { cookie } : {}), [CABECALHO_CONSULTA]: '1' } }));

describe('GET /api/p/mensagens/processando (I9)', () => {
  it('só { processando } da própria conversa, sem cache; sem sessão → 401', async () => {
    const T = await consultorioDoChat(db, owner.pool);
    const { paciente, userId, email } = await pacienteComConta(db, T);
    if ((await liberarConversa(T.ctx, paciente.id, { forma: 'aceite_escrito', confirmou: true }, db)) !== 'ok') throw new Error('liberar');
    const m = (await salvarFotoDoPaciente(ctxPaciente(T.tenantId, paciente.id, userId), { conteudo: JPEG() })) as { id: string };
    const cookie = await entrar(auth, email);
    const r = await pedir(m.id, cookie);
    expect([r.status, r.headers.get('cache-control'), await r.json()]).toEqual([200, 'no-store', { processando: 1 }]);
    expect((await pedir(m.id)).status).toBe(401);
  });
});
