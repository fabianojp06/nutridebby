import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { iaTarefas, storedFiles, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getAuth } from '@/lib/auth';
import { stopBoss } from '@/jobs/boss';
import { IA_TESTE, autorizacaoNoBanco, iaPronta, pdfDeTeste } from '../../../../../../../../test/ia';
import { comLeituraBiaDesligada, comLeituraBiaLiberada } from '../../../../../../../../test/liberar-bia';
import { nutriComDpa } from '../../../../../../../../test/nutri';
import { novoPaciente, novoTenant } from '../../../../../../../../test/pacientes';
import { pacienteComConta } from '../../../../../../../../test/portal';
import { entrar } from '../../../../../../../../test/sessao';
import { MSG_IA } from '@/modules/ia/constantes';
import { AUTORIZACAO_IA_USOS_1_2 } from '@/modules/ia/textos-legais';
import { MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import { conversoesDaAvaliacao } from '@/modules/pacientes/avaliacao-arquivos';
import { COTA_BYTES } from '@/modules/plataforma/armazenamento';
import { POST } from './route';
import { definirAssinaturaDeTeste } from '../../../../../../../../test/planos';
import { TEXTO_FORA_DO_PLANO_API } from '@/modules/planos/catalogo';

// Plano 21B (T6, US-640, RN-641 a RN-643, I-2): o transporte do upload do relatório da balança — origem, sessão, 15 MB pelo
// cabeçalho e pela leitura, o semáforo de 2 conversões, os códigos de cada erro e nenhum nome original gravado.
vi.mock('server-only', () => ({}));
vi.mock('@/modules/ia/modo', async (original) => ({ ...(await original<typeof import('@/modules/ia/modo')>()), configIA: () => IA_TESTE }));
const db = getDb();
const auth = getAuth();
afterAll(async () => {
  await stopBoss();
  await closeDb();
});
const MB = 1024 * 1024;
const ORIGEM = 'http://localhost:3000';

async function cenario(o: { autorizar?: boolean } = {}) {
  const N = await nutriComDpa(db, auth);
  await iaPronta(db, N.tenantId, { aditivo: '1.3' });
  const p = await novoPaciente(db, N.ctx, { dataNascimento: '1990-01-01' });
  if (o.autorizar !== false) await autorizacaoNoBanco(db, N.tenantId, p.id, { versao: '1.2', usos: [...AUTORIZACAO_IA_USOS_1_2] });
  return { N, p };
}
const url = (id: string) => `${ORIGEM}/api/painel/pacientes/${id}/avaliacoes/importacoes`;
function enviar(id: string, campos: Record<string, string | Blob | File>, o: { cookie?: string; origin?: string; headers?: Record<string, string>; liberada?: boolean } = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  const chamada = () => POST(new Request(url(id), { method: 'POST', body: f, headers: { ...(o.cookie ? { cookie: o.cookie } : {}), origin: o.origin ?? ORIGEM, ...o.headers } }), { params: Promise.resolve({ id }) });
  return o.liberada === false ? comLeituraBiaDesligada(chamada) : comLeituraBiaLiberada(chamada);
}
const pdf = async (paginas = 1) => new Blob([new Uint8Array(await pdfDeTeste({ paginas }))], { type: 'application/pdf' });
const jpeg = async () => new Blob([new Uint8Array(await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699' } }).jpeg().toBuffer())], { type: 'image/jpeg' });
const tarefas = (ctx: Parameters<typeof withTenant>[0]) => withTenant(ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.tipo, 'leitura_bioimpedancia')), db);
const arquivos = (ctx: Parameters<typeof withTenant>[0]) => withTenant(ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.tipo, 'avaliacao_laudo')), db);

describe('POST /api/painel/pacientes/[id]/avaliacoes/importacoes', () => {
  it('PDF → 200 com o id da tarefa, no-store; JPEG grande é convertido (2.000 px); o nome original não fica em lugar nenhum', async () => {
    const { N, p } = await cenario();
    const NOME = 'ANA-SOUZA-MARCADOR-balanca';
    const r = await enviar(p.id, { arquivo: new File([await pdf()], `${NOME}.pdf`, { type: 'application/pdf' }) }, { cookie: N.cookie });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const j = (await r.json()) as { ok: boolean; tarefaId: string };
    expect(j).toEqual({ ok: true, tarefaId: expect.any(String) });
    const ts = await tarefas(N.ctx);
    expect(ts).toHaveLength(1);
    expect(JSON.stringify([ts, await arquivos(N.ctx)])).not.toContain('MARCADOR');
    const M = await cenario();
    const img = await enviar(M.p.id, { arquivo: new File([await jpeg()], 'x.jpg') }, { cookie: M.N.cookie });
    expect(img.status).toBe(200);
    const [a] = await arquivos(M.N.ctx);
    expect(a.mime).toBe('image/jpeg');
    expect(a.bytes).toBeLessThan(8 * MB);
  });
  it('DOCX → 415 tipoInvalido; sem arquivo → 400; arquivo vazio → 400', async () => {
    const { N, p } = await cenario();
    const docx = await enviar(p.id, { arquivo: new Blob([Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100)])]) }, { cookie: N.cookie });
    expect(docx.status).toBe(415);
    expect(await docx.json()).toEqual({ erros: { geral: MSG_LEITURA_BIA.tipoInvalido } });
    const sem = await enviar(p.id, {}, { cookie: N.cookie });
    expect(sem.status).toBe(400);
    expect(await sem.json()).toEqual({ erros: { geral: MSG_LEITURA_BIA.semArquivo } });
    expect(await tarefas(N.ctx)).toEqual([]);
  });
  it('409 com o relatório já pendente, sem autorização do uso novo e com a função desligada; 507 com o espaço esgotado', async () => {
    const { N, p } = await cenario();
    expect((await enviar(p.id, { arquivo: await pdf() }, { cookie: N.cookie })).status).toBe(200);
    const dois = await enviar(p.id, { arquivo: await pdf() }, { cookie: N.cookie });
    expect(dois.status).toBe(409);
    expect(await dois.json()).toEqual({ erros: { geral: MSG_LEITURA_BIA.jaPendente } });
    const S = await cenario({ autorizar: false });
    const sem = await enviar(S.p.id, { arquivo: await pdf() }, { cookie: S.N.cookie });
    expect(sem.status).toBe(409);
    expect(await sem.json()).toEqual({ erros: { geral: MSG_IA.semAutorizacao } });
    const D = await cenario();
    const off = await enviar(D.p.id, { arquivo: await pdf() }, { cookie: D.N.cookie, liberada: false });
    expect(off.status).toBe(409);
    expect(await off.json()).toEqual({ erros: { geral: MSG_IA.indisponivel } });
    const E = await cenario();
    await db.update(tenants).set({ armazenamentoBytes: COTA_BYTES }).where(eq(tenants.id, E.N.tenantId));
    expect((await enviar(E.p.id, { arquivo: await pdf() }, { cookie: E.N.cookie })).status).toBe(507);
    for (const x of [S, D, E]) expect(await arquivos(x.N.ctx)).toEqual([]);
  });
  it('429 com o limite de pedidos do consultório', async () => {
    const { N, p } = await cenario();
    const { relatorioPendente } = await import('../../../../../../../../test/bia');
    for (let i = 0; i < 2; i++) await relatorioPendente(db, N.ctx, (await novoPaciente(db, N.ctx)).id, { status: 'na_fila' });
    expect((await enviar(p.id, { arquivo: await pdf() }, { cookie: N.cookie })).status).toBe(429);
  });
  it('413 pelo content-length (antes de ler) e pelo corpo sem content-length honesto', async () => {
    const { N, p } = await cenario();
    const grande = await enviar(p.id, { arquivo: await pdf() }, { cookie: N.cookie, headers: { 'content-length': String(15 * MB + 64 * 1024 + 1) } });
    expect(grande.status).toBe(413);
    const pedaco = new Uint8Array(MB);
    let enviados = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (enviados++ >= 16) c.close();
        else c.enqueue(pedaco);
      },
    });
    const r = await comLeituraBiaLiberada(() =>
      POST(new Request(url(p.id), { method: 'POST', body, duplex: 'half', headers: { cookie: N.cookie, origin: ORIGEM, 'content-type': 'multipart/form-data; boundary=x' } } as RequestInit), { params: Promise.resolve({ id: p.id }) }),
    );
    expect(r.status).toBe(413);
    expect(enviados).toBeLessThanOrEqual(17);
    expect(await tarefas(N.ctx)).toEqual([]);
  });
  it('503 com as 2 vagas de conversão presas, depois de esperar; com uma livre, entra', { timeout: 30_000 }, async () => {
    const { N, p } = await cenario();
    const a = await conversoesDaAvaliacao.entrar(0);
    const b = await conversoesDaAvaliacao.entrar(0);
    expect(a && b).toBeTruthy();
    try {
      const inicio = Date.now();
      const r = await enviar(p.id, { arquivo: await pdf() }, { cookie: N.cookie });
      expect(r.status).toBe(503);
      expect(Date.now() - inicio).toBeGreaterThanOrEqual(9_900);
      expect(await r.json()).toEqual({ erros: { geral: MSG_LEITURA_BIA.muitosEnvios } });
      a!();
      expect((await enviar(p.id, { arquivo: await pdf() }, { cookie: N.cookie })).status).toBe(200);
    } finally {
      a!();
      b!();
    }
  });
  it('403 de outra origem; 401 sem sessão; 403 com a sessão do paciente; 404 com o paciente de outro consultório e id fora do formato', async () => {
    const { N, p } = await cenario();
    expect((await enviar(p.id, { arquivo: await pdf() }, { cookie: N.cookie, origin: 'https://evil.example' })).status).toBe(403);
    expect((await enviar(p.id, { arquivo: await pdf() })).status).toBe(401);
    const T = await novoTenant(db);
    const { email } = await pacienteComConta(db, T);
    expect((await enviar(p.id, { arquivo: await pdf() }, { cookie: await entrar(auth, email) })).status).toBe(403);
    const O = await cenario();
    expect((await enviar(O.p.id, { arquivo: await pdf() }, { cookie: N.cookie })).status).toBe(404);
    expect((await enviar('nao-e-id', { arquivo: await pdf() }, { cookie: N.cookie })).status).toBe(404);
    expect(await tarefas(N.ctx)).toEqual([]);
  });

  it('fora do plano (Consultório): 403 no formato que a tela lê ({ erros: { geral } }), sem tarefa', async () => {
    const { N, p } = await cenario();
    await definirAssinaturaDeTeste(db, N.tenantId, 'ativa', 'consultorio');
    const r = await enviar(p.id, { arquivo: await pdf() }, { cookie: N.cookie });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ erros: { geral: TEXTO_FORA_DO_PLANO_API } });
    expect(await tarefas(N.ctx)).toEqual([]);
  });
});
