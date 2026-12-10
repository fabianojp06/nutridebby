import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { makeDb } from '../../../test/db';
import { consultaDireta, em, pedidoDireto } from '../../../test/agenda';
import { emailsNaFila, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { closeDb } from '@/db/client';
import { user } from '@/db/schema';
import { stopBoss } from '@/jobs/boss';
import { withTenant } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { enderecosGoogle } from './constantes';
import { sincronizarTenant, sincronizarTodos, STATUS_NO_GOOGLE, type DepsDaVarredura } from './sincronizar';
import { gravarConexaoComToken } from './token';

/**
 * Plano 29 (RN-613 a RN-618, RN-630, RN-632, TN-D44, TN-D71, TN-D73, PM-T6): a varredura por diferença contra o banco de verdade,
 * com um Google falso em memória (`fetch` injetado) e o relógio injetado. Nenhum teste fala com o Google de verdade.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const enderecos = enderecosGoogle();
const AGORA = new Date('2026-12-05T15:00:00Z'); // 12:00 em Brasília
const CAL = 'cal-1@group.calendar.google.com';
type Chamada = { metodo: string; url: string; corpo?: Record<string, unknown> };

/** O Google falso: agenda em memória, 409 no insert repetido, 404 no patch/delete de quem não existe. */
function googleFalso(ganchos: { depoisDoInsert?: (c: Record<string, unknown>) => Promise<void>; falha?: (m: string, url: string) => Response | null } = {}) {
  const eventos = new Map<string, Record<string, unknown>>();
  const chamadas: Chamada[] = [];
  const f = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = String(u);
    const metodo = init?.method ?? 'GET';
    if (url === enderecos.token) return Response.json({ access_token: 'acc' });
    const corpo = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    chamadas.push({ metodo, url, corpo });
    const forcada = ganchos.falha?.(metodo, url);
    if (forcada) return forcada;
    const id = decodeURIComponent(url.split('/events/')[1] ?? '');
    if (metodo === 'POST') {
      const novo = corpo!;
      if (eventos.has(novo.id as string)) return new Response(null, { status: 409 });
      eventos.set(novo.id as string, novo);
      await ganchos.depoisDoInsert?.(novo);
      return Response.json({});
    }
    if (metodo === 'PATCH') {
      if (!eventos.has(id)) return new Response(null, { status: 404 });
      eventos.set(id, { ...eventos.get(id), ...corpo });
      return Response.json({});
    }
    if (metodo === 'DELETE') {
      if (!eventos.delete(id)) return new Response(null, { status: 404 });
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
  const so = (m: string) => chamadas.filter((c) => c.metodo === m).length;
  return { f, eventos, chamadas, so };
}

const deps = (f: typeof fetch, extra: Partial<DepsDaVarredura> = {}): DepsDaVarredura => ({ fetch: f, enderecos, clientId: 'id', clientSecret: 'seg', appUrl: 'https://app.exemplo.com', ...extra });
const worker = (T: { tenantId: string }) => ({ tenantId: T.tenantId, role: 'worker' as const });
const rodar = (T: { tenantId: string }, f: typeof fetch, agora = AGORA, extra: Partial<DepsDaVarredura> = {}) => sincronizarTenant(app.db, T.tenantId, agora, deps(f, extra));
const sqlComoWorker = async (T: { tenantId: string }, q: ReturnType<typeof sql>) => (await withTenant(worker(T), (tx) => tx.execute(q), app.db)).rows as Record<string, unknown>[];

async function tenantConectado(o: { enviarNome?: boolean; endereco?: string } = {}): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  if (o.endereco) await owner.db.execute(sql`update tenants set endereco_consultorio = ${o.endereco} where id = ${T.tenantId}`);
  await withTenant(T.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: T.tenantId, userId: T.nutriId, email: 'debby@gmail.com', refreshToken: 'refresh', calendarioId: CAL }), app.db);
  if (o.enviarNome) await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set enviar_nome = true where tenant_id = ${T.tenantId}`), app.db);
  return T;
}
const bloqueio = (T: TenantDeTeste, inicio: Date, fim: Date) =>
  withTenant(T.ctx, async (tx) => (await tx.execute(sql`insert into availability_blocks (tenant_id, inicio, fim) values (${T.tenantId}, ${inicio.toISOString()}, ${fim.toISOString()}) returning id`)).rows[0] as { id: string }, app.db).then((r) => r.id);
const data = (v: unknown) => (v === null ? null : new Date(String(v)));
/** A linha da conexão, com as datas como Date (o `execute` cru devolve texto). */
const conexao = async (T: { tenantId: string }) => {
  const c = (await sqlComoWorker(T, sql`select * from google_agenda_conexoes where tenant_id = ${T.tenantId}`))[0]!;
  return { ...c, ultimo_envio_em: data(c.ultimo_envio_em), ultima_falha_em: data(c.ultima_falha_em), falhando_desde: data(c.falhando_desde), aviso_reconectar_em: data(c.aviso_reconectar_em) };
};
const linhasDeEventos = (T: { tenantId: string }) => sqlComoWorker(T, sql`select origem, origem_id, conteudo_hash, com_nome from google_agenda_eventos where tenant_id = ${T.tenantId}`);
const resumo = (f: ReturnType<typeof googleFalso>) => [...f.eventos.values()].map((e) => e.summary as string).sort();

describe('sincronizarTenant — o que sai e quando (RN-613, RN-616, RN-617)', () => {
  it('insere consulta e bloqueio; a segunda rodada não chama nada e marca o último envio', async () => {
    const T = await tenantConectado();
    const p = await novoPaciente(app.db, T.ctx);
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    await bloqueio(T, em('2026-12-08', '09:00'), em('2026-12-08', '12:00'));
    const g = googleFalso();
    expect(await rodar(T, g.f)).toMatchObject({ inseridos: 2, alterados: 0, apagados: 0, falhas: 0 });
    expect(resumo(g)).toEqual(['Consulta', 'Horário bloqueado']);
    const c = await conexao(T);
    expect(c.ultimo_envio_em).toEqual(AGORA);
    expect(c.falhando_desde).toBeNull();
    g.chamadas.length = 0;
    expect(await rodar(T, g.f, new Date(AGORA.getTime() + 120_000))).toMatchObject({ inseridos: 0, alterados: 0, apagados: 0 });
    expect(g.chamadas).toEqual([]);
    expect((await linhasDeEventos(T)).every((l) => typeof l.conteudo_hash === 'string')).toBe(true);
  });

  it('mudar a hora faz patch; cancelar tira do Google; bloqueio apagado sai; remarcar sai uma e entra outra', async () => {
    const T = await tenantConectado();
    const p = await novoPaciente(app.db, T.ctx);
    const c1 = await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    const bq = await bloqueio(T, em('2026-12-08', '09:00'), em('2026-12-08', '12:00'));
    const g = googleFalso();
    await rodar(T, g.f);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update appointments set inicio = ${em('2026-12-07', '11:00').toISOString()}, fim = ${em('2026-12-07', '12:00').toISOString()} where id = ${c1}`), app.db);
    expect(await rodar(T, g.f)).toMatchObject({ inseridos: 0, alterados: 1, apagados: 0 });
    expect([...g.eventos.values()].find((e) => e.summary === 'Consulta')!.start).toMatchObject({ dateTime: '2026-12-07T11:00:00-03:00' });
    // remarcar pelo portal: a antiga cancela e nasce outra (uma sai, uma entra)
    await withTenant(T.ctx, (tx) => tx.execute(sql`update appointments set status = 'cancelada', cancelado_por = 'paciente', cancelada_em = now() where id = ${c1}`), app.db);
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-09', '10:00'), 60, { remarcadaDe: c1 });
    expect(await rodar(T, g.f)).toMatchObject({ inseridos: 1, alterados: 0, apagados: 1 });
    expect([...g.eventos.values()].map((e) => (e.start as { dateTime: string }).dateTime).sort()).toEqual(['2026-12-08T09:00:00-03:00', '2026-12-09T10:00:00-03:00']);
    await withTenant(T.ctx, (tx) => tx.execute(sql`delete from availability_blocks where id = ${bq}`), app.db);
    expect(await rodar(T, g.f)).toMatchObject({ apagados: 1 });
    expect(g.eventos.size).toBe(1);
    expect(await linhasDeEventos(T)).toHaveLength(1);
  });

  it('janela: fim = hoje − 30 dias no fuso está; um minuto antes não; inicio a partir de hoje + 365 não (RN-613)', async () => {
    const T = await tenantConectado();
    const p = await novoPaciente(app.db, T.ctx);
    // hoje = 05/12/2026 em Brasília; o limite é 05/11/2026 00:00 (03:00Z)
    await consultaDireta(app.db, T.ctx, p.id, new Date('2026-11-05T02:00:00Z'), 60, { status: 'realizada' }); // fim 03:00Z: no limite
    await consultaDireta(app.db, T.ctx, p.id, new Date('2026-11-05T01:00:00Z'), 59, { status: 'realizada' }); // fim 01:59Z + ...: um minuto antes
    await consultaDireta(app.db, T.ctx, p.id, new Date('2027-12-05T15:00:00Z')); // a partir de 05/12/2027 00:00: fora
    const g = googleFalso();
    expect(await rodar(T, g.f)).toMatchObject({ inseridos: 1 });
  });

  it('status que vão ao Google: STATUS_OCUPA mais realizada e faltou (inclui solicitada); cancelada não', () => {
    expect([...STATUS_NO_GOOGLE].sort()).toEqual(['agendada', 'confirmada', 'faltou', 'realizada', 'solicitada']);
  });

  it('presencial sem local leva o endereço do perfil em location (RN-614); online não leva', async () => {
    const T = await tenantConectado({ endereco: 'Rua das Flores, 100' });
    const p = await novoPaciente(app.db, T.ctx);
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '14:00'), 60, { modalidade: 'online', linkOnline: 'https://sala.exemplo.test/x' });
    const g = googleFalso();
    await rodar(T, g.f);
    const evs = [...g.eventos.values()];
    expect(evs.find((e) => e.summary === 'Consulta')!.location).toBe('Rua das Flores, 100');
    expect(evs.find((e) => e.summary === 'Consulta online')).not.toHaveProperty('location');
    expect(JSON.stringify(evs)).not.toContain('sala.exemplo.test'); // nunca o link
  });
});

describe('o nome no evento (RN-615, RN-632, TN-D71)', () => {
  it('ligado: título com o primeiro nome e a inicial, do nome de registro (não do social); desligado: o patch tira o nome', async () => {
    const T = await tenantConectado({ enviarNome: true });
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Carla Souza' });
    await withTenant(T.ctx, (tx) => tx.execute(sql`insert into patient_cadastro (tenant_id, patient_id, nome_social) values (${T.tenantId}, ${p.id}, 'Cacá Lima')`), app.db);
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    const g = googleFalso();
    await rodar(T, g.f);
    expect(resumo(g)).toEqual(['Consulta · Carla S.']);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set enviar_nome = false where tenant_id = ${T.tenantId}`), app.db);
    expect(await rodar(T, g.f)).toMatchObject({ alterados: 1 });
    expect(resumo(g)).toEqual(['Consulta']);
    expect((await linhasDeEventos(T))[0]!.com_nome).toBe(false);
  });

  it('o exportar sai só nos envios com nome, com ator nulo e o paciente; sem nome, nenhum registro', async () => {
    const T = await tenantConectado({ enviarNome: true });
    const p = await novoPaciente(app.db, T.ctx);
    const c = await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    await bloqueio(T, em('2026-12-08', '09:00'), em('2026-12-08', '12:00'));
    await rodar(T, googleFalso().f);
    const hist = await sqlComoWorker(T, sql`select acao, entidade, entidade_id, patient_id, actor_user_id from audit_log where entidade = 'google_agenda' and tenant_id = ${T.tenantId}`);
    expect(hist).toEqual([{ acao: 'exportar', entidade: 'google_agenda', entidade_id: c, patient_id: p.id, actor_user_id: null }]);
    const S = await tenantConectado();
    const q = await novoPaciente(app.db, S.ctx);
    await consultaDireta(app.db, S.ctx, q.id, em('2026-12-07', '10:00'));
    await rodar(S, googleFalso().f);
    expect(await sqlComoWorker(S, sql`select 1 from audit_log where entidade = 'google_agenda' and tenant_id = ${S.tenantId}`)).toEqual([]);
  });

  it('o pedido (solicitada) nunca leva o nome; titular bloqueado ou anonimizado perde o nome; arquivado leva (RN-635)', async () => {
    const T = await tenantConectado({ enviarNome: true });
    const a = await novoPaciente(app.db, T.ctx, { nome: 'Ana Pedido' });
    const b = await novoPaciente(app.db, T.ctx, { nome: 'Bia Bloqueada' });
    const c = await novoPaciente(app.db, T.ctx, { nome: 'Clara Anonima' });
    const d = await novoPaciente(app.db, T.ctx, { nome: 'Dani Arquivada' });
    await pedidoDireto(app.db, T, a.id, em('2026-12-07', '09:00'));
    await consultaDireta(app.db, T.ctx, b.id, em('2026-12-07', '10:00'));
    await consultaDireta(app.db, T.ctx, c.id, em('2026-12-07', '11:00'));
    await consultaDireta(app.db, T.ctx, d.id, em('2026-12-07', '12:00'));
    await owner.db.execute(sql`update patients set status = 'bloqueado' where id = ${b.id}`);
    await owner.db.execute(sql`update patients set anonimizado_em = now() where id = ${c.id}`);
    await owner.db.execute(sql`update patients set status = 'arquivado' where id = ${d.id}`);
    const g = googleFalso();
    await rodar(T, g.f);
    expect(resumo(g)).toEqual(['Consulta', 'Consulta', 'Consulta · Dani A.', 'Pedido de consulta (a confirmar)']);
    expect(JSON.stringify([...g.eventos.values()])).not.toMatch(/Ana|Bia|Clara/);
  });

  it('as futuras do titular bloqueado, canceladas pela exclusão, saem do Google na rodada seguinte (RN-636)', async () => {
    const T = await tenantConectado({ enviarNome: true });
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Eva Exclusao' });
    const id = await consultaDireta(app.db, T.ctx, p.id, em('2026-12-10', '10:00'));
    const g = googleFalso();
    await rodar(T, g.f);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update appointments set status = 'cancelada', cancelado_por = 'sistema', cancelada_em = now() where id = ${id}`), app.db);
    expect(await rodar(T, g.f)).toMatchObject({ apagados: 1 });
    expect(g.eventos.size).toBe(0);
  });
});

describe('respostas do Google (RN-617)', () => {
  it('409 no insert vira patch; 404 no patch vira insert; 404 no delete conta como feito', async () => {
    const T = await tenantConectado();
    const p = await novoPaciente(app.db, T.ctx);
    const id = await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    const g = googleFalso();
    // o evento já existe no Google (queda anterior): o insert devolve 409 e o patch resolve
    g.eventos.set(`ndc${id.replaceAll('-', '')}`, { id: `ndc${id.replaceAll('-', '')}`, summary: 'velho' });
    expect(await rodar(T, g.f)).toMatchObject({ inseridos: 0, alterados: 1, falhas: 0 });
    expect(resumo(g)).toEqual(['Consulta']);
    // o evento sumiu do Google: o patch devolve 404 e o insert recria
    g.eventos.clear();
    await withTenant(T.ctx, (tx) => tx.execute(sql`update appointments set inicio = ${em('2026-12-07', '11:00').toISOString()}, fim = ${em('2026-12-07', '12:00').toISOString()} where id = ${id}`), app.db);
    expect(await rodar(T, g.f)).toMatchObject({ inseridos: 1, alterados: 0, falhas: 0 });
    expect(g.eventos.size).toBe(1);
    // cancelada com o evento já apagado no Google: o 404 do delete é "feito"
    g.eventos.clear();
    await withTenant(T.ctx, (tx) => tx.execute(sql`update appointments set status = 'cancelada', cancelado_por = 'nutri', cancelada_em = now() where id = ${id}`), app.db);
    expect(await rodar(T, g.f)).toMatchObject({ apagados: 1, falhas: 0 });
    expect(await linhasDeEventos(T)).toEqual([]);
  });

  it('429, 5xx e rede param a rodada com falha temporária; a série de falhas recomeça só depois de um sucesso (TN-D80)', async () => {
    const T = await tenantConectado();
    const p = await novoPaciente(app.db, T.ctx);
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '14:00'));
    const fora = googleFalso({ falha: () => new Response(null, { status: 503 }) });
    const t1 = new Date('2026-12-05T15:00:00Z');
    expect(await rodar(T, fora.f, t1)).toMatchObject({ inseridos: 0, falhas: 1 });
    expect(fora.chamadas).toHaveLength(1); // a rodada parou na primeira falha
    let c = await conexao(T);
    expect(c).toMatchObject({ estado: 'ativa', ultima_falha_em: t1, falhando_desde: t1, ultimo_envio_em: null });
    const t2 = new Date('2026-12-05T15:02:00Z');
    await rodar(T, googleFalso({ falha: () => new Response(null, { status: 429 }) }).f, t2);
    c = await conexao(T);
    expect(c.falhando_desde).toEqual(t1); // a série segue
    expect(c.ultima_falha_em).toEqual(t2);
    const t3 = new Date('2026-12-05T15:04:00Z');
    await rodar(T, googleFalso().f, t3);
    c = await conexao(T);
    expect(c).toMatchObject({ falhando_desde: null, ultimo_envio_em: t3 });
    const t4 = new Date('2026-12-05T15:06:00Z');
    await withTenant(T.ctx, (tx) => tx.execute(sql`insert into availability_blocks (tenant_id, inicio, fim) values (${T.tenantId}, ${em('2026-12-12', '09:00').toISOString()}, ${em('2026-12-12', '10:00').toISOString()})`), app.db);
    await rodar(T, googleFalso({ falha: () => new Response(null, { status: 500 }) }).f, t4);
    expect((await conexao(T)).falhando_desde).toEqual(t4); // recomeça na segunda série
  });
});

describe('limites da rodada (RN-616, RN-613, RNF-601)', () => {
  it('teto de 300 chamadas: a 301ª fica para a próxima rodada, as mais próximas de hoje primeiro; 2.000 origens sem mudança = nenhuma chamada em ≤ 2 s', async () => {
    const T = await tenantConectado();
    // 2.000 bloqueios de 1 h, a cada 4 h, a partir de amanhã (dentro da janela de um ano)
    await withTenant(
      T.ctx,
      (tx) =>
        tx.execute(sql`insert into availability_blocks (tenant_id, inicio, fim)
          select ${T.tenantId}::uuid, ${em('2026-12-06', '00:00').toISOString()}::timestamptz + (n * interval '4 hours'), ${em('2026-12-06', '00:00').toISOString()}::timestamptz + (n * interval '4 hours') + interval '1 hour'
          from generate_series(0, 1999) n`),
      app.db,
    );
    const g = googleFalso();
    const r1 = await rodar(T, g.f);
    expect(r1).toMatchObject({ inseridos: 300, parouPor: 'teto' });
    // as 300 mais próximas de hoje: a mais distante enviada é a de índice 299
    const datas = [...g.eventos.values()].map((e) => (e.start as { dateTime: string }).dateTime).sort();
    expect(datas[0]).toBe('2026-12-06T00:00:00-03:00');
    let rodadas = 1;
    while ((await rodar(T, g.f)).parouPor === 'teto' && rodadas++ < 10) continue;
    expect(g.eventos.size).toBe(2000);
    g.chamadas.length = 0;
    const t0 = Date.now();
    const r = await rodar(T, g.f);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r).toMatchObject({ inseridos: 0, alterados: 0, apagados: 0, falhas: 0 });
    expect(r.parouPor).toBeUndefined();
    expect(g.chamadas).toEqual([]);
  }, 180_000);

  it('prazo de 120 s com o relógio injetado: para antes de passar dele', async () => {
    const T = await tenantConectado();
    for (const h of [9, 10, 11, 12]) await bloqueio(T, em('2026-12-08', `${String(h).padStart(2, '0')}:00`), em('2026-12-08', `${String(h).padStart(2, '0')}:30`));
    let agora = 0;
    const relogio = () => agora;
    const g = googleFalso({ depoisDoInsert: async () => void (agora += 70_000) }); // cada chamada "demora" 70 s
    const r = await rodar(T, g.f, AGORA, { relogio });
    expect(r.parouPor).toBe('prazo');
    expect(r.inseridos).toBe(2); // 0 s e 70 s passam; aos 140 s para
  });

  it('linha de evento de outra agenda (calendario_id diferente) sai da tabela sem chamar o Google', async () => {
    const T = await tenantConectado();
    await sqlComoWorker(T, sql`insert into google_agenda_eventos (tenant_id, origem, origem_id, calendario_id, google_event_id, conteudo_hash) values (${T.tenantId}, 'consulta', ${randomUUID()}, 'agenda-antiga', 'ndcx', 'h')`);
    const g = googleFalso();
    await rodar(T, g.f);
    expect(g.chamadas).toEqual([]);
    expect(await linhasDeEventos(T)).toEqual([]);
  });
});

describe('concorrência com a conexão (TN-D44, TN-D71)', () => {
  it('a conexão sai de ativa entre a chamada e a gravação: a rodada para (conexao_mudou) sem gravar o hash; o exportar, gravado antes, fica', async () => {
    const T = await tenantConectado({ enviarNome: true });
    const p = await novoPaciente(app.db, T.ctx);
    const id = await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    const g = googleFalso({
      depoisDoInsert: async () => {
        await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'desconectando' where tenant_id = ${T.tenantId}`), app.db);
      },
    });
    const r = await rodar(T, g.f);
    expect(r.parouPor).toBe('conexao_mudou');
    expect(r.inseridos).toBe(0);
    expect(await linhasDeEventos(T)).toEqual([expect.objectContaining({ origem_id: id, conteudo_hash: null, com_nome: true })]);
    expect(await sqlComoWorker(T, sql`select entidade_id from audit_log where entidade = 'google_agenda' and tenant_id = ${T.tenantId}`)).toEqual([{ entidade_id: id }]);
    expect((await conexao(T)).ultimo_envio_em).toBeNull(); // a saúde não é marcada
  });

  it('queda entre a chamada e a gravação, depois cancelamento: a linha de intenção faz o evento sair do Google na rodada seguinte', async () => {
    const T = await tenantConectado();
    const p = await novoPaciente(app.db, T.ctx);
    const id = await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    const g = googleFalso();
    // o insert chega ao Google, mas a resposta se perde (o processo "cai"): erro de rede depois de gravar
    const original = g.f;
    let primeira = true;
    const caindo = (async (u: string | URL | Request, init?: RequestInit) => {
      const r = await original(u, init);
      if (primeira && init?.method === 'POST' && String(u).includes('/events')) {
        primeira = false;
        throw new Error('queda');
      }
      return r;
    }) as unknown as typeof fetch;
    expect(await rodar(T, caindo)).toMatchObject({ inseridos: 0, falhas: 1 });
    expect(g.eventos.size).toBe(1); // existe no Google
    expect(await linhasDeEventos(T)).toEqual([expect.objectContaining({ conteudo_hash: null })]); // a intenção ficou
    await withTenant(T.ctx, (tx) => tx.execute(sql`update appointments set status = 'cancelada', cancelado_por = 'nutri', cancelada_em = now() where id = ${id}`), app.db);
    expect(await rodar(T, g.f)).toMatchObject({ apagados: 1 });
    expect(g.eventos.size).toBe(0);
    expect(await linhasDeEventos(T)).toEqual([]);
  });

  it('conexão desconectando, reconectar ou ausente: a rodada não faz nada nem chama o Google', async () => {
    const T = await tenantConectado();
    const p = await novoPaciente(app.db, T.ctx);
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'desconectando' where tenant_id = ${T.tenantId}`), app.db);
    const g = googleFalso();
    expect(await rodar(T, g.f)).toEqual({ inseridos: 0, alterados: 0, apagados: 0, falhas: 0 });
    expect(g.chamadas).toEqual([]);
    const S = await novoTenant(app.db);
    expect(await rodar(S, g.f)).toEqual({ inseridos: 0, alterados: 0, apagados: 0, falhas: 0 });
  });
});

describe('sincronizarTodos (RN-630) e o log (RN-633)', () => {
  it('enfileira um job por consultório com conexão ativa (singletonKey = tenantId); pula o suspenso, o sem conexão e o em reconexão', async () => {
    const A = await tenantConectado();
    const B = await tenantConectado();
    const suspenso = await tenantConectado();
    const reconectar = await tenantConectado();
    await novoTenant(app.db); // sem conexão
    await owner.db.execute(sql`update tenants set status = 'suspensa' where id = ${suspenso.tenantId}`);
    await sqlComoWorker(reconectar, sql`update google_agenda_conexoes set estado = 'reconectar', motivo = 'token_revogado' where tenant_id = ${reconectar.tenantId}`);
    const send = vi.fn(async () => 'id');
    await sincronizarTodos(app.db, AGORA, { boss: { send } as unknown as PgBoss });
    const enfileirados = send.mock.calls.map((c) => (c as unknown as [string, { tenantId: string }, { singletonKey: string }]));
    for (const T of [A, B]) expect(enfileirados).toContainEqual(['google-agenda', { tenantId: T.tenantId }, { singletonKey: T.tenantId }]);
    const ids = enfileirados.map((c) => c[1].tenantId);
    expect(ids).not.toContain(suspenso.tenantId);
    expect(ids).not.toContain(reconectar.tenantId);
    expect(enfileirados.every((c) => c[0] === 'google-agenda')).toBe(true);
  });

  it('o log da rodada leva só tenantId, contagens e códigos: nunca nome, título, token nem e-mail', async () => {
    const T = await tenantConectado({ enviarNome: true });
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Fabiana Segredo' });
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    const info = vi.spyOn(logger, 'info');
    const warn = vi.spyOn(logger, 'warn');
    const erro = vi.spyOn(logger, 'error');
    await rodar(T, googleFalso().f);
    const tudo = JSON.stringify([...info.mock.calls, ...warn.mock.calls, ...erro.mock.calls]);
    expect(tudo).toContain(T.tenantId);
    // O tenantId é um UUID aleatório (hexadecimal): pode conter "acc" por acaso (~0,7% das rodadas) e reprovar sem vazamento
    // nenhum. O resto do log é que não pode trazer nome, título, token nem e-mail.
    const semTenant = tudo.split(T.tenantId).join('');
    expect(semTenant).not.toMatch(/Fabiana|Segredo|debby@gmail|refresh|acc|Consulta/);
    vi.restoreAllMocks();
  });
});

describe('recusas do Google (RN-619)', () => {
  /** Duas nutricionistas no consultório: um e-mail para cada. */
  async function comDuasNutris() {
    const T = await tenantConectado();
    const outra = randomUUID();
    const email = `colega-${outra.slice(0, 8)}@teste.dev`;
    await app.db.insert(user).values({ id: outra, name: 'Colega', email, appRole: 'nutri', tenantId: T.tenantId });
    const p = await novoPaciente(app.db, T.ctx);
    await consultaDireta(app.db, T.ctx, p.id, em('2026-12-07', '10:00'));
    const meu = (await app.db.select({ e: user.email }).from(user).where(sql`${user.id} = ${T.nutriId}`))[0]!.e;
    return { T, emails: [meu, email] };
  }
  const aviso = (para: string) => emailsNaFila('google_agenda_reconectar', para);

  it('invalid_grant na renovação → reconectar com token_revogado, um e-mail por nutricionista, sem nenhuma chamada de evento', async () => {
    const { T, emails } = await comDuasNutris();
    const g = googleFalso();
    const revogado = (async (u: string | URL | Request, init?: RequestInit) => (String(u) === enderecos.token ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : g.f(u, init))) as unknown as typeof fetch;
    expect(await rodar(T, revogado)).toMatchObject({ parouPor: 'recusa', inseridos: 0 });
    expect(await conexao(T)).toMatchObject({ estado: 'reconectar', motivo: 'token_revogado' });
    expect(g.chamadas).toEqual([]);
    for (const e of emails) {
      const m = await aviso(e);
      expect(m).toHaveLength(1);
      expect(m[0]!.link).toBe('https://app.exemplo.com/painel/configuracoes/google-agenda');
    }
    expect((await conexao(T)).aviso_reconectar_em).toEqual(AGORA);
  });

  it('401 depois da renovação também vai a reconectar; 404 na agenda vira agenda_apagada', async () => {
    const A = await comDuasNutris();
    await rodar(A.T, googleFalso({ falha: () => new Response(null, { status: 401 }) }).f);
    expect(await conexao(A.T)).toMatchObject({ estado: 'reconectar', motivo: 'token_revogado' });
    const B = await comDuasNutris();
    await rodar(B.T, googleFalso({ falha: (m) => (m === 'POST' ? new Response(null, { status: 404 }) : null) }).f);
    expect(await conexao(B.T)).toMatchObject({ estado: 'reconectar', motivo: 'agenda_apagada' });
  });

  it('no máximo um e-mail a cada 24 h: nova recusa dentro de 24 h não avisa; depois de 24 h, avisa', async () => {
    const { T, emails } = await comDuasNutris();
    const revogado = (async (u: string | URL | Request) => (String(u) === enderecos.token ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : new Response(null, { status: 500 }))) as unknown as typeof fetch;
    await rodar(T, revogado);
    // a nutricionista reconectou (a reconexão é dela; aqui o dono do banco repõe o estado) e o Google recusou de novo
    await owner.db.execute(sql`update google_agenda_conexoes set estado = 'ativa', motivo = null where tenant_id = ${T.tenantId}`);
    await rodar(T, revogado, new Date(AGORA.getTime() + 23 * 3_600_000));
    expect(await aviso(emails[0]!)).toHaveLength(1);
    await owner.db.execute(sql`update google_agenda_conexoes set estado = 'ativa', motivo = null where tenant_id = ${T.tenantId}`);
    await rodar(T, revogado, new Date(AGORA.getTime() + 25 * 3_600_000));
    expect(await aviso(emails[0]!)).toHaveLength(2);
  });

  it('a conexão vai a desconectando no meio da recusa: o UPDATE não afeta linha e nenhum e-mail sai', async () => {
    const { T, emails } = await comDuasNutris();
    const g = googleFalso({
      falha: () => {
        // o 401 chega; antes de a rodada gravar a recusa, a nutricionista desconecta (mesmo processo, outra conexão ao banco)
        return new Response(null, { status: 401 });
      },
    });
    const original = g.f;
    const intercalado = (async (u: string | URL | Request, init?: RequestInit) => {
      const r = await original(u, init);
      if (r.status === 401) await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'desconectando' where tenant_id = ${T.tenantId}`), app.db);
      return r;
    }) as unknown as typeof fetch;
    expect(await rodar(T, intercalado)).toMatchObject({ parouPor: 'recusa' });
    expect(await conexao(T)).toMatchObject({ estado: 'desconectando', motivo: null, aviso_reconectar_em: null });
    for (const e of emails) expect(await aviso(e)).toHaveLength(0);
  });

  it('429 e 403 de limite param a rodada sem mudar o estado nem avisar', async () => {
    const { T, emails } = await comDuasNutris();
    await rodar(T, googleFalso({ falha: () => new Response(null, { status: 429 }) }).f);
    await rodar(T, googleFalso({ falha: () => Response.json({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }, { status: 403 }) }).f, new Date(AGORA.getTime() + 120_000));
    expect(await conexao(T)).toMatchObject({ estado: 'ativa', motivo: null });
    for (const e of emails) expect(await aviso(e)).toHaveLength(0);
  });

  it('seis horas de falha: falhando_desde fica conferível pela tela (o mais antigo da série)', async () => {
    const { T } = await comDuasNutris();
    const t0 = new Date('2026-12-05T08:00:00Z');
    await rodar(T, googleFalso({ falha: () => new Response(null, { status: 503 }) }).f, t0);
    await rodar(T, googleFalso({ falha: () => new Response(null, { status: 503 }) }).f, new Date(t0.getTime() + 7 * 3_600_000));
    expect((await conexao(T)).falhando_desde).toEqual(t0);
  });
});
