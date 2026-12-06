import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { inject } from 'vitest';

/**
 * Plano 21 (RNF-330, RN-369, regra 3): medidas, valores do equipamento, observação e justificativa nunca vão para log,
 * Sentry ou mensagem de erro. Força erros no serviço (validação, concorrência, "nada alterado") e na action (erro do banco,
 * que o Drizzle monta com os parâmetros da consulta) e confere o logger e a saída do filtro do Sentry.
 */
const h = vi.hoisted(() => ({
  sessao: null as unknown,
  falharNoBanco: false,
  MARCADORES: ['83,77', '83.77', 'EQUIP-MARCADOR-7', 'OBS-MARCADOR-7', 'JUST-MARCADOR-7', 'ARQUIVO-MARCADOR-7'] as const,
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => h.sessao), requireApiNutri: vi.fn(async () => ({ ok: true, ...(h.sessao as object) })) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
// erro do banco de verdade, com os textos do formulário como parâmetros (a mensagem do DrizzleQueryError os traz)
vi.mock('@/db/tenant', async (orig) => {
  const real = await orig<typeof import('@/db/tenant')>();
  const { sql } = await import('drizzle-orm');
  return {
    ...real,
    withTenant: ((ctx, fn, db) =>
      h.falharNoBanco
        ? real.withTenant(ctx, (tx) => tx.execute(sql`select ${h.MARCADORES.join(' ')}::int`) as never, db)
        : real.withTenant(ctx, fn, db)) as typeof real.withTenant,
  };
});

const { eq } = await import('drizzle-orm');
const { anthropometry } = await import('@/db/schema');
const { withTenant } = await import('@/db/tenant');
const { makeDb } = await import('../../../test/db');
const { novoPaciente, novoTenant } = await import('../../../test/pacientes');
const { closeDb } = await import('@/db/client');
const { logger } = await import('@/lib/logger');
const { filtrarBreadcrumb, filtrarEvento } = await import('@/lib/sentry-filtro');
const { registrarErroDaRequisicao } = await import('@/lib/sentry');
const { editarAntropometria, entradaDoFormulario, registrarAntropometria } = await import('./antropometria');
const { registrarAntropometriaAction } = await import('@/app/painel/pacientes/[id]/antropometria/actions');
const { POST: enviarArquivo } = await import('@/app/api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/arquivos/route');

const app = makeDb(inject('appDatabaseUrl'));
const deps = { db: app.db, now: new Date('2026-10-01T15:00:00Z') };
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

const espioes = (['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const).map((n) => vi.spyOn(logger, n));
beforeAll(() => espioes.forEach((s) => s.mockClear()));

/** Um texto sem nenhum marcador (nem a medida com vírgula ou ponto). */
function semMarcador(oQue: unknown, onde: string) {
  const texto = typeof oQue === 'string' ? oQue : JSON.stringify(oQue, (_k, v: unknown) => (v instanceof Error ? { ...v, name: v.name, message: v.message, stack: v.stack, cause: v.cause } : v));
  for (const m of h.MARCADORES) expect(texto, `${m} em ${onde}`).not.toContain(m);
}
const logs = () => espioes.map((s) => s.mock.calls);

const CAMPOS = {
  data: '2026-09-01',
  pesoKg: '70',
  alturaCm: '165',
  fase: 'adulto',
  metodo: 'bioimpedancia',
  circ_cintura: '83,77',
  bia_perc_gordura: '30',
  bia_equipamento: 'EQUIP-MARCADOR-7',
  observacao: 'OBS-MARCADOR-7',
};

/** O que o SDK do Sentry montaria com o erro, o formulário e a navegação — antes do filtro (beforeSend/beforeBreadcrumb). */
function eventoBruto(err: unknown, patientId: string) {
  const cadeia: unknown[] = [];
  for (let e: unknown = err; e instanceof Error && cadeia.length < 5; e = e.cause) cadeia.push(e);
  return {
    message: h.MARCADORES.join(' '),
    exception: { values: cadeia.map((e) => ({ type: (e as Error).name, value: (e as Error).message, stacktrace: { frames: [{ function: 'x', vars: { valores: CAMPOS }, context_line: JSON.stringify(CAMPOS) }] } })) },
    request: { method: 'POST', url: `https://app.local/painel/pacientes/${patientId}/antropometria?observacao=OBS-MARCADOR-7`, data: CAMPOS, headers: { cookie: 'x' } },
    extra: { valores: CAMPOS },
    tags: { motivo: 'OBS-MARCADOR-7', rota: '/painel/pacientes/[id]/antropometria' },
    contexts: { form: CAMPOS },
    breadcrumbs: [
      { category: 'ui.input', message: 'input[name="observacao"]', data: { value: 'OBS-MARCADOR-7' } },
      { category: 'ui.click', message: 'EQUIP-MARCADOR-7' },
      { category: 'fetch', type: 'http', data: { method: 'POST', status_code: 500, url: `https://app.local/painel/pacientes/${patientId}/antropometria?cintura=83,77`, body: CAMPOS } },
      { category: 'console', message: 'JUST-MARCADOR-7' },
    ],
  };
}

describe('RNF-330: nada da avaliação em log, Sentry ou mensagem de erro', () => {
  it('erros do serviço (registro e edição): a mensagem, os erros por campo e o log não têm os valores digitados', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const falhas: unknown[] = [];
    const pegar = async (pr: Promise<unknown>) => {
      const e = await pr.then(
        () => null,
        (x: unknown) => x,
      );
      expect(e).not.toBeNull();
      falhas.push(e);
    };
    // validação: medida fora da faixa (com o marcador num campo de texto e noutro numérico), equipamento com quebra de linha, observação longa
    await pegar(registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ ...CAMPOS, pesoKg: '83,77 kg', bia_equipamento: 'EQUIP-MARCADOR-7\n', observacao: `OBS-MARCADOR-7${'x'.repeat(2000)}` }), deps));
    await pegar(registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ ...CAMPOS, circ_cintura: '83,77x', bia_massa_gorda_kg: '83,77' }), deps));
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario(CAMPOS), deps);
    const [linha] = await withTenant(T.ctx, (tx) => tx.select({ updatedAt: anthropometry.updatedAt }).from(anthropometry).where(eq(anthropometry.id, id)), app.db);
    const aberto = linha.updatedAt.toISOString();
    const edicao = (v: Record<string, string>, justificativa: string, updatedAt = aberto) =>
      editarAntropometria(T.ctx, T.tenant, p.id, id, { ...entradaDoFormulario({ ...CAMPOS, ...v }), justificativa, updatedAt }, deps);
    await pegar(edicao({}, 'JUST-MARCADOR-7\0')); // justificativa com NUL
    await pegar(edicao({}, 'JUST-MARCADOR-7')); // nada alterado
    await pegar(edicao({ circ_cintura: '84' }, 'JUST-MARCADOR-7', '2020-01-01T00:00:00.000Z')); // concorrência
    for (const e of falhas) {
      semMarcador(e, 'erro do serviço');
      semMarcador(filtrarEvento({ exception: { values: [{ type: (e as Error).name, value: (e as Error).message }] } }), 'Sentry');
    }
    await edicao({ circ_cintura: '84' }, 'JUST-MARCADOR-7'); // a edição que grava também não loga
    semMarcador(logs(), 'logger');
  });

  it('erro do banco na action: sai sem ser engolido, o log da requisição e o Sentry filtrado não têm os textos do formulário; o formulário fica fora dos breadcrumbs', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    h.sessao = { ctx: T.ctx, tenant: T.tenant };
    const fd = new FormData();
    for (const [k, v] of Object.entries(CAMPOS)) fd.set(k, v);
    // erro de validação: os valores voltam só para o formulário da própria usuária (estado da action), nunca para o log
    const estado = await registrarAntropometriaAction(p.id, {}, (() => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ ...CAMPOS, pesoKg: '0' })) f.set(k, v);
      return f;
    })());
    expect(estado.erros).toEqual({ pesoKg: 'Peso deve estar entre 1 e 400 kg' });
    semMarcador(estado.erros, 'erros da action');

    h.falharNoBanco = true;
    let err: unknown;
    try {
      err = await registrarAntropometriaAction(p.id, {}, fd).then(
        () => null,
        (e: unknown) => e,
      );
    } finally {
      h.falharNoBanco = false;
    }
    expect(err).toBeInstanceOf(Error);
    // o caso difícil: a mensagem crua do DrizzleQueryError traz os parâmetros (e o pg cita o valor recusado); o withTenant
    // a troca por um DbError só com o código (src/db/errors.ts)
    expect(err).toMatchObject({ code: '22P02' });
    semMarcador(err, 'erro devolvido pela action');
    registrarErroDaRequisicao(err, { requestId: null, rota: '/painel/pacientes/[id]/antropometria', tipoRota: 'action' });
    semMarcador(logs(), 'logger');
    const filtrado = filtrarEvento(eventoBruto(err, p.id));
    semMarcador(filtrado, 'Sentry (filtrarEvento)');
    const migalhas = eventoBruto(err, p.id).breadcrumbs.map(filtrarBreadcrumb);
    expect(migalhas.map((b) => b?.category ?? null)).toEqual([null, null, 'fetch', null]); // entrada, clique e console fora
    semMarcador(migalhas, 'breadcrumbs');
  });

  it('rota de upload (T6): o nome do arquivo não vai para o log, a resposta, o banco nem o erro do banco', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    h.sessao = { ctx: T.ctx, tenant: T.tenant };
    const { id: av } = await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario(CAMPOS), deps);
    const nome = (ext: string) => `ARQUIVO-MARCADOR-7.${ext}`;
    const enviar = (campos: Record<string, string | File>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(campos)) f.set(k, v);
      return enviarArquivo(new Request(`http://localhost:3000/api/painel/pacientes/${p.id}/avaliacoes/${av}/arquivos`, { method: 'POST', body: f, headers: { origin: 'http://localhost:3000' } }), {
        params: Promise.resolve({ id: p.id, avaliacaoId: av }),
      });
    };
    const corrompido = new File([Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 3)])], nome('jpg'));
    const pdf = new File([Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200)])], nome('pdf'));
    const respostas = [
      await enviar({ tipo: 'foto', posicao: 'frente', concordou: 'on', arquivo: corrompido }),
      await enviar({ tipo: 'foto', posicao: 'frente', arquivo: corrompido }),
      await enviar({ tipo: 'anexo', arquivo: new File([Buffer.from('PK\x03\x04ARQUIVO-MARCADOR-7')], nome('docx')) }),
      await enviar({ tipo: 'anexo', arquivo: pdf }),
    ];
    expect(respostas.map((r) => r.status)).toEqual([415, 400, 415, 200]);
    for (const r of respostas) semMarcador(await r.text(), 'resposta da rota');
    const { anthropometryFiles, storedFiles } = await import('@/db/schema');
    const linhas = await withTenant(T.ctx, async (tx) => [await tx.select().from(anthropometryFiles).where(eq(anthropometryFiles.patientId, p.id)), await tx.select().from(storedFiles).where(eq(storedFiles.patientId, p.id))], app.db);
    expect(linhas[0]).toHaveLength(1);
    semMarcador(linhas, 'banco');
    h.falharNoBanco = true;
    let err: unknown;
    try {
      err = await enviar({ tipo: 'anexo', arquivo: pdf }).then(
        () => null,
        (e: unknown) => e,
      );
    } finally {
      h.falharNoBanco = false;
    }
    expect(err).toBeInstanceOf(Error);
    semMarcador(err, 'erro devolvido pela rota');
    registrarErroDaRequisicao(err, { requestId: null, rota: '/api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/arquivos', tipoRota: 'route' });
    semMarcador(filtrarEvento({ exception: { values: [{ type: (err as Error).name, value: (err as Error).message }] } }), 'Sentry');
    semMarcador(logs(), 'logger');
  });
});
