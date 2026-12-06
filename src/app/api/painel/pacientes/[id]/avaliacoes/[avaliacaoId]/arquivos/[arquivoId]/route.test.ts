import { and, eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { auditLog, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getAuth } from '@/lib/auth';
import { entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { incluirArquivoDaAvaliacao } from '@/modules/pacientes/avaliacao-arquivos';
import { novoPaciente } from '../../../../../../../../../../test/pacientes';
import { nutriComDpa } from '../../../../../../../../../../test/nutri';
import { GET } from './route';

// Plano 21 (T6, US-338 "Abrir anexo", RN-349): a rota confere paciente, avaliação e arquivo da URL, grava o `ler` e
// responde 303 para a URL assinada de 5 minutos; sem casar, 404 sem `ler`.
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
afterAll(() => closeDb());
const now = new Date('2026-11-17T15:00:00Z');

async function cenario() {
  const N = await nutriComDpa(db, auth);
  const [t] = await db.select().from(tenants).where(eq(tenants.id, N.tenantId));
  const nova = async (patientId: string) =>
    (await registrarAntropometria(N.ctx, t, patientId, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum' }), { db, now })).id;
  const p = await novoPaciente(db, N.ctx);
  const av = await nova(p.id);
  return { N, p, av, nova };
}
const abrir = (id: string, av: string, arquivoId: string, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/painel/pacientes/${id}/avaliacoes/${av}/arquivos/${arquivoId}`, { headers: cookie ? { cookie } : {} }), {
    params: Promise.resolve({ id, avaliacaoId: av, arquivoId }),
  });
const leituras = (ctx: Parameters<typeof withTenant>[0], patientId: string) =>
  withTenant(ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidade, 'antropometria_arquivos'), eq(auditLog.patientId, patientId))), db);
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300)]);

describe('GET …/avaliacoes/[avaliacaoId]/arquivos/[arquivoId]', () => {
  it('anexo → 303 para a URL assinada, no-store, e um `ler` de antropometria_arquivos', async () => {
    const { N, p, av } = await cenario();
    const { id } = await incluirArquivoDaAvaliacao(N.ctx, p.id, av, { tipo: 'anexo', conteudo: PDF }, { db });
    const r = await abrir(p.id, av, id, N.cookie);
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toMatch(/^\/api\/arquivos\?c=[^&]+%2Favaliacao_anexo%2F[^&]+\.pdf&e=\d+&s=/);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await leituras(N.ctx, p.id)).toEqual([expect.objectContaining({ entidadeId: av })]);
  });

  it('404 sem `ler`: arquivo de outro paciente ou de outra avaliação, foto (só pela página de fotos), id fora do formato; sem sessão → 401', async () => {
    const { N, p, av, nova } = await cenario();
    const { id } = await incluirArquivoDaAvaliacao(N.ctx, p.id, av, { tipo: 'anexo', conteudo: PDF }, { db });
    const jpeg = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#123456' } }).jpeg().toBuffer();
    const { id: fotoId } = await incluirArquivoDaAvaliacao(N.ctx, p.id, av, { tipo: 'foto', posicao: 'frente', concordou: 'on', conteudo: jpeg }, { db });
    const outro = await novoPaciente(db, N.ctx);
    const avOutro = await nova(outro.id);
    const av2 = await nova(p.id);
    for (const [pid, a, arq] of [
      [outro.id, av, id],
      [outro.id, avOutro, id],
      [p.id, av2, id],
      [p.id, av, fotoId],
      [p.id, av, 'nao-e-uuid'],
    ] as const) {
      const r = await abrir(pid, a, arq, N.cookie);
      expect(r.status, `${pid} ${a} ${arq}`).toBe(404);
      expect(r.headers.get('cache-control')).toBe('no-store');
    }
    expect(await leituras(N.ctx, p.id)).toEqual([]);
    expect(await leituras(N.ctx, outro.id)).toEqual([]);
    expect((await abrir(p.id, av, id)).status).toBe(401);
  });
});
