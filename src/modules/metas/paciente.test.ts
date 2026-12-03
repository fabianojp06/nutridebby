import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { and, asc, eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../test/db';
import { metaNoBanco, registroNoBanco } from '../../../test/metas';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Db } from '@/db/client';
import { auditLog, metasRegistros } from '@/db/schema';
import type { TenantContext } from '@/db/tenant';
import { somarDias } from '@/modules/pacientes/datas';
import { encerrarMeta } from './equipe';
import { DIAS_NO_APP, metasDeHoje, minhasMetas, registrarMeta } from './paciente';

/**
 * Plano 27, Tarefa 8 (US-529, RN-547, RN-548, RN-556; QP-D33, QP-D34, QP-D56, QP-D57): as metas no app do paciente, com o
 * banco de verdade e o relógio real — o `now()` do Postgres não se fixa, e um `agora` falso no TS divergiria do dia que o
 * gatilho `metas_registros_regras` confere. A virada das 22h BRT fica no teste puro de `diasDaMeta`/`hojeNoFuso`
 * (constantes.test.ts) e no de `app_dia_no_fuso` (banco.test.ts).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const deps = { db: app.db };
/** Um banco que recusa qualquer uso: prova que a recusa vem antes de abrir a transação. */
const semBanco = new Proxy({}, { get: () => { throw new Error('chegou ao banco'); } }) as Db;
/** O "hoje" que o banco dá ao consultório (`app_dia_no_fuso(now(), fuso)`, o mesmo de `app_hoje_do_tenant()`). */
const hojeDoBanco = async (T: TenantDeTeste) =>
  String((await owner.db.execute<{ hoje: string }>(sql`select app_dia_no_fuso(now(), fuso)::text as hoje from tenants where id = ${T.tenantId}`)).rows[0].hoje);

type Cenario = { T: TenantDeTeste; p: string; ctx: TenantContext; hoje: string };
async function cenario(fuso?: string): Promise<Cenario> {
  const T = await novoTenant(app.db);
  if (fuso) await owner.db.execute(sql`update tenants set fuso = ${fuso} where id = ${T.tenantId}`);
  const p = (await novoPaciente(app.db, T.ctx)).id;
  return { T, p, ctx: ctxPaciente(T.tenantId, p), hoje: await hojeDoBanco(T) };
}
const registros = (metaId: string) =>
  owner.db.select({ id: metasRegistros.id, dia: metasRegistros.dia, cumprida: metasRegistros.cumprida }).from(metasRegistros).where(eq(metasRegistros.metaId, metaId)).orderBy(asc(metasRegistros.dia));
const leiturasDeMetas = async (patientId: string) =>
  (await owner.db.select({ entidadeId: auditLog.entidadeId, ator: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.patientId, patientId), eq(auditLog.acao, 'ler'), eq(auditLog.entidade, 'metas'))));

describe('registrarMeta (RN-547, QP-D56)', () => {
  it('"hoje" e "ontem" gravam os dias que app_hoje_do_tenant() dá, no fuso do consultório (o TS não calcula o dia)', async () => {
    // Kiritimati (UTC+14): o dia do consultório costuma ser outro que o do servidor e o de Brasília — o dia vem do banco
    const C = await cenario('Pacific/Kiritimati');
    const id = await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, -5) });
    expect(await registrarMeta(C.ctx, id, 'hoje', true, deps)).toEqual({ ok: true });
    expect(await registrarMeta(C.ctx, id, 'ontem', false, deps)).toEqual({ ok: true });
    const hoje = await hojeDoBanco(C.T); // relido: o teste não depende de não virar o dia no meio
    expect((await registros(id)).map((r) => [r.dia, r.cumprida])).toEqual([
      [somarDias(hoje, -1), false],
      [hoje, true],
    ]);
  });

  it('troca do valor: o mesmo registro (ON CONFLICT … DO UPDATE), só "cumprida" muda; auditado como metas_registro com o ator', async () => {
    const C = await cenario();
    const id = await metaNoBanco(owner.db, C.T, C.p, { inicio: C.hoje });
    await registrarMeta(C.ctx, id, 'hoje', true, deps);
    const [antes] = await registros(id);
    expect(await registrarMeta(C.ctx, id, 'hoje', false, deps)).toEqual({ ok: true });
    const depois = await registros(id);
    expect(depois).toEqual([{ ...antes, cumprida: false }]);
    const log = await owner.db.select({ acao: auditLog.acao, ator: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.patientId, C.p), eq(auditLog.entidade, 'metas_registro'))).orderBy(asc(auditLog.criadoEm));
    expect(log).toEqual([
      { acao: 'criar', ator: C.ctx.actorUserId },
      { acao: 'alterar', ator: C.ctx.actorUserId },
    ]);
  });

  it('`quando` fora de "hoje" | "ontem" ou `cumprida` que não é booleano → recusado antes do banco', async () => {
    const ctx = ctxPaciente(randomUUID(), randomUUID());
    const id = randomUUID();
    for (const quando of ['anteontem', '2026-11-20', '', null, undefined, 0, ['hoje'], { hoje: true }]) {
      expect(await registrarMeta(ctx, id, quando, true, { db: semBanco }), String(quando)).toEqual({ ok: false, motivo: 'pedido' });
    }
    for (const cumprida of ['true', 1, null, undefined]) expect(await registrarMeta(ctx, id, 'hoje', cumprida, { db: semBanco })).toEqual({ ok: false, motivo: 'pedido' });
    // id que não é uuid: não encontrada, também sem banco
    expect(await registrarMeta(ctx, 'nao-e-uuid', 'hoje', true, { db: semBanco })).toEqual({ ok: false, motivo: 'nao_encontrada' });
  });

  it('paciente sem conta (link), equipe e outros papéis → recusados antes do banco', async () => {
    const tenantId = randomUUID();
    const patientId = randomUUID();
    const recusados: TenantContext[] = [
      { tenantId, role: 'paciente', patientId }, // sem ator: o link do e-mail
      { tenantId, role: 'paciente', patientId, semConta: true },
      { tenantId, role: 'nutri', actorUserId: randomUUID() },
      { tenantId, role: 'worker' },
      { tenantId, role: 'publico' },
    ];
    for (const ctx of recusados) {
      await expect(registrarMeta(ctx, randomUUID(), 'hoje', true, { db: semBanco }), ctx.role).rejects.toThrow('metas: só a sessão do paciente com conta');
      await expect(metasDeHoje(ctx, { db: semBanco }), ctx.role).rejects.toThrow('metas: só a sessão do paciente com conta');
      await expect(minhasMetas(ctx, { db: semBanco }), ctx.role).rejects.toThrow('metas: só a sessão do paciente com conta');
    }
  });

  it('meta encerrada (também depois da tela aberta), alcançada, terminada ou futura → nao_ativa; nada gravado', async () => {
    const C = await cenario();
    const ativa = await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, -3) });
    await encerrarMeta(C.T.ctx, C.p, ativa, 'encerrada', deps); // a nutricionista encerrou: a tela antiga manda o registro
    const casos = [
      ativa,
      await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, -3), situacao: 'alcancada' }),
      await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, -9), fim: somarDias(C.hoje, -1) }), // terminada (QP-D55)
      await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, 1) }), // futura
    ];
    for (const id of casos) {
      for (const quando of ['hoje', 'ontem'] as const) expect(await registrarMeta(C.ctx, id, quando, true, deps), `${id} ${quando}`).toEqual({ ok: false, motivo: 'nao_ativa' });
      expect(await registros(id)).toEqual([]);
    }
  });

  it('ontem antes do início → nao_ativa (hoje passa); meta de outro paciente → nao_encontrada; titular arquivado → nao_ativa', async () => {
    const C = await cenario();
    const deHoje = await metaNoBanco(owner.db, C.T, C.p, { inicio: C.hoje });
    expect(await registrarMeta(C.ctx, deHoje, 'ontem', true, deps)).toEqual({ ok: false, motivo: 'nao_ativa' });
    expect(await registrarMeta(C.ctx, deHoje, 'hoje', true, deps)).toEqual({ ok: true });
    const outro = (await novoPaciente(app.db, C.T.ctx)).id;
    const doOutro = await metaNoBanco(owner.db, C.T, outro, { inicio: C.hoje });
    expect(await registrarMeta(C.ctx, doOutro, 'hoje', true, deps)).toEqual({ ok: false, motivo: 'nao_encontrada' });
    expect(await registrarMeta(C.ctx, randomUUID(), 'hoje', true, deps)).toEqual({ ok: false, motivo: 'nao_encontrada' });
    expect(await registros(doOutro)).toEqual([]);
    await owner.db.execute(sql`update patients set status = 'arquivado' where id = ${C.p}`);
    expect(await registrarMeta(C.ctx, deHoje, 'hoje', false, deps)).toEqual({ ok: false, motivo: 'nao_ativa' });
    expect((await registros(deHoje)).map((r) => r.cumprida)).toEqual([true]);
  });
});

describe('registrarMeta — o dia que a tela leu (T8d, revisão final do PR 3)', () => {
  it('`hojeDaTela` diferente do dia do banco (a tela ficou aberta na virada) → dia_virou, nada gravado; igual → grava; ausente → sem a guarda', async () => {
    const C = await cenario();
    const id = await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, -3) });
    // a tela de ontem: "Hoje" gravaria no dia seguinte ao que ela mostra, "Ontem" no dia que ela mostra como hoje
    for (const quando of ['hoje', 'ontem'] as const) {
      expect(await registrarMeta(C.ctx, id, quando, true, { ...deps, hojeDaTela: somarDias(C.hoje, -1) }), quando).toEqual({ ok: false, motivo: 'dia_virou' });
    }
    expect(await registros(id)).toEqual([]);
    const hoje = await hojeDoBanco(C.T);
    expect(await registrarMeta(C.ctx, id, 'hoje', true, { ...deps, hojeDaTela: hoje })).toEqual({ ok: true });
    expect(await registrarMeta(C.ctx, id, 'ontem', false, deps)).toEqual({ ok: true }); // sem o dia da tela (o cenário de carga)
    expect((await registros(id)).map((r) => [r.dia, r.cumprida])).toEqual([
      [somarDias(hoje, -1), false],
      [hoje, true],
    ]);
  });

  it('`hojeDaTela` fora do formato AAAA-MM-DD → pedido, antes do banco; meta de outro paciente continua nao_encontrada', async () => {
    const ctx = ctxPaciente(randomUUID(), randomUUID());
    for (const hojeDaTela of [null, '', '24/11/2026', '2026-11-24T00:00:00Z', 20261124, ['2026-11-24'], "2026-11-24' or '1'='1"]) {
      expect(await registrarMeta(ctx, randomUUID(), 'hoje', true, { db: semBanco, hojeDaTela }), String(hojeDaTela)).toEqual({ ok: false, motivo: 'pedido' });
    }
    const C = await cenario();
    const outro = (await novoPaciente(app.db, C.T.ctx)).id;
    const doOutro = await metaNoBanco(owner.db, C.T, outro, { inicio: C.hoje });
    expect(await registrarMeta(C.ctx, doOutro, 'hoje', true, { ...deps, hojeDaTela: somarDias(C.hoje, -1) })).toEqual({ ok: false, motivo: 'nao_encontrada' });
  });
});

describe('metasDeHoje e minhasMetas (RN-548, RN-556, QP-D57)', () => {
  it('META_VISIVEL: a vigente e a sem fim, com o registro de hoje; nem a futura, nem a terminada, nem a encerrada, nem a de outro', async () => {
    const C = await cenario();
    const vigente = await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, -3), fim: somarDias(C.hoje, 3), titulo: 'Vigente' });
    const semFim = await metaNoBanco(owner.db, C.T, C.p, { inicio: C.hoje, titulo: 'Sem fim', comoFazer: 'Uma garrafa na mesa' });
    await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, 2) });
    await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, -9), fim: somarDias(C.hoje, -1) });
    await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, -9), situacao: 'encerrada' });
    await metaNoBanco(owner.db, C.T, (await novoPaciente(app.db, C.T.ctx)).id, { inicio: C.hoje });
    await registrarMeta(C.ctx, vigente, 'hoje', false, deps);
    // a mais antiga primeiro (a ordem de criação): uma meta nova entra no fim
    expect(await metasDeHoje(C.ctx, deps)).toEqual([
      { id: vigente, titulo: 'Vigente', hoje: false },
      { id: semFim, titulo: 'Sem fim', hoje: null },
    ]);
    const minhas = await minhasMetas(C.ctx, deps);
    expect(minhas.hoje).toBe(await hojeDoBanco(C.T));
    expect(minhas.metas.map((m) => m.id)).toEqual([vigente, semFim]);
    // a chave de cada item: só o que a tela mostra (RNF-524) — sem inicio, fim, situação, categoria ou autora
    expect(Object.keys(minhas.metas[0]).sort()).toEqual(['anteriores', 'comoFazer', 'hoje', 'id', 'ontem', 'ontemAntesDoInicio', 'titulo']);
    expect(Object.keys((await metasDeHoje(C.ctx, deps))[0]).sort()).toEqual(['hoje', 'id', 'titulo']);
  });

  it('minhasMetas: hoje e ontem, "Antes do início" e os 5 dias anteriores em leitura', async () => {
    const C = await cenario();
    const id = await metaNoBanco(owner.db, C.T, C.p, { inicio: somarDias(C.hoje, -4), comoFazer: 'Uma garrafa\nna mesa' });
    await registroNoBanco(owner.db, C.T, C.p, id, somarDias(C.hoje, -3), true);
    await registroNoBanco(owner.db, C.T, C.p, id, somarDias(C.hoje, -2), false);
    await registrarMeta(C.ctx, id, 'ontem', true, deps);
    const deHoje = await metaNoBanco(owner.db, C.T, C.p, { inicio: C.hoje });
    const { hoje, metas } = await minhasMetas(C.ctx, deps);
    const [m, n] = metas;
    expect(m).toMatchObject({ id, comoFazer: 'Uma garrafa\nna mesa', hoje: null, ontem: true, ontemAntesDoInicio: false });
    expect(m.anteriores).toEqual([
      { dia: somarDias(hoje, -6), estado: 'antes_do_inicio' },
      { dia: somarDias(hoje, -5), estado: 'antes_do_inicio' },
      { dia: somarDias(hoje, -4), estado: 'sem_registro' },
      { dia: somarDias(hoje, -3), estado: 'cumpriu' },
      { dia: somarDias(hoje, -2), estado: 'nao_cumpriu' },
    ]);
    expect(m.anteriores).toHaveLength(DIAS_NO_APP - 2);
    expect(n).toMatchObject({ id: deHoje, hoje: null, ontem: null, ontemAntesDoInicio: true });
  });

  it('um auditRead de `metas` (id nulo, ator do paciente) por leitura com metas; nenhum sem metas', async () => {
    const C = await cenario();
    expect(await metasDeHoje(C.ctx, deps)).toEqual([]);
    expect(await minhasMetas(C.ctx, deps)).toEqual({ hoje: C.hoje, metas: [] });
    expect(await leiturasDeMetas(C.p)).toEqual([]);
    // só meta encerrada: o app não mostra nenhuma, nada é lido
    await metaNoBanco(owner.db, C.T, C.p, { inicio: C.hoje, situacao: 'encerrada' });
    await metasDeHoje(C.ctx, deps);
    await minhasMetas(C.ctx, deps);
    expect(await leiturasDeMetas(C.p)).toEqual([]);
    await metaNoBanco(owner.db, C.T, C.p, { inicio: C.hoje });
    await metaNoBanco(owner.db, C.T, C.p, { inicio: C.hoje });
    await metasDeHoje(C.ctx, deps);
    expect(await leiturasDeMetas(C.p)).toEqual([{ entidadeId: null, ator: C.ctx.actorUserId }]);
    await minhasMetas(C.ctx, deps);
    expect(await leiturasDeMetas(C.p)).toHaveLength(2);
  });
});
