import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { closeDb, getDb } from '@/db/client';
import { siteProfissional, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getAuth } from '@/lib/auth';
import { registrarAceiteDpa } from '@/modules/plataforma/dpa';
import { TEXTO_FORA_DO_PLANO_API } from '@/modules/planos/catalogo';
import { MSG_SITE } from '@/modules/site/constantes';
import { definirAssinaturaDeTeste } from '../../../../../../test/planos';
import { criarEEntrar } from '../../../../../../test/sessao';
import { DELETE, POST } from './route';

/** Plano 28 (US-561, RN-568): POST/DELETE da foto do site, no molde de /api/painel/marca/logo. */
vi.mock('server-only', () => ({})); // requireApiNutri (src/lib/tenant-session.ts)
// M3 (revisão de banco da T5): a falha ao remover vira o JSON com a mensagem, como no POST
const falha = vi.hoisted(() => ({ remover: false }));
vi.mock('@/modules/site/foto', async (orig) => {
  const m = await orig<typeof import('@/modules/site/foto')>();
  return { ...m, removerFotoDoSite: (...a: Parameters<typeof m.removerFotoDoSite>) => (falha.remover ? Promise.reject(new Error('banco')) : m.removerFotoDoSite(...a)) };
});
const db = getDb();
const auth = getAuth();
afterAll(() => closeDb());
const URL_FOTO = 'http://localhost:3000/api/painel/site/foto';
const enviar = (corpo: Buffer, headers: Record<string, string> = {}) => POST(new Request(URL_FOTO, { method: 'POST', headers, body: new Uint8Array(corpo) }));
const remover = (headers: Record<string, string> = {}) => DELETE(new Request(URL_FOTO, { method: 'DELETE', headers }));
const jpg = () => sharp({ create: { width: 1000, height: 1000, channels: 3, background: '#2E7D32' } }).jpeg().toBuffer();

async function nutriComDpa() {
  const [t] = await db.insert(tenants).values({ slug: `sf-${randomUUID().slice(0, 8)}`, nomeExibicao: 'SF' }).returning();
  const n = await criarEEntrar(db, auth, { appRole: 'nutri', tenantId: t.id });
  await registrarAceiteDpa(db, { userId: n.id, tenantId: t.id, ip: null });
  return { t, cookie: n.cookie, ctx: { tenantId: t.id, role: 'nutri' as const, actorUserId: n.id } };
}
const fotoDo = (ctx: { tenantId: string; role: 'nutri'; actorUserId: string }) =>
  withTenant(ctx, (tx) => tx.select({ f: siteProfissional.fotoPath }).from(siteProfissional).where(eq(siteProfissional.tenantId, ctx.tenantId)), db).then((r) => r[0]?.f ?? null);

describe('POST/DELETE /api/painel/site/foto', () => {
  it('sem sessão 401; admin 403; sem o DPA 403; outra origem 403', async () => {
    expect((await enviar(await jpg())).status).toBe(401);
    expect((await remover()).status).toBe(401);
    const a = await criarEEntrar(db, auth, { appRole: 'admin', twoFactorEnabled: true });
    expect((await enviar(await jpg(), { cookie: a.cookie })).status).toBe(403);
    expect((await remover({ cookie: a.cookie })).status).toBe(403);
    const [t] = await db.insert(tenants).values({ slug: `sf-${randomUUID().slice(0, 8)}`, nomeExibicao: 'SF' }).returning();
    const semDpa = await criarEEntrar(db, auth, { appRole: 'nutri', tenantId: t.id });
    expect((await enviar(await jpg(), { cookie: semDpa.cookie })).status).toBe(403);
    const { cookie } = await nutriComDpa();
    expect((await enviar(await jpg(), { cookie, origin: 'https://evil.example' })).status).toBe(403);
    expect((await remover({ cookie, origin: 'https://evil.example' })).status).toBe(403);
  });

  it('nutricionista envia JPG: a foto vira site_foto do consultório, no-store; DELETE tira', async () => {
    const { t, cookie, ctx } = await nutriComDpa();
    const res = await enviar(await jpg(), { cookie, origin: 'http://localhost:3000' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true });
    expect(await fotoDo(ctx)).toMatch(new RegExp(`^${t.id}/site_foto/.+\\.jpg$`));
    const r = await remover({ cookie, origin: 'http://localhost:3000' });
    expect(r.status).toBe(200);
    expect(await fotoDo(ctx)).toBeNull();
  });

  it('DELETE com falha: 500 com "Não foi possível remover a foto. Tente de novo.", no-store', async () => {
    const { cookie } = await nutriComDpa();
    falha.remover = true;
    try {
      const r = await remover({ cookie, origin: 'http://localhost:3000' });
      expect(r.status).toBe(500);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(await r.json()).toEqual({ erro: MSG_SITE.fotoRemoverFalhou });
    } finally {
      falha.remover = false;
    }
  });

  it('tipo pelo conteúdo: PDF ou HTML com nome de foto → 415 com a mensagem do iPhone; mais de 10 MB → 413', async () => {
    const { cookie, ctx } = await nutriComDpa();
    for (const corpo of [Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500)]), Buffer.from('<html><script>x</script></html>')]) {
      const r = await enviar(corpo, { cookie, 'content-type': 'image/jpeg' });
      expect(r.status).toBe(415);
      expect(await r.json()).toEqual({ erro: MSG_SITE.fotoTipo });
    }
    const grande = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(10 * 1024 * 1024)]);
    const r413 = await enviar(grande, { cookie });
    expect(r413.status).toBe(413);
    expect(await r413.json()).toEqual({ erro: MSG_SITE.fotoGrande });
    expect(await fotoDo(ctx)).toBeNull();
  });
});

describe('POST/DELETE /api/painel/site/foto — conferência do plano (E1-03)', () => {
  it('ativa/essencial: POST 403 com o texto do plano, nada gravado; DELETE continua liberado; isenta passa', async () => {
    const { t, cookie, ctx } = await nutriComDpa();
    expect((await enviar(await jpg(), { cookie, origin: 'http://localhost:3000' })).status).toBe(200); // isenta (padrão)
    await definirAssinaturaDeTeste(db, t.id, 'ativa', 'essencial');
    const antes = await fotoDo(ctx);
    const r = await enviar(await jpg(), { cookie, origin: 'http://localhost:3000' });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ erro: TEXTO_FORA_DO_PLANO_API });
    expect(await fotoDo(ctx)).toBe(antes);
    expect((await remover({ cookie, origin: 'http://localhost:3000' })).status).toBe(200);
    expect(await fotoDo(ctx)).toBeNull();
  });
});
