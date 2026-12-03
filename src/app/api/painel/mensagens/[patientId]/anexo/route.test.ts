import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { MSG_MENSAGENS } from '@/modules/mensagens/constantes';
import { pausarConversa } from '@/modules/mensagens/conversa';
import { makeDb } from '../../../../../../../test/db';
import { naSessao, pacienteDoChat } from '../../../../../../../test/mensagens';
import { nutriComDpa } from '../../../../../../../test/nutri';
import type { TenantDeTeste } from '../../../../../../../test/pacientes';
import { POST } from './route';

// Plano 25, T8a (RN-454; §4.1, §6.2 v0.3): o upload do anexo da nutricionista. Com JS (`js=1`), JSON `{ ok, id }`/`{ erro }`;
// sem JS, sempre 303 de volta à conversa (com `?erro=<código>` fechado), nunca JSON nem página crua. Sem anexo, o mesmo
// formulário manda só o texto (o "Enviar" sem JS usa esta rota).
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
});

const E = MSG_MENSAGENS.erros;
const PDF = () => new Blob([Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(512, 7)])], { type: 'application/pdf' });
const SVG = () => new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: 'application/pdf' });

async function consultorio() {
  const A = await nutriComDpa(db, auth);
  await owner.pool.query("update tenants set nome_profissional = 'Débora Nutricionista', crn = 'CRN-4 12345' where id = $1", [A.tenantId]);
  const T: TenantDeTeste = { tenantId: A.tenantId, nutriId: A.ctx.actorUserId, ctx: A.ctx, tenant: { fuso: 'America/Sao_Paulo', nomeExibicao: 'PA' } };
  return { A, T, c: await pacienteDoChat(db, T) };
}
function enviar(patientId: string, campos: Record<string, string | [Blob, string]>, o: { cookie?: string; headers?: Record<string, string>; jsNaUrl?: boolean } = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) {
    if (typeof v === 'string') f.set(k, v);
    else f.set(k, v[0], v[1]);
  }
  return POST(
    new Request(`http://localhost:3000/api/painel/mensagens/${patientId}/anexo${o.jsNaUrl ? '?js=1' : ''}`, {
      method: 'POST',
      body: f,
      headers: { ...(o.cookie ? { cookie: o.cookie } : {}), origin: 'http://localhost:3000', ...o.headers },
    }),
    { params: Promise.resolve({ patientId }) },
  );
}
const mensagens = async (T: TenantDeTeste, p: string) =>
  (await naSessao(db, T.ctx, sql`select texto, anexo_status, anexo_tipo, anexo_nome from chat_mensagens where patient_id = ${p} order by criada_em, id`)) as Record<string, unknown>[];

describe('POST /api/painel/mensagens/[patientId]/anexo (RN-454)', () => {
  it('com JS: PDF com texto → 200 { ok, id }, sem cache; a mensagem fica pronta com o nome sem a pasta', async () => {
    const { A, T, c } = await consultorio();
    const r = await enviar(c.p, { js: '1', texto: 'Segue o laudo.', arquivo: [PDF(), 'C:\\fotos\\a.pdf'] }, { cookie: A.cookie });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ ok: true, id: expect.any(String) });
    expect(await mensagens(T, c.p)).toEqual([{ texto: 'Segue o laudo.', anexo_status: 'pronto', anexo_tipo: 'pdf', anexo_nome: 'a.pdf' }]);
  });

  it('com JS: SVG pelo conteúdo → 415 { erro } com o texto da §6.2; conversa pausada → 409; nada gravado', async () => {
    const { A, T, c } = await consultorio();
    const r = await enviar(c.p, { js: '1', arquivo: [SVG(), 'laudo.pdf'] }, { cookie: A.cookie });
    expect(r.status).toBe(415);
    expect(await r.json()).toEqual({ erro: E.formato });
    await pausarConversa(T.ctx, c.p, db);
    const p = await enviar(c.p, { js: '1', arquivo: [PDF(), 'a.pdf'] }, { cookie: A.cookie });
    expect([p.status, await p.json()]).toEqual([409, { erro: E.conversaFechada }]);
    expect(await mensagens(T, c.p)).toEqual([]);
  });

  it('sem JS: 303 de volta à conversa — sem erro, a conversa; com erro, `?erro=<código>`; corpo acima do limite → `?erro=tamanho`', async () => {
    const { A, T, c } = await consultorio();
    const conversa = `/painel/mensagens/${c.p}`;
    const ok = await enviar(c.p, { texto: 'Com o laudo', arquivo: [PDF(), 'a.pdf'] }, { cookie: A.cookie });
    expect([ok.status, ok.headers.get('location')]).toEqual([303, conversa]);
    const svg = await enviar(c.p, { arquivo: [SVG(), 'a.pdf'] }, { cookie: A.cookie });
    expect([svg.status, svg.headers.get('location')]).toEqual([303, `${conversa}?erro=formato`]);
    const grande = await enviar(c.p, { arquivo: [PDF(), 'a.pdf'] }, { cookie: A.cookie, headers: { 'content-length': String(20 * 1024 * 1024) } });
    expect([grande.status, grande.headers.get('location')]).toEqual([303, `${conversa}?erro=tamanho`]);
    expect(await mensagens(T, c.p)).toEqual([{ texto: 'Com o laudo', anexo_status: 'pronto', anexo_tipo: 'pdf', anexo_nome: 'a.pdf' }]);
  });

  it('sem JS e sem anexo: o texto vai pela mesma rota (303 à conversa); vazio → `?erro=vazio`; sem carimbo → `?erro=carimbo`', async () => {
    const { A, T, c } = await consultorio();
    const conversa = `/painel/mensagens/${c.p}`;
    const ok = await enviar(c.p, { texto: 'Só texto', arquivo: [new Blob([]), ''] }, { cookie: A.cookie });
    expect([ok.status, ok.headers.get('location')]).toEqual([303, conversa]);
    const vazio = await enviar(c.p, { texto: '  ' }, { cookie: A.cookie });
    expect(vazio.headers.get('location')).toBe(`${conversa}?erro=vazio`);
    await owner.pool.query('update tenants set crn = null where id = $1', [T.tenantId]);
    const semCarimbo = await enviar(c.p, { arquivo: [PDF(), 'a.pdf'] }, { cookie: A.cookie });
    expect(semCarimbo.headers.get('location')).toBe(`${conversa}?erro=carimbo`);
    expect(await mensagens(T, c.p)).toEqual([{ texto: 'Só texto', anexo_status: 'sem_anexo', anexo_tipo: null, anexo_nome: null }]);
  });

  it('paciente de outro consultório → 404 (com JS) ou 303 à conversa (que dá "não encontrado")', async () => {
    const { A } = await consultorio();
    const outro = await consultorio();
    const r = await enviar(outro.c.p, { js: '1', arquivo: [PDF(), 'a.pdf'] }, { cookie: A.cookie });
    expect(r.status).toBe(404);
    const semJs = await enviar(outro.c.p, { arquivo: [PDF(), 'a.pdf'] }, { cookie: A.cookie });
    expect([semJs.status, semJs.headers.get('location')]).toEqual([303, `/painel/mensagens/${outro.c.p}`]);
    expect(await mensagens(outro.T, outro.c.p)).toEqual([]);
  });

  it('/code-review do PR 3 (CR-2): sem sessão — com JS (`?js=1`), o 401 em JSON; sem JS, 303 à conversa (a página leva ao login), nunca JSON cru', async () => {
    const { T, c } = await consultorio();
    const comJs = await enviar(c.p, { js: '1', arquivo: [PDF(), 'a.pdf'] }, { jsNaUrl: true });
    expect([comJs.status, comJs.headers.get('content-type')]).toEqual([401, expect.stringContaining('application/json')]);
    const semJs = await enviar(c.p, { texto: 'Oi', arquivo: [PDF(), 'a.pdf'] });
    expect([semJs.status, semJs.headers.get('location'), semJs.headers.get('cache-control'), await semJs.text()]).toEqual([303, `/painel/mensagens/${c.p}`, 'no-store', '']);
    expect(await mensagens(T, c.p)).toEqual([]);
  });

  it('/code-review do PR 3 (CR-3): o MAX_ENVIOS só vale com arquivo — com 2 envios grandes em andamento, o só de texto (corpo pequeno) é gravado; o com arquivo, `?erro=falha`', async () => {
    const { A, T, c } = await consultorio();
    const conversa = `/painel/mensagens/${c.p}`;
    // dois corpos grandes que não terminam de chegar (seguram as 2 vagas): o `pull` avisa que a rota já começou a ler
    const presos: ReadableStreamDefaultController<Uint8Array>[] = [];
    const lendo: Promise<void>[] = [];
    const emCurso = [0, 1].map(() => {
      let avisar!: () => void;
      lendo.push(new Promise<void>((r) => (avisar = r)));
      const corpo = new ReadableStream<Uint8Array>(
        {
          start: (ctl) => void presos.push(ctl),
          pull: () => {
            avisar();
            return new Promise<void>(() => undefined);
          },
        },
        { highWaterMark: 0 },
      );
      return POST(
        new Request(`http://localhost:3000/api/painel/mensagens/${c.p}/anexo`, {
          method: 'POST',
          body: corpo,
          duplex: 'half',
          headers: { cookie: A.cookie, origin: 'http://localhost:3000', 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(5 * 1024 * 1024) },
        } as RequestInit),
        { params: Promise.resolve({ patientId: c.p }) },
      );
    });
    try {
      await Promise.all(lendo);
      // o "Enviar" sem JS e sem anexo, como o navegador manda (com o Content-Length do multipart e a parte vazia do seletor)
      const f = new FormData();
      f.set('texto', 'Só texto com a fila cheia');
      f.set('arquivo', new Blob([]), '');
      const multipart = new Response(f);
      const corpo = new Uint8Array(await multipart.arrayBuffer());
      const soTexto = await POST(
        new Request(`http://localhost:3000/api/painel/mensagens/${c.p}/anexo`, {
          method: 'POST',
          body: corpo,
          headers: { cookie: A.cookie, origin: 'http://localhost:3000', 'content-type': multipart.headers.get('content-type')!, 'content-length': String(corpo.length) },
        }),
        { params: Promise.resolve({ patientId: c.p }) },
      );
      expect([soTexto.status, soTexto.headers.get('location')]).toEqual([303, conversa]);
      // com arquivo, a fila cheia continua valendo
      const comArquivo = await enviar(c.p, { texto: 'Com laudo', arquivo: [PDF(), 'a.pdf'] }, { cookie: A.cookie });
      expect(comArquivo.headers.get('location')).toBe(`${conversa}?erro=falha`);
      expect(await mensagens(T, c.p)).toEqual([{ texto: 'Só texto com a fila cheia', anexo_status: 'sem_anexo', anexo_tipo: null, anexo_nome: null }]);
    } finally {
      for (const ctl of presos) ctl.error(new Error('fim do teste'));
      await Promise.all(emCurso);
    }
  });

  it('confere a origem antes da sessão e o tamanho antes de ler o corpo; o erro inesperado vai ao log só com códigos e ids (RN-470)', () => {
    const s = readFileSync('src/app/api/painel/mensagens/[patientId]/anexo/route.ts', 'utf8');
    expect(s.indexOf('mesmaOrigem(req)')).toBeGreaterThan(-1);
    expect(s.indexOf('mesmaOrigem(req)')).toBeLessThan(s.indexOf('requireApiNutri(req)'));
    expect(s).toMatch(/LIMITE_CORPO/);
  });
});
