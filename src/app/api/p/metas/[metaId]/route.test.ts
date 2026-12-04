import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { asc, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../../../../test/db';
import { metaNoBanco } from '../../../../../../test/metas';
import { novoTenant } from '../../../../../../test/pacientes';
import { pacienteComConta } from '../../../../../../test/portal';
import { entrar } from '../../../../../../test/sessao';
import { recusaDoPortal } from '@/app/p/recusa-api';
import { closeDb, getDb } from '@/db/client';
import { metasRegistros } from '@/db/schema';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { encerrarMeta } from '@/modules/metas/equipe';
import { MSG_METAS } from '@/modules/metas/constantes';
import { POST } from './route';

vi.mock('server-only', () => ({}));

/** Plano 27, Tarefa 8 (US-529, RN-547, RNF-524): o registro do dia pela rota de API do portal. */
const db = getDb();
const auth = getAuth();
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await owner.pool.end();
});
const M = MSG_METAS.portal;

const chamar = (metaId: string, o: { cookie?: string; origem?: string; corpo?: unknown; bruto?: string } = {}) =>
  POST(
    new Request(`http://localhost:3000/api/p/metas/${metaId}`, {
      method: 'POST',
      body: o.bruto ?? JSON.stringify(o.corpo ?? { quando: 'hoje', cumprida: true }),
      headers: { 'content-type': 'application/json', origin: o.origem ?? 'http://localhost:3000', ...(o.cookie ? { cookie: o.cookie } : {}) },
    }),
    { params: Promise.resolve({ metaId }) },
  );
const registros = (metaId: string) => owner.db.select({ dia: metasRegistros.dia, cumprida: metasRegistros.cumprida }).from(metasRegistros).where(eq(metasRegistros.metaId, metaId)).orderBy(asc(metasRegistros.dia));
const hojeDoBanco = async (tenantId: string) =>
  String((await owner.db.execute<{ d: string }>(sql`select app_dia_no_fuso(now(), fuso)::text as d from tenants where id = ${tenantId}`)).rows[0].d);

async function logado() {
  const T = await novoTenant(db);
  const { paciente, email } = await pacienteComConta(db, T);
  const hoje = await hojeDoBanco(T.tenantId);
  const metaId = await metaNoBanco(owner.db, T, paciente.id, { inicio: hoje, titulo: 'MARCADOR-TITULO-ROTA' });
  return { T, paciente, metaId, cookie: await entrar(auth, email) };
}

describe('POST /api/p/metas/[metaId] (US-529)', () => {
  it('sem sessão → 401 que recusaDoPortal entende; outra origem → 403; nada gravado', async () => {
    const A = await logado();
    const sem = await chamar(A.metaId);
    expect(sem.status).toBe(401);
    expect(recusaDoPortal(401, await sem.json(), '/p/inicio')?.entrar).toContain('/entrar');
    const outra = await chamar(A.metaId, { cookie: A.cookie, origem: 'https://evil.example' });
    expect(outra.status).toBe(403);
    expect(recusaDoPortal(403, await outra.json(), '/p/inicio')).toBeNull(); // a tela mostra a falha, não "Acesso negado"
    expect(await registros(A.metaId)).toEqual([]);
  });

  it('200 `{ ok: true }` (só essa chave, no-store); o dia sai do banco — um `dia` no corpo não vale; troca do valor', async () => {
    const A = await logado();
    const ok = await chamar(A.metaId, { cookie: A.cookie, corpo: { quando: 'hoje', cumprida: true, dia: '2020-01-01' } });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(await ok.json()).toEqual({ ok: true });
    expect((await chamar(A.metaId, { cookie: A.cookie, corpo: { quando: 'hoje', cumprida: false } })).status).toBe(200);
    expect(await registros(A.metaId)).toEqual([{ dia: await hojeDoBanco(A.T.tenantId), cumprida: false }]);
  });

  it('pedido inválido (quando, cumprida, JSON, corpo grande) → 400 com a falha da §6.2; nada gravado', async () => {
    const A = await logado();
    for (const corpo of [{ quando: 'anteontem', cumprida: true }, { quando: '2026-11-20', cumprida: true }, { quando: 'hoje', cumprida: 'sim' }, {}, []]) {
      const r = await chamar(A.metaId, { cookie: A.cookie, corpo });
      expect(r.status, JSON.stringify(corpo)).toBe(400);
      expect(await r.json()).toEqual({ erro: M.falha });
    }
    expect((await chamar(A.metaId, { cookie: A.cookie, bruto: '{quando' })).status).toBe(400);
    expect((await chamar(A.metaId, { cookie: A.cookie, bruto: JSON.stringify({ quando: 'hoje', cumprida: true, x: 'y'.repeat(2000) }) })).status).toBe(400);
    expect(await registros(A.metaId)).toEqual([]);
  });

  it('T8d: o `hoje` da tela diferente do dia do banco → 409 com o motivo `dia_virou` e "O dia virou. Confira as metas de hoje."; nada gravado; igual → 200', async () => {
    const A = await logado();
    const hoje = await hojeDoBanco(A.T.tenantId);
    const r = await chamar(A.metaId, { cookie: A.cookie, corpo: { quando: 'ontem', cumprida: false, hoje: '2020-01-01' } });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ erro: M.diaVirou, motivo: 'dia_virou' });
    expect(M.diaVirou).toBe('O dia virou. Confira as metas de hoje.');
    expect(await registros(A.metaId)).toEqual([]);
    expect((await chamar(A.metaId, { cookie: A.cookie, corpo: { quando: 'hoje', cumprida: true, hoje: 'ontem' } })).status).toBe(400);
    expect((await chamar(A.metaId, { cookie: A.cookie, corpo: { quando: 'hoje', cumprida: true, hoje } })).status).toBe(200);
    expect(await registros(A.metaId)).toEqual([{ dia: hoje, cumprida: true }]);
  });

  it('meta encerrada pela nutricionista (tela antiga) → 409 "Esta meta não está mais ativa."; de outro paciente → 404; nunca o título', async () => {
    const A = await logado();
    await encerrarMeta(A.T.ctx, A.paciente.id, A.metaId, 'encerrada', { db });
    const r = await chamar(A.metaId, { cookie: A.cookie });
    expect(r.status).toBe(409);
    const corpo = await r.json();
    expect(corpo).toEqual({ erro: M.naoAtiva });
    expect(JSON.stringify(corpo)).not.toContain('MARCADOR');
    const B = await logado();
    const deOutro = await chamar(B.metaId, { cookie: A.cookie });
    expect(deOutro.status).toBe(404);
    expect(await deOutro.json()).toEqual({ erro: M.naoAtiva });
    expect((await chamar('nao-e-uuid', { cookie: A.cookie })).status).toBe(404);
    expect(await registros(B.metaId)).toEqual([]);
  });
});
