import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, inject, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';
import { makeDb } from '../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Db } from '@/db/client';
import * as schema from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { MSG_NOTAS, NOTA_PREVIA_MAX, NOTAS_FIXADAS_MAX } from './constantes';
import { abrirNota, atualizarNota, criarNota, excluirNota, fixarNota, listarNotas, NotaError } from './notas';

/**
 * Plano 29, Task 4 (US-602, RN-600, RN-610, TN-D58): as notas do consultório — limites e mensagens, ordem (fixadas, depois
 * a mais recente), o teto de 10 fixadas sob a trava consultiva do tenant (também com duas fixações ao mesmo tempo), a
 * autoria pelo gatilho, só a sessão `nutri` e nada do título nem do texto em log ou mensagem de erro (regra 3).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
  await soLeitura.end();
});
afterEach(() => vi.restoreAllMocks());

const M = MSG_NOTAS;
const deps = { db: app.db };
const em = (iso: string) => ({ db: app.db, agora: new Date(iso) });
const ler = async (id: string) => (await owner.pool.query('select * from notas where id = $1', [id])).rows[0] as Record<string, unknown> | undefined;
const fixadas = async (T: TenantDeTeste) =>
  (await owner.pool.query<{ n: number }>('select count(*)::int as n from notas where tenant_id = $1 and fixada', [T.tenantId])).rows[0].n;

async function errosDe(p: Promise<unknown>): Promise<Record<string, string>> {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(NotaError);
  return (e as NotaError).erros;
}
const nota = (T: TenantDeTeste, titulo = 'Fornecedores', texto = 'Laboratório: (11) 4002-8922', d: { db: Db; agora?: Date } = deps) => criarNota(T.ctx, { titulo, texto }, d);

describe('criarNota e atualizarNota: limites e mensagens (RN-610)', () => {
  it('vazio, só espaços, título com 121, texto com 10001; todos os erros de uma vez; nos limites, grava', async () => {
    const T = await novoTenant(app.db);
    expect(await errosDe(criarNota(T.ctx, {}, deps))).toEqual({ titulo: M.erros.semTitulo, texto: M.erros.semTexto });
    expect(await errosDe(criarNota(T.ctx, { titulo: '  \n ', texto: ' \n\t ' }, deps))).toEqual({ titulo: M.erros.semTitulo, texto: M.erros.semTexto });
    expect(await errosDe(criarNota(T.ctx, { titulo: 'a'.repeat(121), texto: 'b'.repeat(10_001) }, deps))).toEqual({
      titulo: M.erros.tituloLongo,
      texto: M.erros.textoLongo,
    });
    // contados por caractere (como o char_length do CHECK), não por unidade UTF-16
    const { id } = await criarNota(T.ctx, { titulo: '🍎'.repeat(120), texto: '🥦'.repeat(10_000) }, deps);
    expect(await ler(id)).toMatchObject({ titulo: '🍎'.repeat(120), fixada: false });
    expect(await errosDe(atualizarNota(T.ctx, id, { titulo: '', texto: 'c'.repeat(10_001) }, deps))).toEqual({
      titulo: M.erros.semTitulo,
      texto: M.erros.textoLongo,
    });
    expect(await ler(id)).toMatchObject({ titulo: '🍎'.repeat(120) });
  });

  it('título com os espaços normalizados; texto aparado nas pontas, com as quebras de linha do meio', async () => {
    const T = await novoTenant(app.db);
    const { id } = await criarNota(T.ctx, { titulo: '  Contas   do\nmês ', texto: '\n  Luz: dia 10\n\nÁgua: dia 15  \n' }, deps);
    expect(await ler(id)).toMatchObject({ titulo: 'Contas do mês', texto: 'Luz: dia 10\n\nÁgua: dia 15' });
  });

  it('criada_por e atualizada_por = a usuária da sessão; outra usuária edita → atualizada_por muda, criada_por fica', async () => {
    const T = await novoTenant(app.db);
    const { id } = await nota(T);
    expect(await ler(id)).toMatchObject({ criada_por: T.nutriId, atualizada_por: T.nutriId });
    const outra: TenantContext = { ...T.ctx, actorUserId: randomUUID() };
    await atualizarNota(outra, id, { titulo: 'Fornecedores', texto: 'Outro telefone' }, deps);
    expect(await ler(id)).toMatchObject({ criada_por: T.nutriId, atualizada_por: outra.actorUserId, texto: 'Outro telefone' });
  });

  it('outro consultório, inexistente ou id inválido → "não encontrada"; a nota de lá fica intacta', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const { id } = await nota(A);
    const antes = await ler(id);
    for (const alvo of [id, randomUUID(), 'nao-e-uuid']) {
      expect(await errosDe(atualizarNota(B.ctx, alvo, { titulo: 'x', texto: 'y' }, deps)), alvo).toEqual({ geral: M.naoEncontrada });
      expect(await errosDe(excluirNota(B.ctx, alvo, deps)), alvo).toEqual({ geral: M.naoEncontrada });
      expect(await errosDe(fixarNota(B.ctx, alvo, true, deps)), alvo).toEqual({ geral: M.naoEncontrada });
      expect(await abrirNota(B.ctx, alvo, deps), alvo).toBeNull();
    }
    expect(await ler(id)).toEqual(antes);
  });
});

describe('listarNotas e abrirNota (RN-610)', () => {
  it('fixadas primeiro, depois updated_at descendente; prévia curta; fixar não muda "Atualizada em"', async () => {
    const T = await novoTenant(app.db);
    const a = await nota(T, 'A', 'texto A', em('2026-11-10T12:00:00Z'));
    const b = await nota(T, 'B', 'texto B', em('2026-11-11T12:00:00Z'));
    const c = await nota(T, 'C', 'texto C', em('2026-11-12T12:00:00Z'));
    expect((await listarNotas(T.ctx, deps)).map((n) => n.titulo)).toEqual(['C', 'B', 'A']);
    await fixarNota(T.ctx, a.id, true, em('2026-11-20T12:00:00Z'));
    const lista = await listarNotas(T.ctx, deps);
    expect(lista.map((n) => [n.titulo, n.fixada])).toEqual([
      ['A', true],
      ['C', false],
      ['B', false],
    ]);
    expect(lista[0]).toEqual({ id: a.id, titulo: 'A', previa: 'texto A', fixada: true, atualizadaEm: '2026-11-10T12:00:00.000Z' });
    // editar a B leva-a para cima das outras não fixadas
    await atualizarNota(T.ctx, b.id, { titulo: 'B', texto: 'texto B2' }, em('2026-11-21T12:00:00Z'));
    expect((await listarNotas(T.ctx, deps)).map((n) => n.titulo)).toEqual(['A', 'B', 'C']);
    expect(c.id).toBeTruthy();
  });

  it(`a prévia leva só os primeiros ${NOTA_PREVIA_MAX} caracteres; abrirNota devolve o texto completo`, async () => {
    const T = await novoTenant(app.db);
    const longo = `${'linha\n'.repeat(500)}fim`;
    const { id } = await criarNota(T.ctx, { titulo: 'Longa', texto: longo }, deps);
    const [n] = await listarNotas(T.ctx, deps);
    expect([...n.previa].length).toBe(NOTA_PREVIA_MAX);
    expect(longo.startsWith(n.previa)).toBe(true);
    expect(await abrirNota(T.ctx, id, deps)).toMatchObject({ id, titulo: 'Longa', texto: longo, fixada: false });
  });

  it('outro consultório não aparece na lista', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    await nota(A);
    expect(await listarNotas(B.ctx, deps)).toEqual([]);
  });
});

describe('fixarNota: até 10 por consultório (RN-610, TN-D58)', () => {
  it('a 11ª → NotaError({ fixar }); fixar a já fixada não falha; desafixar libera a vaga; outro consultório não conta', async () => {
    const T = await novoTenant(app.db);
    const ids: string[] = [];
    for (let i = 0; i <= NOTAS_FIXADAS_MAX; i++) ids.push((await nota(T, `Nota ${i}`)).id);
    for (const id of ids.slice(0, NOTAS_FIXADAS_MAX)) await fixarNota(T.ctx, id, true, deps);
    expect(await errosDe(fixarNota(T.ctx, ids[NOTAS_FIXADAS_MAX], true, deps))).toEqual({ fixar: M.fixar.limite });
    expect(await ler(ids[NOTAS_FIXADAS_MAX])).toMatchObject({ fixada: false });
    await fixarNota(T.ctx, ids[0], true, deps);
    expect(await fixadas(T)).toBe(NOTAS_FIXADAS_MAX);
    await fixarNota(T.ctx, ids[0], false, deps);
    await fixarNota(T.ctx, ids[0], false, deps);
    await fixarNota(T.ctx, ids[NOTAS_FIXADAS_MAX], true, deps);
    expect(await fixadas(T)).toBe(NOTAS_FIXADAS_MAX);
    // as 10 de outro consultório não tiram a vaga deste
    const B = await novoTenant(app.db);
    const { id } = await nota(B);
    await fixarNota(B.ctx, id, true, deps);
    expect(await ler(id)).toMatchObject({ fixada: true });
  });

  it('duas fixações ao mesmo tempo com 9 fixadas: as duas esperam a trava do tenant; termina com 10 e uma recusa', async () => {
    const T = await novoTenant(app.db);
    for (let i = 0; i < NOTAS_FIXADAS_MAX - 1; i++) await fixarNota(T.ctx, (await nota(T, `Fixa ${i}`)).id, true, deps);
    const x = await nota(T, 'X');
    const y = await nota(T, 'Y');
    // uma terceira sessão segura a trava consultiva do tenant: as duas fixações têm de esperar por ela (sem a trava no módulo,
    // elas não esperam, contam 9 cada e terminam com 11)
    const c: PoolClient = await app.pool.connect();
    try {
      await c.query('begin');
      await c.query(`select pg_advisory_xact_lock(hashtext('notas-fixadas'), hashtext($1::text))`, [T.tenantId]);
      const pid = (await c.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
      const resultados = Promise.allSettled([fixarNota(T.ctx, x.id, true, deps), fixarNota(T.ctx, y.id, true, deps)]);
      for (let i = 0; ; i++) {
        const r = await owner.pool.query<{ n: number }>('select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))', [pid]);
        if (r.rows[0].n >= 2) break;
        if (i > 200) throw new Error('as fixações não esperaram a trava do tenant');
        await new Promise((ok) => setTimeout(ok, 50));
      }
      await c.query('commit');
      const r = await resultados;
      expect(r.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
      const recusa = r.find((s) => s.status === 'rejected') as PromiseRejectedResult;
      expect(recusa.reason).toBeInstanceOf(NotaError);
      expect((recusa.reason as NotaError).erros).toEqual({ fixar: M.fixar.limite });
    } finally {
      await c.query('rollback').catch(() => undefined);
      c.release();
    }
    expect(await fixadas(T)).toBe(NOTAS_FIXADAS_MAX);
  });
});

describe('excluirNota (US-602)', () => {
  it('apaga a nota (sem lixeira)', async () => {
    const T = await novoTenant(app.db);
    const { id } = await nota(T);
    await excluirNota(T.ctx, id, deps);
    expect(await ler(id)).toBeUndefined();
    expect(await errosDe(excluirNota(T.ctx, id, deps))).toEqual({ geral: M.naoEncontrada });
  });
});

describe('só a sessão nutri (RN-600)', () => {
  it('paciente, worker, público e recepção (simulada) → erro antes de abrir a transação', async () => {
    const transaction = vi.fn();
    const falso = { transaction, execute: vi.fn(), select: vi.fn() } as unknown as Db;
    const d = { db: falso };
    const tenantId = randomUUID();
    const ctxs: TenantContext[] = [
      { tenantId, role: 'paciente', patientId: randomUUID(), actorUserId: randomUUID() },
      { tenantId, role: 'worker' },
      { tenantId, role: 'publico' },
      { tenantId, role: 'recepcao' as TenantContext['role'], actorUserId: randomUUID() },
    ];
    const id = randomUUID();
    for (const ctx of ctxs) {
      const chamadas: Promise<unknown>[] = [
        listarNotas(ctx, d),
        abrirNota(ctx, id, d),
        criarNota(ctx, { titulo: 'x', texto: 'y' }, d),
        atualizarNota(ctx, id, { titulo: 'x', texto: 'y' }, d),
        fixarNota(ctx, id, true, d),
        excluirNota(ctx, id, d),
      ];
      for (const c of chamadas) await expect(c, ctx.role).rejects.toThrow('notas: só a sessão nutri');
    }
    expect(transaction).not.toHaveBeenCalled();
  });
});

/** Banco que deixa ler e travar, mas recusa a escrita (molde src/modules/financeiro/log.test.ts). */
const soLeitura = new Pool({ connectionString: inject('appDatabaseUrl'), max: 2 });
const conectar = soLeitura.connect.bind(soLeitura) as () => Promise<PoolClient>;
const marcados = new WeakSet<PoolClient>();
soLeitura.connect = (async () => {
  const c = await conectar();
  if (!marcados.has(c)) {
    marcados.add(c);
    const consultar = c.query.bind(c) as (cfg: unknown, valores?: unknown) => Promise<unknown>;
    c.query = (async (cfg: unknown, valores?: unknown) => {
      const texto = typeof cfg === 'string' ? cfg : ((cfg as { text?: string } | null)?.text ?? '');
      if (/^\s*(insert|update|delete)\b/i.test(texto)) await consultar('set local transaction_read_only = on');
      return consultar(cfg, valores);
    }) as unknown as PoolClient['query'];
  }
  return c;
}) as unknown as Pool['connect'];
const dbSoLeitura = drizzle({ client: soLeitura, schema }) as unknown as Db;

describe('regra 3 (RNF-606): título e texto da nota nunca no log nem na mensagem de erro', () => {
  it('erros de validação e do banco em criar, atualizar, fixar e excluir; nenhuma chamada ao logger leva o texto', async () => {
    const espioes = (['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const).map((n) => vi.spyOn(logger, n));
    const T = await novoTenant(app.db);
    const MARCAS = { titulo: 'MARCA-TITULO-N7', texto: 'MARCA-TEXTO-Q2' };
    const { id } = await criarNota(T.ctx, MARCAS, deps);
    const ruim = { db: dbSoLeitura };
    const pegar = (p: Promise<unknown>) =>
      p.then(
        () => {
          throw new Error('devia falhar');
        },
        (e: unknown) => e,
      );
    const erros = [
      await pegar(criarNota(T.ctx, { titulo: MARCAS.titulo.repeat(20), texto: MARCAS.texto.repeat(1000) }, deps)),
      await pegar(atualizarNota(T.ctx, id, { titulo: MARCAS.titulo.repeat(20), texto: MARCAS.texto }, deps)),
      await pegar(criarNota(T.ctx, MARCAS, ruim)),
      await pegar(atualizarNota(T.ctx, id, { titulo: `${MARCAS.titulo} 2`, texto: MARCAS.texto }, ruim)),
      await pegar(fixarNota(T.ctx, id, true, ruim)),
      await pegar(excluirNota(T.ctx, id, ruim)),
    ];
    const tudo = (e: unknown) => {
      const partes: unknown[] = [];
      for (let x: unknown = e, i = 0; x && i < 6; x = (x as { cause?: unknown }).cause, i++) {
        const o = x as { name?: unknown; message?: unknown; stack?: unknown; erros?: unknown };
        partes.push(o.name, o.message, o.stack, o.erros);
      }
      return JSON.stringify(partes);
    };
    for (const e of erros) for (const m of Object.values(MARCAS)) expect(tudo(e)).not.toContain(m);
    const chamadas = JSON.stringify(espioes.flatMap((s) => s.mock.calls));
    for (const m of Object.values(MARCAS)) expect(chamadas).not.toContain(m);
  });
});
