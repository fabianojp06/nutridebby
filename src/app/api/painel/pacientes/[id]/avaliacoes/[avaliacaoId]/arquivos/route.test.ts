import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { anthropometryFiles, auditLog, storedFiles, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getAuth } from '@/lib/auth';
import { entradaDoFormulario, registrarAntropometria } from '@/modules/pacientes/antropometria';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import { conversoesDaAvaliacao } from '@/modules/pacientes/avaliacao-arquivos';
import { COTA_BYTES, MSG_COTA_ESGOTADA } from '@/modules/plataforma/armazenamento';
import { novoPaciente, novoTenant } from '../../../../../../../../../test/pacientes';
import { nutriComDpa } from '../../../../../../../../../test/nutri';
import { pacienteComConta } from '../../../../../../../../../test/portal';
import { entrar } from '../../../../../../../../../test/sessao';
import { POST } from './route';

// Plano 21 (T6, US-338, RN-347, RNF-335): o transporte do upload — origem, sessão, 15 MB pelo cabeçalho e pela leitura,
// o semáforo de 2 conversões com espera de 10 s, os códigos de cada erro e nenhum nome original gravado.
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
afterAll(() => closeDb());
const now = new Date('2026-11-17T15:00:00Z');
const MB = 1024 * 1024;
const ORIGEM = 'http://localhost:3000';

async function cenario() {
  const N = await nutriComDpa(db, auth);
  const p = await novoPaciente(db, N.ctx);
  const [t] = await db.select().from(tenants).where(eq(tenants.id, N.tenantId));
  const { id } = await registrarAntropometria(N.ctx, t, p.id, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum' }), { db, now });
  return { N, p, av: id };
}
const url = (id: string, av: string) => `${ORIGEM}/api/painel/pacientes/${id}/avaliacoes/${av}/arquivos`;
function enviar(id: string, av: string, campos: Record<string, string | Blob | File>, o: { cookie?: string; origin?: string; headers?: Record<string, string> } = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return POST(new Request(url(id, av), { method: 'POST', body: f, headers: { ...(o.cookie ? { cookie: o.cookie } : {}), origin: o.origin ?? ORIGEM, ...o.headers } }), {
    params: Promise.resolve({ id, avaliacaoId: av }),
  });
}
const jpeg = async () => new Blob([new Uint8Array(await sharp({ create: { width: 120, height: 90, channels: 3, background: '#336699' } }).jpeg().toBuffer())], { type: 'image/jpeg' });
const pdf = (n = 500) => new Blob([Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(n)])], { type: 'application/pdf' });
const linhas = (ctx: Parameters<typeof withTenant>[0], patientId: string) =>
  withTenant(ctx, (tx) => tx.select().from(anthropometryFiles).where(eq(anthropometryFiles.patientId, patientId)), db);

describe('POST /api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/arquivos', () => {
  it('foto com a concordância → 200 "Foto incluída."; anexo e laudo com os textos de sucesso; no-store; o nome original não fica em lugar nenhum', async () => {
    const { N, p, av } = await cenario();
    const NOME = 'ANA-SOUZA-MARCADOR-frente';
    const r = await enviar(p.id, av, { tipo: 'foto', posicao: 'frente', concordou: 'on', arquivo: new File([await jpeg()], `${NOME}.jpg`, { type: 'image/jpeg' }) }, { cookie: N.cookie });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ ok: true, id: expect.any(String), mensagem: MSG_ANTROPO.fotoIncluida });
    const anexo = await enviar(p.id, av, { tipo: 'anexo', arquivo: new File([pdf()], `${NOME}.pdf`) }, { cookie: N.cookie });
    expect(await anexo.json()).toMatchObject({ mensagem: MSG_ANTROPO.anexoIncluido });
    const laudo = await enviar(p.id, av, { tipo: 'laudo_equipamento', arquivo: new File([pdf()], `${NOME}-laudo.pdf`) }, { cookie: N.cookie });
    expect(await laudo.json()).toMatchObject({ mensagem: MSG_ANTROPO.laudoAnexado });
    const ls = await linhas(N.ctx, p.id);
    const sf = await withTenant(N.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.patientId, p.id)), db);
    const audit = await withTenant(N.ctx, (tx) => tx.select().from(auditLog).where(eq(auditLog.patientId, p.id)), db);
    expect(ls).toHaveLength(3);
    expect(JSON.stringify([ls, sf, audit])).not.toContain('MARCADOR');
  });

  it('erros: concordância 400, tipo 415, posição ocupada 400, laudo repetido 400, com os textos exatos; nada gravado a mais', async () => {
    const { N, p, av } = await cenario();
    const sem = await enviar(p.id, av, { tipo: 'foto', posicao: 'frente', arquivo: await jpeg() }, { cookie: N.cookie });
    expect(sem.status).toBe(400);
    expect(await sem.json()).toEqual({ erros: { concordou: MSG_ANTROPO.confirmeConcordancia } });
    const tipo = await enviar(p.id, av, { tipo: 'foto', posicao: 'frente', concordou: 'on', arquivo: pdf() }, { cookie: N.cookie });
    expect(tipo.status).toBe(415);
    expect(await tipo.json()).toEqual({ erros: { arquivo: MSG_ANTROPO.fotoTipo } });
    const docx = await enviar(p.id, av, { tipo: 'anexo', arquivo: new Blob([Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100)])]) }, { cookie: N.cookie });
    expect(docx.status).toBe(415);
    expect(await docx.json()).toEqual({ erros: { arquivo: MSG_ANTROPO.anexoTipo } });
    expect((await enviar(p.id, av, { tipo: 'foto', posicao: 'frente', concordou: 'on', arquivo: await jpeg() }, { cookie: N.cookie })).status).toBe(200);
    const ocupada = await enviar(p.id, av, { tipo: 'foto', posicao: 'frente', concordou: 'on', arquivo: await jpeg() }, { cookie: N.cookie });
    expect(ocupada.status).toBe(400);
    expect(await ocupada.json()).toEqual({ erros: { posicao: MSG_ANTROPO.posicaoOcupada } });
    const forjado = await enviar(p.id, av, { tipo: 'raio-x', arquivo: pdf() }, { cookie: N.cookie });
    expect(forjado.status).toBe(400);
    expect(await forjado.json()).toEqual({ erros: { geral: MSG_ANTROPO.formulario } });
    expect(await linhas(N.ctx, p.id)).toHaveLength(1);
  });

  it('413 pelo content-length (antes de ler) e pelo corpo sem content-length honesto', async () => {
    const { N, p, av } = await cenario();
    const grande = await enviar(p.id, av, { tipo: 'anexo', arquivo: pdf() }, { cookie: N.cookie, headers: { 'content-length': String(15 * MB + 64 * 1024 + 1) } });
    expect(grande.status).toBe(413);
    expect(await grande.json()).toEqual({ erros: { arquivo: MSG_ANTROPO.passaDe15Mb } });
    // corpo de 16 MB em pedaços, sem content-length: a leitura limitada para no limite
    const pedaco = new Uint8Array(MB);
    let enviados = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (enviados++ >= 16) c.close();
        else c.enqueue(pedaco);
      },
    });
    const r = await POST(
      new Request(url(p.id, av), { method: 'POST', body, duplex: 'half', headers: { cookie: N.cookie, origin: ORIGEM, 'content-type': 'multipart/form-data; boundary=x' } } as RequestInit),
      { params: Promise.resolve({ id: p.id, avaliacaoId: av }) },
    );
    expect(r.status).toBe(413);
    expect(await r.json()).toEqual({ erros: { arquivo: MSG_ANTROPO.passaDe15Mb } });
    expect(enviados).toBeLessThanOrEqual(17);
    expect(await linhas(N.ctx, p.id)).toEqual([]);
  });

  it('503 com 2 conversões presas, depois de esperar; com uma vaga livre, entra', { timeout: 30_000 }, async () => {
    const { N, p, av } = await cenario();
    const a = await conversoesDaAvaliacao.entrar(0);
    const b = await conversoesDaAvaliacao.entrar(0);
    expect(a && b).toBeTruthy();
    try {
      const inicio = Date.now();
      const r = await enviar(p.id, av, { tipo: 'anexo', arquivo: pdf() }, { cookie: N.cookie });
      expect(r.status).toBe(503);
      expect(Date.now() - inicio).toBeGreaterThanOrEqual(9_900);
      expect(await r.json()).toEqual({ erros: { geral: MSG_ANTROPO.arquivos.muitosEnvios } });
      a!();
      expect((await enviar(p.id, av, { tipo: 'anexo', arquivo: pdf() }, { cookie: N.cookie })).status).toBe(200);
    } finally {
      a!();
      b!();
    }
    expect(await linhas(N.ctx, p.id)).toHaveLength(1);
  });

  it('403 de outra origem; 401 sem sessão; 403 com a sessão do paciente; 404 com a avaliação de outro paciente, sem gravar nem ler', async () => {
    const { N, p, av } = await cenario();
    expect((await enviar(p.id, av, { tipo: 'anexo', arquivo: pdf() }, { cookie: N.cookie, origin: 'https://evil.example' })).status).toBe(403);
    expect((await enviar(p.id, av, { tipo: 'anexo', arquivo: pdf() })).status).toBe(401);
    const T = await novoTenant(db);
    const { email } = await pacienteComConta(db, T);
    expect((await enviar(p.id, av, { tipo: 'anexo', arquivo: pdf() }, { cookie: await entrar(auth, email) })).status).toBe(403);
    const outro = await novoPaciente(db, N.ctx);
    const r = await enviar(outro.id, av, { tipo: 'anexo', arquivo: pdf() }, { cookie: N.cookie });
    expect(r.status).toBe(404);
    expect((await enviar(p.id, 'nao-e-uuid', { tipo: 'anexo', arquivo: pdf() }, { cookie: N.cookie })).status).toBe(404);
    expect(await linhas(N.ctx, outro.id)).toEqual([]);
    expect(await linhas(N.ctx, p.id)).toEqual([]);
  });

  it('paciente bloqueado → 409 com a mensagem do bloqueio; cota esgotada → 507 com a mensagem do RN-18', async () => {
    const { N, p, av } = await cenario();
    await db.update(tenants).set({ armazenamentoBytes: COTA_BYTES }).where(eq(tenants.id, N.tenantId));
    const cheio = await enviar(p.id, av, { tipo: 'anexo', arquivo: pdf() }, { cookie: N.cookie });
    expect(cheio.status).toBe(507);
    expect(await cheio.json()).toEqual({ erros: { arquivo: MSG_COTA_ESGOTADA } });
    const { patients } = await import('@/db/schema');
    await withTenant(N.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, p.id)), db);
    const b = await enviar(p.id, av, { tipo: 'anexo', arquivo: pdf() }, { cookie: N.cookie });
    expect(b.status).toBe(409);
    expect((await b.json()).erros.geral).toMatch(/^Paciente bloqueado/);
    expect(await linhas(N.ctx, p.id)).toEqual([]);
  });
});
