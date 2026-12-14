import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { verifyFileUrl } from '@/lib/signed-url';
import { salvarAnexoDaNutri } from '@/modules/mensagens/anexos';
import { liberarConversa } from '@/modules/mensagens/conversa';
import { makeDb } from '../../../../../../../../test/db';
import { anexoDoDono, consultorioDoChat, naSessao, type PacienteDoChat } from '../../../../../../../../test/mensagens';
import { ctxPaciente, type TenantDeTeste } from '../../../../../../../../test/pacientes';
import { pacienteComConta } from '../../../../../../../../test/portal';
import { entrar } from '../../../../../../../../test/sessao';
import { GET } from './route';

// Spec 25 v0.5 (CH-D85; RN-453, RN-454): o `src` da foto no balão do app — o paciente vem da sessão (nunca da URL), só a
// imagem pronta, auditoria por janela e 303 `no-store` para a URL assinada (que nunca entra no HTML). PDF, imagem fora de
// `pronto` e mensagem de outro paciente → 404 `no-store`, sem audit_log; sem sessão → 401.
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
const owner = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-foto-portal-'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});

const PDF = () => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(512, 7)]);
const abrir = (mensagemId: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/p/mensagens/anexos/${mensagemId}/foto`, { headers: cookie ? { cookie } : {} }), { params: Promise.resolve({ mensagemId }) });
async function pacienteNoApp(T: TenantDeTeste): Promise<PacienteDoChat & { cookie: string }> {
  const { paciente, email, userId } = await pacienteComConta(db, T);
  if ((await liberarConversa(T.ctx, paciente.id, { forma: 'aceite_escrito', confirmou: true }, db)) !== 'ok') throw new Error('liberar');
  return { p: paciente.id, u: userId, P: ctxPaciente(T.tenantId, paciente.id, userId), cookie: await entrar(auth, email) };
}
const leituras = async (T: TenantDeTeste) =>
  (await naSessao(db, T.ctx, sql`select entidade_id, patient_id, actor_user_id from audit_log where tenant_id = ${T.tenantId} and acao = 'ler' and entidade = 'chat'`)) as Record<string, unknown>[];

describe('GET /api/p/mensagens/anexos/[mensagemId]/foto (CH-D85)', () => {
  it('a foto pronta da própria conversa → 303 para /api/arquivos (o JPEG convertido, nunca o original), no-store; uma linha por janela', async () => {
    const T = await consultorioDoChat(db, owner.pool);
    const ana = await pacienteNoApp(T);
    const foto = await anexoDoDono(owner.pool, dataDir, T, ana, 'pronto_com_original');
    for (let i = 0; i < 2; i++) {
      const r = await abrir(foto.id, ana.cookie);
      expect(r.status).toBe(303);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.headers.get('location')).toMatch(/^\/api\/arquivos\?/);
      const v = verifyFileUrl(new URL(r.headers.get('location')!, 'http://localhost:3000').searchParams);
      expect(v.ok && v.caminho).toBe(foto.caminhos[0]);
    }
    expect(await leituras(T)).toEqual([{ entidade_id: foto.id, patient_id: ana.p, actor_user_id: ana.u }]);
  });

  it('PDF, imagem em processamento, foto de outro paciente ou id inválido → 404 no-store sem audit_log; sem sessão → 401', async () => {
    const T = await consultorioDoChat(db, owner.pool);
    const ana = await pacienteNoApp(T);
    const bia = await pacienteNoApp(T);
    const pdf = (await salvarAnexoDaNutri(T.ctx, ana.p, { conteudo: PDF(), nome: 'a.pdf' })) as { id: string };
    const processando = await anexoDoDono(owner.pool, dataDir, T, ana, 'processando');
    const daBia = await anexoDoDono(owner.pool, dataDir, T, bia, 'pronto');
    for (const id of [pdf.id, processando.id, daBia.id, 'abc']) {
      const r = await abrir(id, ana.cookie);
      expect(r.status, id).toBe(404);
      expect(r.headers.get('cache-control'), id).toBe('no-store');
      expect(r.headers.get('location'), id).toBeNull();
    }
    expect(await leituras(T)).toEqual([]);
    expect((await abrir(daBia.id)).status).toBe(401);
  });

  it('a rota confere a sessão de paciente e não lê o paciente da URL', () => {
    const fonte = readFileSync('src/app/api/p/mensagens/anexos/[mensagemId]/foto/route.ts', 'utf8');
    expect(fonte).toMatch(/requireApiPaciente\(req\)/);
    expect(fonte).toMatch(/fotoDoAnexo\(acesso\.ctx, \{ mensagemId \}\)/);
  });
});
