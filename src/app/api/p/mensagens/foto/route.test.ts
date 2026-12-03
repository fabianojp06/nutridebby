import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { MSG_PORTAL_MENSAGENS } from '@/modules/mensagens/constantes';
import { liberarConversa, pausarConversa } from '@/modules/mensagens/conversa';
import { makeDb } from '../../../../../../test/db';
import { consultorioDoChat, naSessao } from '../../../../../../test/mensagens';
import type { TenantDeTeste } from '../../../../../../test/pacientes';
import { pacienteComConta } from '../../../../../../test/portal';
import { entrar } from '../../../../../../test/sessao';
import { POST } from './route';

// Plano 25, T8b (RN-455; §4.1, §6.2 v0.3): "Enviar foto" no app. Com JS (`js=1`), JSON `{ ok, id, textoFixo }`/`{ erro,
// textoFixo }`; sem JS, sempre 303 de volta à conversa (com `?erro=<código>` fechado do portal), nunca JSON nem página crua.
vi.mock('server-only', () => ({}));
const db = getDb();
const auth = getAuth();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
});

const EP = MSG_PORTAL_MENSAGENS.erros;
const JPEG = () => new Blob([Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)])], { type: 'image/jpeg' });
/** PDF com nome e tipo de foto: o conteúdo manda. */
const PDF = () => new Blob([Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(512, 7)])], { type: 'image/jpeg' });

async function pacienteNoApp() {
  const T = await consultorioDoChat(db, owner.pool);
  const { paciente, email, userId } = await pacienteComConta(db, T);
  if ((await liberarConversa(T.ctx, paciente.id, { forma: 'aceite_escrito', confirmou: true }, db)) !== 'ok') throw new Error('liberar');
  return { T, p: paciente.id, u: userId, cookie: await entrar(auth, email) };
}
function enviar(campos: Record<string, string | [Blob, string]>, o: { cookie?: string; headers?: Record<string, string>; js?: boolean } = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) {
    if (typeof v === 'string') f.set(k, v);
    else f.set(k, v[0], v[1]);
  }
  return POST(
    new Request(`http://localhost:3000/api/p/mensagens/foto${o.js ? '?js=1' : ''}`, {
      method: 'POST',
      body: f,
      headers: { ...(o.cookie ? { cookie: o.cookie } : {}), origin: 'http://localhost:3000', ...o.headers },
    }),
  );
}
const mensagens = async (T: TenantDeTeste, p: string) =>
  (await naSessao(db, T.ctx, sql`select texto, anexo_status, anexo_tipo, anexo_nome from chat_mensagens where patient_id = ${p} order by criada_em, id`)) as Record<string, unknown>[];

describe('POST /api/p/mensagens/foto (RN-455)', () => {
  it('com JS: foto com texto → 200 { ok, id, textoFixo }, sem cache; a mensagem em processamento, sem nome de anexo', async () => {
    const { T, p, cookie } = await pacienteNoApp();
    const r = await enviar({ texto: 'Meu almoço', foto: [JPEG(), 'IMG_1.jpg'] }, { cookie, js: true });
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ ok: true, id: expect.any(String), textoFixo: null });
    expect(await mensagens(T, p)).toEqual([{ texto: 'Meu almoço', anexo_status: 'processando', anexo_tipo: 'imagem', anexo_nome: null }]);
  });

  it('com JS: PDF com nome .jpg → 415 com o texto do portal; conversa pausada com risco no texto → 409 com o socorro da recusa (CH-D77)', async () => {
    const { T, p, cookie } = await pacienteNoApp();
    const pdf = await enviar({ foto: [PDF(), 'exame.jpg'] }, { cookie, js: true });
    expect([pdf.status, await pdf.json()]).toEqual([415, { erro: EP.formato, textoFixo: null }]);
    await pausarConversa(T.ctx, p, db);
    const pausada = await enviar({ texto: 'meu peito dói', foto: [JPEG(), 'a.jpg'] }, { cookie, js: true });
    expect([pausada.status, await pausada.json()]).toEqual([409, { erro: EP.pausadaNoEnvio, textoFixo: 'sintoma_agudo' }]);
    expect(await mensagens(T, p)).toEqual([]);
  });

  it('sem JS: 303 à conversa — foto gravada, sem erro; PDF → `?erro=formato`; corpo acima do limite → `?erro=tamanho`; sem foto e sem texto → `?erro=vazio`; só texto → gravado', async () => {
    const { T, p, cookie } = await pacienteNoApp();
    const ok = await enviar({ foto: [JPEG(), 'a.jpg'] }, { cookie });
    expect([ok.status, ok.headers.get('location')]).toEqual([303, '/p/mensagens']);
    expect((await enviar({ foto: [PDF(), 'a.jpg'] }, { cookie })).headers.get('location')).toBe('/p/mensagens?erro=formato');
    expect((await enviar({ foto: [JPEG(), 'a.jpg'] }, { cookie, headers: { 'content-length': String(20 * 1024 * 1024) } })).headers.get('location')).toBe('/p/mensagens?erro=tamanho');
    expect((await enviar({ texto: '  ', foto: [new Blob([]), ''] }, { cookie })).headers.get('location')).toBe('/p/mensagens?erro=vazio');
    const soTexto = await enviar({ texto: 'Só texto' }, { cookie });
    expect([soTexto.status, soTexto.headers.get('location')]).toEqual([303, '/p/mensagens']);
    expect(await mensagens(T, p)).toEqual([
      { texto: null, anexo_status: 'processando', anexo_tipo: 'imagem', anexo_nome: null },
      { texto: 'Só texto', anexo_status: 'sem_anexo', anexo_tipo: null, anexo_nome: null },
    ]);
  });

  it('CH-D84 (/code-review do PR 3, CR-1): sem JS, recusa com risco no texto → 303 com `?erro=` (sem o código de risco na URL) e o cookie flash `nd-socorro`; sem risco, com JS ou gravada, nenhum cookie', async () => {
    const { T, p, u, cookie } = await pacienteNoApp();
    // 30 na última hora: "muitas" (RN-447)
    for (let i = 0; i < 30; i++)
      await owner.pool.query(`insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, texto, criada_em) values ($1, $2, 'paciente', $3, 'Oi', now() - make_interval(mins => $4))`, [T.tenantId, p, u, i + 1]);
    const comRisco = await enviar({ texto: 'meu peito dói', foto: [JPEG(), 'a.jpg'] }, { cookie });
    expect([comRisco.status, comRisco.headers.get('location')]).toEqual([303, '/p/mensagens?erro=muitas']);
    expect(comRisco.headers.get('location')).not.toMatch(/sintoma|risco|socorro/);
    const flash = comRisco.headers.get('set-cookie') ?? '';
    expect(flash).toMatch(/^nd-socorro=sintoma_agudo;/);
    for (const atributo of [/Path=\/p\/mensagens(;|$)/, /Max-Age=60(;|$)/, /HttpOnly/, /SameSite=Strict/]) expect(flash).toMatch(atributo);
    expect(flash).not.toMatch(/Secure/); // APP_URL do teste é http; Secure só com https (cookieDoSocorro)
    // só texto (sem foto) recusado com risco: o mesmo cookie
    expect((await enviar({ texto: 'eu me mato' }, { cookie })).headers.get('set-cookie')).toMatch(/^nd-socorro=risco_emergencia;/);
    // sem risco no texto: só o `?erro=`
    const semRisco = await enviar({ texto: 'Oi', foto: [JPEG(), 'a.jpg'] }, { cookie });
    expect([semRisco.headers.get('location'), semRisco.headers.get('set-cookie')]).toEqual(['/p/mensagens?erro=muitas', null]);
    // com JS: o `textoFixo` vai no JSON, nunca cookie
    const comJs = await enviar({ texto: 'meu peito dói', foto: [JPEG(), 'a.jpg'] }, { cookie, js: true });
    expect([comJs.status, comJs.headers.get('set-cookie'), (await comJs.json()).textoFixo]).toEqual([429, null, 'sintoma_agudo']);
  });

  it('sem sessão → 401 com JS; sem JS (V5), 303 à conversa (a página leva ao login); a origem é conferida antes da sessão', async () => {
    expect((await enviar({ foto: [JPEG(), 'a.jpg'] }, { js: true })).status).toBe(401);
    const semJs = await enviar({ foto: [JPEG(), 'a.jpg'] });
    expect([semJs.status, semJs.headers.get('location')]).toEqual([303, '/p/mensagens']);
    const s = readFileSync('src/app/api/p/mensagens/foto/route.ts', 'utf8');
    expect(s.indexOf('mesmaOrigem(req)')).toBeLessThan(s.indexOf('requireApiPaciente(req)'));
  });
});
