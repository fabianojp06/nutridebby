import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { getAuth } from '@/lib/auth';
import { logger } from '@/lib/logger';
import { MSG_DPA_PENDENTE } from '@/lib/tenant-session';
import { tenants } from '@/db/schema';
import { MSG_BUSCA } from '@/modules/busca/textos';
import { recepcaoComLogin } from '../../../../../test/equipe';
import { novoConteudo } from '../../../../../test/conteudos';
import { nutriComDpa } from '../../../../../test/nutri';
import { novoPaciente } from '../../../../../test/pacientes';
import { criarEEntrar } from '../../../../../test/sessao';
import { GET } from './route';

vi.mock('server-only', () => ({})); // requireApiNutri (src/lib/tenant-session.ts)

/** Erro forçado (R-567): a busca lança um erro cuja mensagem cita o termo, como faria um erro de banco sem saneamento. */
const falha = vi.hoisted(() => ({ ligada: false }));
vi.mock('@/modules/busca/busca', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/busca/busca')>();
  return {
    ...real,
    buscar: async (...a: Parameters<typeof real.buscar>) => {
      if (falha.ligada) throw Object.assign(new Error(`Failed query: select … params: %${a[1]}%`), { code: 'XX000' });
      return real.buscar(...a);
    },
  };
});

const db = getDb();
const auth = getAuth();
afterAll(() => closeDb());

const pedir = (q: string | null, cookie?: string) =>
  GET(new Request(`http://localhost:3000/api/painel/busca${q === null ? '' : `?q=${encodeURIComponent(q)}`}`, { headers: cookie ? { cookie } : {} }));

/** Tudo o que o handler mandar ao logger (pino) e ao console, em texto. */
let capturado: string[] = [];
beforeEach(() => {
  capturado = [];
  falha.ligada = false;
  const guardar = (...args: unknown[]) => {
    capturado.push(args.map((x) => (x instanceof Error ? `${x.name} ${x.message} ${String(x.stack)}` : JSON.stringify(x))).join(' '));
  };
  for (const nivel of ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const) vi.spyOn(logger, nivel).mockImplementation(guardar as never);
  for (const nivel of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, nivel).mockImplementation(guardar);
});
afterEach(() => vi.restoreAllMocks());

describe('GET /api/painel/busca (RN-592, RN-595)', () => {
  it('401 sem sessão; 403 para a sessão do admin (papel sem acesso ao painel)', async () => {
    const r = await pedir('ana');
    expect(r.status).toBe(401);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const admin = await criarEEntrar(db, auth, { appRole: 'admin', twoFactorEnabled: true });
    const negado = await pedir('ana', admin.cookie);
    expect(negado.status).toBe(403);
    expect(await negado.json()).toEqual({ erro: 'Acesso negado' });
  });

  it('200 com grupos vazios para termo curto ou ausente; no-store', async () => {
    const A = await nutriComDpa(db, auth);
    for (const q of [null, '', 'a', '  b ']) {
      const r = await pedir(q, A.cookie);
      expect([q, r.status]).toEqual([q, 200]);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(await r.json()).toEqual({ pacientes: [], telas: [], conteudos: [], modelos: [] });
    }
  });

  it('chaves fechadas: { pacientes, telas, conteudos, modelos }, cada item só { id?, rotulo, detalhe, href }; o termo não vai ao log', async () => {
    const A = await nutriComDpa(db, auth);
    await novoPaciente(db, A.ctx, { nome: 'Zuleika Prado', email: 'zuleika@ex.com', telefoneE164: '+5511912345678' });
    const r = await pedir('Zuleika', A.cookie);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('content-type')).toMatch(/application\/json/);
    const corpo = (await r.json()) as Record<string, Record<string, unknown>[]>;
    expect(Object.keys(corpo).sort()).toEqual(['conteudos', 'modelos', 'pacientes', 'telas']);
    expect(corpo.pacientes).toHaveLength(1);
    for (const item of Object.values(corpo).flat()) {
      expect(Object.keys(item).filter((k) => !['id', 'rotulo', 'detalhe', 'href'].includes(k))).toEqual([]);
      expect(Object.keys(item)).toEqual(expect.arrayContaining(['rotulo', 'detalhe', 'href']));
    }
    expect(JSON.stringify(corpo)).not.toMatch(/zuleika@|912345678|1991/);
    // telas também: "logo" acha "Perfil e marca" (o item da tela não tem id)
    const telas = (await (await pedir('logo', A.cookie)).json()) as { telas: Record<string, unknown>[] };
    expect(Object.keys(telas.telas[0]).sort()).toEqual(['detalhe', 'href', 'rotulo']);
    expect(capturado.join('\n')).not.toMatch(/zuleika|logo/i);
  });

  it('erro forçado: 500 com o texto da spec, no-store, e o log leva só o nome do erro — nunca o termo (R-567)', async () => {
    const A = await nutriComDpa(db, auth);
    falha.ligada = true;
    const r = await pedir('Zuleika Prado', A.cookie);
    expect(r.status).toBe(500);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const texto = await r.text();
    expect(JSON.parse(texto)).toEqual({ erro: MSG_BUSCA.erro });
    expect(texto).not.toMatch(/zuleika|prado/i);
    const log = capturado.join('\n');
    expect(log).toMatch(/Error/); // o registro da falha existe (controle positivo da captura)
    expect(log).not.toMatch(/zuleika|prado|Failed query|params/i);
  });

  it('T10b: a recepção ativa recebe 200 só com "pacientes" (link do cadastro) e "telas"; conteúdos e modelos vazios; o Financeiro só com a permissão', async () => {
    const A = await nutriComDpa(db, auth);
    const p = await novoPaciente(db, A.ctx, { nome: 'Zuleika Prado', email: 'zuleika@ex.com' });
    await novoConteudo(db, A as unknown as Parameters<typeof novoConteudo>[1], { titulo: 'Zuleika e o café' });
    const sem = await recepcaoComLogin(db, auth, A.tenantId, { nutriId: A.ctx.actorUserId });
    const r = await pedir('Zuleika', sem.cookie);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const corpo = (await r.json()) as Record<string, Record<string, unknown>[]>;
    expect(Object.keys(corpo).sort()).toEqual(['conteudos', 'modelos', 'pacientes', 'telas']);
    expect(corpo.pacientes).toEqual([{ id: p.id, rotulo: 'Zuleika Prado', detalhe: '', href: `/painel/cadastro/${p.id}` }]);
    expect(corpo.conteudos).toEqual([]);
    expect(corpo.modelos).toEqual([]);
    const hrefs = async (q: string, cookie: string) => ((await (await pedir(q, cookie)).json()) as { telas: { href: string }[] }).telas.map((t) => t.href);
    expect(await hrefs('agenda', sem.cookie)).toContain('/painel/agenda');
    expect(await hrefs('site', sem.cookie)).toEqual([]);
    expect(await hrefs('caixa', sem.cookie)).toEqual([]);
    const com = await recepcaoComLogin(db, auth, A.tenantId, { financeiro: true, nutriId: A.ctx.actorUserId });
    expect(await hrefs('caixa', com.cookie)).toContain('/painel/financeiro');
    expect(capturado.join('\n')).not.toMatch(/zuleika/i);
  });

  it('T10b: a recepção desativada recebe 403 (e a sem sessão, 401)', async () => {
    const A = await nutriComDpa(db, auth);
    const desativada = await recepcaoComLogin(db, auth, A.tenantId, { nutriId: A.ctx.actorUserId, desativada: true });
    const r = await pedir('ana', desativada.cookie);
    expect(r.status).toBe(403);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
  it('a recepção ativa de um consultório sem o contrato (DPA) aceito recebe 403 com o texto do contrato, sem dado (requireApiEquipe)', async () => {
    const [t] = await db.insert(tenants).values({ slug: `sd-${Math.random().toString(36).slice(2, 10)}`, nomeExibicao: 'Sem DPA' }).returning();
    const nutri = await criarEEntrar(db, auth, { appRole: 'nutri', tenantId: t.id });
    const rec = await recepcaoComLogin(db, auth, t.id, { nutriId: nutri.id });
    const r = await pedir('ana', rec.cookie);
    expect(r.status).toBe(403);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(JSON.stringify(await r.json())).toContain(MSG_DPA_PENDENTE);
  });
});
