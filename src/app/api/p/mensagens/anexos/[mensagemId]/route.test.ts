import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { verifyFileUrl } from '@/lib/signed-url';
import { salvarAnexoDaNutri } from '@/modules/mensagens/anexos';
import { liberarConversa } from '@/modules/mensagens/conversa';
import { makeDb } from '../../../../../../../test/db';
import { consultorioDoChat, naSessao } from '../../../../../../../test/mensagens';
import type { TenantDeTeste } from '../../../../../../../test/pacientes';
import { pacienteComConta } from '../../../../../../../test/portal';
import { entrar } from '../../../../../../../test/sessao';
import { GET } from './route';

// Plano 25, T8a (RN-454; RLS Minor 5): "Abrir" o anexo da nutricionista no app — o paciente vem da sessão (nunca da URL),
// auditRead com o paciente da linha e 303 para a URL assinada. Mensagem de outro paciente → 404 sem audit_log.
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
});

const PDF = () => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(512, 7)]);
const abrir = (mensagemId: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/p/mensagens/anexos/${mensagemId}`, { headers: cookie ? { cookie } : {} }), { params: Promise.resolve({ mensagemId }) });
async function pacienteNoApp(T: TenantDeTeste) {
  const { paciente, email } = await pacienteComConta(db, T);
  if ((await liberarConversa(T.ctx, paciente.id, { forma: 'aceite_escrito', confirmou: true }, db)) !== 'ok') throw new Error('liberar');
  return { p: paciente.id, cookie: await entrar(auth, email) };
}
const leituras = async (T: TenantDeTeste) =>
  (await naSessao(db, T.ctx, sql`select entidade, entidade_id, patient_id from audit_log where tenant_id = ${T.tenantId} and acao = 'ler' and entidade = 'chat'`)) as Record<string, unknown>[];

describe('GET /api/p/mensagens/anexos/[mensagemId] (RN-454)', () => {
  it('o anexo pronto da própria conversa → auditRead e 303 para a URL assinada, sem cache', async () => {
    const T = await consultorioDoChat(db, owner.pool);
    const ana = await pacienteNoApp(T);
    const m = (await salvarAnexoDaNutri(T.ctx, ana.p, { conteudo: PDF(), nome: 'a.pdf' })) as { id: string };
    const r = await abrir(m.id, ana.cookie);
    expect(r.status).toBe(303);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const destino = new URL(r.headers.get('location')!, 'http://localhost:3000');
    const v = verifyFileUrl(destino.searchParams);
    expect(v.ok && v.caminho.startsWith(`${T.tenantId}/chat_anexo/`)).toBe(true);
    expect(await leituras(T)).toEqual([{ entidade: 'chat', entidade_id: m.id, patient_id: ana.p }]);
  });

  it('mensagem de outro paciente do mesmo consultório ou id inválido → 404 sem audit_log; sem sessão → 401', async () => {
    const T = await consultorioDoChat(db, owner.pool);
    const ana = await pacienteNoApp(T);
    const bia = await pacienteNoApp(T);
    const daBia = (await salvarAnexoDaNutri(T.ctx, bia.p, { conteudo: PDF(), nome: 'a.pdf' })) as { id: string };
    expect((await abrir(daBia.id, ana.cookie)).status).toBe(404);
    expect((await abrir('abc', ana.cookie)).status).toBe(404);
    expect(await leituras(T)).toEqual([]);
    expect((await abrir(daBia.id)).status).toBe(401);
  });
});
