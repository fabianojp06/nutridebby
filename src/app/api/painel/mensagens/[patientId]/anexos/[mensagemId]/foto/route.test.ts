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
import { makeDb } from '../../../../../../../../../test/db';
import { recepcaoComLogin } from '../../../../../../../../../test/equipe';
import { anexoDoDono, naSessao, pacienteDoChat } from '../../../../../../../../../test/mensagens';
import { nutriComDpa } from '../../../../../../../../../test/nutri';
import type { TenantDeTeste } from '../../../../../../../../../test/pacientes';
import { GET } from './route';

// Spec 25 v0.5 (CH-D85; RN-453, RN-454): o `src` da foto no balão do painel — só a nutricionista (a recepção → 403), a
// mensagem pelo id E pelo paciente da conversa (o da URL), só a imagem pronta, auditoria por janela e 303 `no-store` para a
// URL assinada. PDF, imagem fora de `pronto`, outra conversa, outro consultório ou id inválido → 404 `no-store`.
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
const owner = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-foto-painel-'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});

const PDF = () => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(512, 7)]);
async function consultorio() {
  const A = await nutriComDpa(db, auth);
  await owner.pool.query("update tenants set nome_profissional = 'Débora Nutricionista', crn = 'CRN-4 12345' where id = $1", [A.tenantId]);
  const T: TenantDeTeste = { tenantId: A.tenantId, nutriId: A.ctx.actorUserId, ctx: A.ctx, tenant: { fuso: 'America/Sao_Paulo', nomeExibicao: 'PA' } };
  return { A, T };
}
const abrir = (patientId: string, mensagemId: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/painel/mensagens/${patientId}/anexos/${mensagemId}/foto`, { headers: cookie ? { cookie } : {} }), {
    params: Promise.resolve({ patientId, mensagemId }),
  });
const leituras = async (T: TenantDeTeste) =>
  (await naSessao(db, T.ctx, sql`select entidade_id, patient_id, actor_user_id from audit_log where tenant_id = ${T.tenantId} and acao = 'ler' and entidade = 'chat'`)) as Record<string, unknown>[];

describe('GET /api/painel/mensagens/[patientId]/anexos/[mensagemId]/foto (CH-D85)', () => {
  it('a foto pronta da conversa → 303 para /api/arquivos (o JPEG convertido, nunca o original), no-store; uma linha por janela', async () => {
    const { A, T } = await consultorio();
    const c = await pacienteDoChat(db, T);
    const foto = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto_com_original');
    for (let i = 0; i < 2; i++) {
      const r = await abrir(c.p, foto.id, A.cookie);
      expect(r.status).toBe(303);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.headers.get('location')).toMatch(/^\/api\/arquivos\?/);
      const v = verifyFileUrl(new URL(r.headers.get('location')!, 'http://localhost:3000').searchParams);
      expect(v.ok && v.caminho).toBe(foto.caminhos[0]);
    }
    expect(await leituras(T)).toEqual([{ entidade_id: foto.id, patient_id: c.p, actor_user_id: A.ctx.actorUserId }]);
  });

  it('PDF, imagem em processamento, outra conversa (patientId trocado), outro consultório ou id inválido → 404 no-store sem audit_log', async () => {
    const { A, T } = await consultorio();
    const ana = await pacienteDoChat(db, T);
    const bia = await pacienteDoChat(db, T, { nome: 'Bia Lima' });
    const pdf = (await salvarAnexoDaNutri(T.ctx, ana.p, { conteudo: PDF(), nome: 'a.pdf' })) as { id: string };
    const processando = await anexoDoDono(owner.pool, dataDir, T, ana, 'processando');
    const daBia = await anexoDoDono(owner.pool, dataDir, T, bia, 'pronto');
    const outro = await consultorio();
    const deOutro = await pacienteDoChat(db, outro.T);
    const doOutro = await anexoDoDono(owner.pool, dataDir, outro.T, deOutro, 'pronto');
    for (const [p, m] of [
      [ana.p, pdf.id],
      [ana.p, processando.id],
      [ana.p, daBia.id],
      [deOutro.p, doOutro.id],
      [ana.p, 'abc'],
      ['abc', daBia.id],
    ]) {
      const r = await abrir(p, m, A.cookie);
      expect(r.status, `${p}/${m}`).toBe(404);
      expect(r.headers.get('cache-control')).toBe('no-store');
    }
    expect(await leituras(T)).toEqual([]);
    expect(await leituras(outro.T)).toEqual([]);
  });

  it('sem sessão → 401; a recepção do consultório → 403, sem audit_log', async () => {
    const { T } = await consultorio();
    const c = await pacienteDoChat(db, T);
    const foto = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto');
    expect((await abrir(c.p, foto.id)).status).toBe(401);
    const recepcao = await recepcaoComLogin(db, auth, T.tenantId);
    expect((await abrir(c.p, foto.id, recepcao.cookie)).status).toBe(403);
    expect(await leituras(T)).toEqual([]);
  });

  it('a rota confere a sessão da nutricionista', () => {
    expect(readFileSync('src/app/api/painel/mensagens/[patientId]/anexos/[mensagemId]/foto/route.ts', 'utf8')).toMatch(/requireApiNutri\(req\)/);
  });
});
