import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { verifyFileUrl } from '@/lib/signed-url';
import { salvarAnexoDaNutri } from '@/modules/mensagens/anexos';
import { makeDb } from '../../../../../../../../test/db';
import { naSessao, pacienteDoChat } from '../../../../../../../../test/mensagens';
import { nutriComDpa } from '../../../../../../../../test/nutri';
import type { TenantDeTeste } from '../../../../../../../../test/pacientes';
import { GET } from './route';

// Plano 25, T8a (RN-454; RLS Minor 5): "Abrir" no painel — auditRead (entidade `chat`, a mensagem, o paciente da linha) e
// 303 para a URL assinada (5 min). Só o anexo pronto; mensagem de outra conversa → 404 sem audit_log.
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
const JPEG = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);

async function consultorio() {
  const A = await nutriComDpa(db, auth);
  await owner.pool.query("update tenants set nome_profissional = 'Débora Nutricionista', crn = 'CRN-4 12345' where id = $1", [A.tenantId]);
  const T: TenantDeTeste = { tenantId: A.tenantId, nutriId: A.ctx.actorUserId, ctx: A.ctx, tenant: { fuso: 'America/Sao_Paulo', nomeExibicao: 'PA' } };
  return { A, T };
}
const abrir = (patientId: string, mensagemId: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/painel/mensagens/${patientId}/anexos/${mensagemId}`, { headers: cookie ? { cookie } : {} }), {
    params: Promise.resolve({ patientId, mensagemId }),
  });
const leituras = async (T: TenantDeTeste) =>
  (await naSessao(db, T.ctx, sql`select entidade, entidade_id, patient_id from audit_log where tenant_id = ${T.tenantId} and acao = 'ler' and entidade = 'chat'`)) as Record<string, unknown>[];

describe('GET /api/painel/mensagens/[patientId]/anexos/[mensagemId] (RN-454)', () => {
  it('anexo pronto → auditRead e 303 para a URL assinada do anexo (nunca o original), sem cache', async () => {
    const { A, T } = await consultorio();
    const c = await pacienteDoChat(db, T);
    const m = (await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: PDF(), nome: 'a.pdf' })) as { id: string };
    const r = await abrir(c.p, m.id, A.cookie);
    expect(r.status).toBe(303);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const destino = new URL(r.headers.get('location')!, 'http://localhost:3000');
    expect(destino.pathname).toBe('/api/arquivos');
    const v = verifyFileUrl(destino.searchParams);
    expect(v.ok && v.caminho.startsWith(`${T.tenantId}/chat_anexo/`)).toBe(true);
    expect(await leituras(T)).toEqual([{ entidade: 'chat', entidade_id: m.id, patient_id: c.p }]);
  });

  it('imagem em processamento, mensagem de outro paciente, de outro consultório ou id inválido → 404 sem audit_log; sem sessão → 401', async () => {
    const { A, T } = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const bia = await pacienteDoChat(db, T, { nome: 'Bia Lima' });
    const img = (await salvarAnexoDaNutri(T.ctx, ana.p, { conteudo: JPEG(), nome: 'a.jpg' })) as { id: string };
    const daBia = (await salvarAnexoDaNutri(T.ctx, bia.p, { conteudo: PDF(), nome: 'a.pdf' })) as { id: string };
    const outro = await consultorio();
    const deOutro = await pacienteDoChat(db, outro.T);
    const doOutro = (await salvarAnexoDaNutri(outro.T.ctx, deOutro.p, { conteudo: PDF(), nome: 'a.pdf' })) as { id: string };
    expect((await abrir(ana.p, img.id, A.cookie)).status).toBe(404);
    expect((await abrir(ana.p, daBia.id, A.cookie)).status).toBe(404);
    expect((await abrir(deOutro.p, doOutro.id, A.cookie)).status).toBe(404);
    expect((await abrir(ana.p, 'abc', A.cookie)).status).toBe(404);
    expect(await leituras(T)).toEqual([]);
    expect(await leituras(outro.T)).toEqual([]);
    expect((await abrir(ana.p, daBia.id)).status).toBe(401);
  });

  it('a rota confere a sessão da nutricionista', () => {
    expect(readFileSync('src/app/api/painel/mensagens/[patientId]/anexos/[mensagemId]/route.ts', 'utf8')).toMatch(/requireApiNutri\(req\)/);
  });
});
