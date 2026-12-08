import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { consultaDireta, em, localPrincipal, novoLocal, pedidoDireto, chaveDosPedidos, tenantAgenda } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { NotificationRow } from '@/db/schema';
import { chaveDosLinks } from './link-consulta';
import { emailDaNotificacao } from '@/modules/notificacoes/mensagens';
import { patients, tenants, appointments, auditLog, availabilityBlocks, consultations, notifications } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { RECEPCAO_LIBERADO } from '@/db/rls-guard';
import { cancelarConsulta } from './cancelamento';
import { agendarPelaNutri, buscarConsulta, ConsultaError, consultasDoPaciente, moverConsulta, type TenantAgenda } from './consultas';
import { haBloqueioNoHorario, listarBloqueios, lerBloqueiosSemMotivo } from './disponibilidade';
import { agendaParaImprimir } from './impressao';
import { FUNCOES_DA_RECEPCAO } from './papel';
import { registrarPresenca } from './presenca';
import { abaDeSolicitacoes, aceitarSolicitacao, listarSolicitacoes, PedidoMudouError, recusarSolicitacao } from './solicitacoes';
import { agendaDoPeriodo, lerFiltros } from './visoes';
import { locaisDoPainel } from './locais';

/**
 * Plano 26 (T10, RN-509, RN-510, RE-D44, RE-D59, RE-D62): a agenda na sessão da recepção, no banco de verdade (a RLS e os
 * gatilhos dela). A guarda de fonte no fim fecha as listas: quem chama `exigirEquipe` está em FUNCOES_DA_RECEPCAO e vice-versa,
 * e nenhuma delas lê tabela negada à recepção.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(() => Promise.all([app.pool.end(), owner.pool.end()]));

let T: TenantDeTeste;
let tenant: TenantAgenda;
let rec: TenantContext & { role: 'recepcao' };
let local: string;
let ana: string;
const agora = new Date('2026-11-20T15:00:00Z');
const dia = (d: number, h: number) => em(`2026-11-${String(d).padStart(2, '0')}`, `${String(h).padStart(2, '0')}:00`);
const deps = { db: app.db, now: agora };
const lido = <R>(fn: (tx: Parameters<Parameters<typeof withTenant>[1]>[0]) => Promise<R>) => withTenant(T.ctx, fn, app.db);
const bloquear = (id: string) => owner.pool.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [id]);
const erro = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as Error);

beforeAll(async () => {
  T = await novoTenant(app.db);
  tenant = tenantAgenda(T);
  const recId = randomUUID();
  await owner.pool.query(`insert into "user" (id, name, email, app_role, tenant_id) values ($1, 'Carla Lima', $2, 'recepcao', $3)`, [recId, `rec-${recId.slice(0, 8)}@teste.dev`, T.tenantId]);
  await withTenant(T.ctx, (tx) => tx.execute(sql`insert into equipe_membros (tenant_id, user_id, papel, convidada_por) values (${T.tenantId}, ${recId}, 'recepcao', ${T.nutriId})`), app.db);
  rec = { tenantId: T.tenantId, role: 'recepcao', actorUserId: recId, ip: '203.0.113.36' };
  local = await localPrincipal(app.db, T.ctx);
  ana = (await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' })).id;
});

const entrada = (patientId: string, d: number, h: number, extra: Record<string, unknown> = {}) => ({ patientId, data: `2026-11-${String(d).padStart(2, '0')}`, hora: `${String(h).padStart(2, '0')}:00`, duracaoMin: 60, localId: local, ...extra });

describe('marcar, mover e cancelar pela recepção (RN-509)', () => {
  it('marca, move e cancela com o ator dela no audit_log; o cancelamento é "pelo consultório" e ignora o motivo', async () => {
    const r = await agendarPelaNutri(rec, tenant, entrada(ana, 25, 9), deps);
    const [c] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, r.id)));
    expect([c.status, c.origem]).toEqual(['agendada', 'nutri']);
    await moverConsulta(rec, tenant, r.id, entrada(ana, 25, 10), deps);
    const [movida] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, r.id)));
    expect(movida.inicio).toEqual(dia(25, 10));
    await cancelarConsulta(rec, tenant, r.id, { por: 'nutri', motivo: 'motivo que a recepção digitou' }, { db: app.db, now: agora });
    const [cancelada] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, r.id)));
    expect([cancelada.status, cancelada.canceladoPor, cancelada.motivoCancelamento]).toEqual(['cancelada', 'nutri', null]);
    const trilha = await lido((tx) => tx.select().from(auditLog).where(and(eq(auditLog.entidade, 'agenda'), eq(auditLog.entidadeId, r.id))));
    expect(trilha.length).toBeGreaterThanOrEqual(3);
    expect(new Set(trilha.map((l) => l.actorUserId))).toEqual(new Set([rec.actorUserId]));
  });

  it('paciente bloqueado: não marca ("Selecione o paciente"), nem enxerga a consulta dele (não encontrada)', async () => {
    const b = (await novoPaciente(app.db, T.ctx)).id;
    const consulta = await consultaDireta(app.db, T.ctx, b, dia(26, 9));
    await bloquear(b);
    await expect(agendarPelaNutri(rec, tenant, entrada(b, 26, 14), deps)).rejects.toMatchObject({ name: 'PacienteNaoEncontradoError' });
    expect(await buscarConsulta(rec, consulta, app.db)).toBeNull();
    await expect(moverConsulta(rec, tenant, consulta, entrada(b, 26, 15), deps)).rejects.toMatchObject({ name: 'ConsultaNaoEncontradaError' });
    await expect(registrarPresenca(rec, consulta, 'faltou', deps)).rejects.toMatchObject({ name: 'ConsultaNaoEncontradaError' });
  });

  it('a lista da paciente (consultasDoPaciente) traz as dela, sem a chave do motivo do cancelamento', async () => {
    const p = (await novoPaciente(app.db, T.ctx)).id;
    await consultaDireta(app.db, T.ctx, p, dia(27, 9), 60, { status: 'cancelada', canceladoPor: 'nutri', canceladaEm: agora, motivoCancelamento: 'segredo da nutricionista' });
    const lista = await consultasDoPaciente(rec, p, 100, app.db);
    expect(lista).toHaveLength(1);
    expect(JSON.stringify(lista)).not.toContain('segredo');
    expect(Object.keys(lista[0])).not.toContain('motivoCancelamento');
  });
});

describe('"Faltou" pela recepção (RN-509, RE-D62)', () => {
  it('depois do início e sem atendimento: ok; "Realizada" recusada antes da transação; antes do início, recusada', async () => {
    const c = await consultaDireta(app.db, T.ctx, ana, dia(10, 9));
    expect(await erro(registrarPresenca(rec, c, 'realizada', deps))).toBeInstanceOf(ConsultaError);
    const [intacta] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, c)));
    expect(intacta.status).toBe('agendada');
    await registrarPresenca(rec, c, 'faltou', deps);
    const [f] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, c)));
    expect(f.status).toBe('faltou');
    const futura = await consultaDireta(app.db, T.ctx, ana, dia(29, 9));
    expect(await erro(registrarPresenca(rec, futura, 'faltou', deps))).toBeInstanceOf(ConsultaError);
  });

  it('com atendimento iniciado e a consulta ainda "agendada": "Esta consulta tem um atendimento registrado." e nada gravado', async () => {
    const c = await consultaDireta(app.db, T.ctx, ana, dia(11, 9));
    await withTenant(T.ctx, (tx) => tx.insert(consultations).values({ tenantId: T.tenantId, patientId: ana, appointmentId: c, data: '2026-11-11' }), app.db);
    const e = await erro(registrarPresenca(rec, c, 'faltou', deps));
    expect(e).toBeInstanceOf(ConsultaError);
    expect((e as ConsultaError).erros.geral).toBe('Esta consulta tem um atendimento registrado.');
    const [x] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, c)));
    expect(x.status).toBe('agendada');
  });

  it('"Realizada" não se corrige para "Faltou" pela recepção, e a nutricionista continua podendo registrar as duas', async () => {
    const c = await consultaDireta(app.db, T.ctx, ana, dia(12, 9), 60, { status: 'realizada' });
    expect(await erro(registrarPresenca(rec, c, 'faltou', deps))).toBeInstanceOf(ConsultaError);
    const d = await consultaDireta(app.db, T.ctx, ana, dia(13, 9));
    await registrarPresenca(T.ctx, d, 'realizada', deps);
    const [x] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, d)));
    expect(x.status).toBe('realizada');
  });
});

describe('bloqueios, agenda e impressão sem o motivo (RN-509, RN-510)', () => {
  it('lerBloqueiosSemMotivo e haBloqueioNoHorario: nenhuma chave `motivo`; o motivo continua para a nutricionista', async () => {
    await withTenant(T.ctx, (tx) => tx.insert(availabilityBlocks).values({ tenantId: T.tenantId, inicio: dia(16, 12), fim: dia(16, 14), motivo: 'consulta médica pessoal' }), app.db);
    const de = dia(16, 0);
    const ate = dia(17, 0);
    const semMotivo = await withTenant(rec, (tx) => lerBloqueiosSemMotivo(tx, de, ate), app.db);
    expect(semMotivo).toHaveLength(1);
    expect(Object.keys(semMotivo[0]).sort()).toEqual(['fim', 'id', 'inicio']);
    expect(await haBloqueioNoHorario(rec, { inicio: dia(16, 13), fim: dia(16, 14) }, app.db)).toBe(true);
    expect(await haBloqueioNoHorario(rec, { inicio: dia(16, 8), fim: dia(16, 9) }, app.db)).toBe(false);
    expect((await listarBloqueios(T.ctx, de, ate, app.db))[0].motivo).toBe('consulta médica pessoal');
  });

  it('agendaDoPeriodo: bloqueio sem motivo, "Primeira consulta"/"Retorno" pelas funções (não tudo "Primeira"), previsão de retorno e sem aniversário', async () => {
    const p = (await novoPaciente(app.db, T.ctx, { nome: 'Paula Retorno', dataNascimento: '1990-11-17' })).id;
    await consultaDireta(app.db, T.ctx, p, dia(2, 9), 60, { status: 'realizada' }); // atendimento anterior → a próxima é retorno
    const proxima = await consultaDireta(app.db, T.ctx, p, dia(18, 9));
    const f = lerFiltros({ visao: 'semana', data: '2026-11-18', aniversario: '1', retorno: '1' }, '2026-11-18');
    const a = await agendaDoPeriodo(rec, tenant, f, { db: app.db, agora });
    const item = a.itens.find((i) => i.id === proxima);
    expect(item?.tipoConsulta).toBe('retorno');
    expect(a.aniversarios).toEqual([]); // o marcador de aniversário é da nutricionista
    expect(JSON.stringify(a.bloqueios)).not.toContain('consulta médica');
    const dela = await agendaDoPeriodo(T.ctx, tenant, f, { db: app.db, agora });
    expect(dela.itens.find((i) => i.id === proxima)?.tipoConsulta).toBe('retorno'); // a mesma resposta da nutricionista
    const [{ n }] = (await owner.pool.query<{ n: string }>(`select count(*) n from availability_blocks where tenant_id = $1`, [T.tenantId])).rows;
    expect(Number(n)).toBeGreaterThan(0);
  });

  it('agendaParaImprimir pela recepção grava o `exportar` com o ator dela e sai com "Bloqueado" sem motivo', async () => {
    const out = await agendaParaImprimir(rec, tenant, lerFiltros({ visao: 'dia', data: '2026-11-16' }, '2026-11-16'), { db: app.db, agora });
    expect(JSON.stringify(out)).not.toContain('consulta médica');
    expect(out.dias[0].linhas.some((l) => 'bloqueado' in l)).toBe(true);
    const ex = await lido((tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'exportar'), eq(auditLog.entidade, 'agenda'))));
    expect(ex.some((l) => l.actorUserId === rec.actorUserId)).toBe(true);
  });

  it('locaisDoPainel: sem o link da sala para a recepção (e `comSala` diz que há); a nutricionista o recebe', async () => {
    await novoLocal(app.db, T.ctx, { nome: 'Sala online', tipo: 'online', linkSala: 'https://sala.exemplo.test/secreta' });
    const dela = await locaisDoPainel(rec, { db: app.db });
    expect(dela.every((l) => l.linkSala === null)).toBe(true);
    expect(dela.find((l) => l.nome === 'Sala online')?.comSala).toBe(true);
    expect(JSON.stringify(dela)).not.toContain('secreta');
    expect((await locaisDoPainel(T.ctx, { db: app.db })).find((l) => l.nome === 'Sala online')?.linkSala).toBe('https://sala.exemplo.test/secreta');
  });

  it('marcar online sem informar o link herda a sala no servidor, sem a sala ter ido à tela da recepção', async () => {
    const online = await novoLocal(app.db, T.ctx, { tipo: 'online', linkSala: 'https://sala.exemplo.test/herdada' });
    const r = await agendarPelaNutri(rec, tenant, entrada(ana, 24, 15, { localId: online }), deps);
    const [c] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, r.id)));
    expect(c.linkOnline).toBe('https://sala.exemplo.test/herdada');
  });
});

describe('o link da chamada não chega à recepção (revisão RLS #1)', () => {
  it('buscarConsulta, listas e agenda devolvem linkOnline nulo para ela; mover sem informar link mantém o que estava; a nutricionista o lê', async () => {
    const online = await novoLocal(app.db, T.ctx, { tipo: 'online', linkSala: 'https://sala.exemplo.test/fixa-2' });
    const c = await consultaDireta(app.db, T.ctx, ana, dia(28, 9), 60, { localId: online, modalidade: 'online', linkOnline: 'https://chamada.exemplo.test/so-desta' });
    expect((await buscarConsulta(rec, c, app.db))?.linkOnline).toBeNull();
    expect((await buscarConsulta(T.ctx, c, app.db))?.linkOnline).toBe('https://chamada.exemplo.test/so-desta');
    expect((await consultasDoPaciente(rec, ana, 100, app.db)).every((x) => x.linkOnline === null)).toBe(true);
    const ag = await agendaDoPeriodo(rec, tenant, lerFiltros({ visao: 'semana', data: '2026-11-28' }, '2026-11-20'), { db: app.db, agora });
    expect(ag.itens.every((i) => i.linkOnline === null)).toBe(true);
    await moverConsulta(rec, tenant, c, entrada(ana, 28, 10, { localId: online, linkOnline: '' }), deps);
    const [x] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, c)));
    expect(x.linkOnline).toBe('https://chamada.exemplo.test/so-desta');
  });
});

describe('"Consulta marcada" da recepção não leva a sala online (RE-D37, revisão RLS #3)', () => {
  const avisos = (id: string) => lido((tx) => tx.select({ canal: notifications.canal }).from(notifications).where(and(eq(notifications.appointmentId, id), eq(notifications.tipo, 'consulta_marcada'))));

  it('a recepção marca consulta ONLINE sem o aviso "Consulta marcada" (e-mail e push); presencial avisa; a nutricionista avisa nos dois', async () => {
    const online = await novoLocal(app.db, T.ctx, { tipo: 'online', linkSala: 'https://sala.exemplo.test/aviso' });
    const futuro = (d: number, h: number) => ({ ...entrada(ana, d, h), data: `2026-12-${String(d).padStart(2, '0')}` });
    const daRecepcaoOnline = await agendarPelaNutri(rec, tenant, { ...futuro(10, 9), localId: online }, deps);
    expect(await avisos(daRecepcaoOnline.id)).toEqual([]);
    const daRecepcaoPresencial = await agendarPelaNutri(rec, tenant, futuro(10, 11), deps);
    expect((await avisos(daRecepcaoPresencial.id)).map((a) => a.canal).sort()).toEqual(['email', 'push']);
    const daNutriOnline = await agendarPelaNutri(T.ctx, tenant, { ...futuro(10, 14), localId: online }, deps);
    expect((await avisos(daNutriOnline.id)).map((a) => a.canal).sort()).toEqual(['email', 'push']);
    // remarcar pela recepção a consulta online também não avisa; a da nutricionista segue avisando
    await moverConsulta(rec, tenant, daRecepcaoOnline.id, { ...futuro(11, 9), localId: online }, deps);
    expect(await avisos(daRecepcaoOnline.id)).toEqual([]);
    await moverConsulta(T.ctx, tenant, daNutriOnline.id, { ...futuro(11, 14), localId: online }, deps);
    expect((await avisos(daNutriOnline.id)).length).toBeGreaterThanOrEqual(2);
  });
});

describe('marcador de quem criou a consulta (RE-D37, R-500)', () => {
  const futuro = (d: number, h: number) => ({ ...entrada(ana, d, h), data: `2027-01-${String(d).padStart(2, '0')}` });
  const marcador = async (id: string) => (await owner.pool.query<{ m: boolean | null }>('select criado_por_recepcao as m from appointments where id = $1', [id])).rows[0].m;
  const deps2 = { appUrl: 'https://app.exemplo.com', chaveLinks: chaveDosLinks(Buffer.alloc(32, 7)) };
  const emailDe = async (id: string, tipo: string) => {
    const [consulta] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, id)));
    const [paciente] = await lido((tx) => tx.select().from(patients).where(eq(patients.id, ana)));
    const [tn] = await lido((tx) => tx.select().from(tenants).where(eq(tenants.id, T.tenantId)));
    const c = { n: { tipo, conteudoSelado: null } as NotificationRow, paciente, consulta, tenant: tn, agora: new Date('2026-12-31T00:00:00Z') };
    return emailDaNotificacao(c, deps2) as { local?: string | null; link?: string | null; modalidade: string } | null;
  };

  it('o gatilho marca só a sessão da recepção; a nutricionista nunca nasce marcada; a remarcação pela recepção mantém o marcador', async () => {
    const online = await novoLocal(app.db, T.ctx, { tipo: 'online', linkSala: 'https://sala.exemplo.test/marcador' });
    const daRecepcao = await agendarPelaNutri(rec, tenant, { ...futuro(12, 9), localId: online }, deps);
    const daNutri = await agendarPelaNutri(T.ctx, tenant, { ...futuro(12, 14), localId: online }, deps);
    expect(await marcador(daRecepcao.id)).toBe(true);
    expect(await marcador(daNutri.id)).toBeNull();
    await moverConsulta(rec, tenant, daRecepcao.id, { ...futuro(13, 9), localId: online }, deps);
    expect(await marcador(daRecepcao.id)).toBe(true);
    // a nutricionista que remarca a consulta da recepção não a "desmarca" e a dela não vira marcada
    await moverConsulta(T.ctx, tenant, daRecepcao.id, { ...futuro(14, 9), localId: online }, deps);
    await moverConsulta(T.ctx, tenant, daNutri.id, { ...futuro(14, 14), localId: online }, deps);
    expect(await marcador(daRecepcao.id)).toBe(true);
    expect(await marcador(daNutri.id)).toBeNull();
  });

  it('nenhuma sessão liga ou grava o marcador à mão; a recepção não o muda; o false não grava', async () => {
    const id = await consultaDireta(app.db, T.ctx, ana, dia(21, 9), 60, { criadoPorRecepcao: true } as never);
    expect(await marcador(id)).toBeNull(); // a nutricionista não nasce marcada, mesmo pedindo
    await lido((tx) => tx.execute(sql`update appointments set criado_por_recepcao = true where id = ${id}`));
    expect(await marcador(id)).toBeNull(); // nem vira marcada no UPDATE
    const marcada = (await agendarPelaNutri(rec, tenant, futuro(15, 9), deps)).id;
    await expect(withTenant(rec, (tx) => tx.execute(sql`update appointments set criado_por_recepcao = null where id = ${marcada}`), app.db)).rejects.toThrow();
    expect(await marcador(marcada)).toBe(true);
    await owner.pool.query('update appointments set criado_por_recepcao = false where id = $1', [marcada]); // o gatilho ignora; o CHECK é a segunda trava
    expect(await marcador(marcada)).toBe(true);
    // a nutricionista pode limpar (única via de limpeza, sem tela)
    await lido((tx) => tx.execute(sql`update appointments set criado_por_recepcao = null where id = ${marcada}`));
    expect(await marcador(marcada)).toBeNull();
  });

  it('lembretes de 24 h e 2 h: consulta marcada pela recepção sai sem o link da sala; a da nutricionista leva', async () => {
    const online = await novoLocal(app.db, T.ctx, { tipo: 'online', linkSala: 'https://sala.exemplo.test/lembrete' });
    const daRecepcao = await agendarPelaNutri(rec, tenant, { ...futuro(18, 9), localId: online }, deps);
    const daNutri = await agendarPelaNutri(T.ctx, tenant, { ...futuro(18, 14), localId: online }, deps);
    for (const tipo of ['lembrete_24h', 'lembrete_2h', 'consulta_marcada']) {
      const marcada = await emailDe(daRecepcao.id, tipo);
      expect(marcada?.modalidade, tipo).toBe('online');
      expect(marcada?.local ?? null, tipo).toBeNull();
      expect((await emailDe(daNutri.id, tipo))?.local, tipo).toBe('https://sala.exemplo.test/lembrete');
    }
  });
});

describe('Solicitações pela recepção (RE-D59)', () => {
  it('lista só os pedidos de paciente cadastrado, aceita e recusa com o ator dela; o motivo da recusa não é gravado; a pessoa nova não é dela', async () => {
    await chaveDosPedidos(app.db, T, true);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const pedido = await pedidoDireto(app.db, T, p, dia(30, 9));
    const outro = await pedidoDireto(app.db, T, p, dia(30, 11));
    const nova = { ...tenant, antecedenciaMinH: 12 };
    const fila = await listarSolicitacoes(rec, nova, { db: app.db, agora });
    expect(fila.map((f) => f.tipo)).toEqual(['consulta', 'consulta']);
    expect(fila.every((f) => f.origem === null)).toBe(true);
    expect(await abaDeSolicitacoes(rec, { ...nova, agendaConfirmarPedidos: true }, { db: app.db, agora })).toBe(2);
    await aceitarSolicitacao(rec, nova, { tipo: 'consulta', id: pedido }, { db: app.db, agora });
    await recusarSolicitacao(rec, nova, { tipo: 'consulta', id: outro, motivo: 'texto que não deve ser gravado' }, { db: app.db, agora });
    const [a] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, pedido)));
    const [r] = await lido((tx) => tx.select().from(appointments).where(eq(appointments.id, outro)));
    expect([a.status, r.status, r.canceladoPor, r.motivoCancelamento]).toEqual(['agendada', 'cancelada', 'pedido_recusado', null]);
    await expect(aceitarSolicitacao(rec, nova, { tipo: 'pessoa_nova', id: randomUUID() }, { db: app.db, agora })).rejects.toBeInstanceOf(PedidoMudouError);
    await expect(recusarSolicitacao(rec, nova, { tipo: 'pessoa_nova', id: randomUUID() }, { db: app.db, agora })).rejects.toBeInstanceOf(PedidoMudouError);
  });
});

describe('guarda de fonte: FUNCOES_DA_RECEPCAO (RE-D58, RE-D62)', () => {
  const RAIZ = path.resolve('src/modules/agenda');
  const arquivos = readdirSync(RAIZ).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'papel.ts');
  const chamam = (f: string) => {
    const fonte = readFileSync(path.join(RAIZ, f), 'utf8');
    // cada `export async function nome(…) {` / `export function` com `exigirEquipe(` no corpo (até a próxima `export `)
    const partes = fonte.split(/\n(?=export (?:async )?function )/);
    return partes.flatMap((p) => {
      const m = /^export (?:async )?function (\w+)/.exec(p);
      return m && /\bexigirEquipe\(/.test(p) ? [`${f}#${m[1]}`] : [];
    });
  };
  it('toda função que chama exigirEquipe está na lista, e toda da lista a chama (as outras continuam só da nutricionista)', () => {
    const achadas = arquivos.flatMap(chamam).sort();
    expect(achadas).toEqual([...FUNCOES_DA_RECEPCAO].sort());
  });

  it('nenhuma função da lista lê tabela negada à recepção (vazio calado não é recusa)', () => {
    const liberadas = new Set(Object.keys(RECEPCAO_LIBERADO));
    const tabelasNegadas = ['consultations', 'signed_documents', 'patient_tags', 'patient_tag_links', 'exam_submissions', 'questionario_envios', 'questionario_modelos', 'public_booking_requests', 'aniversario_autorizacoes', 'whatsapp_conexoes'];
    for (const t of tabelasNegadas) expect(liberadas.has(t), `${t} deveria ser negada`).toBe(false);
    const problemas: string[] = [];
    for (const f of arquivos) {
      const fonte = readFileSync(path.join(RAIZ, f), 'utf8');
      const partes = fonte.split(/\n(?=export (?:async )?function )/);
      for (const p of partes) {
        const m = /^export (?:async )?function (\w+)/.exec(p);
        if (!m || !FUNCOES_DA_RECEPCAO.includes(`${f}#${m[1]}`)) continue;
        // o ramo da recepção usa a função SECURITY DEFINER; o que lê a tabela negada fica no ramo da nutricionista (marcado `!recepcao`/`recepcao ?`)
        for (const t of tabelasNegadas) {
          const re = new RegExp(`from\\((?:${t.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())}|publicBookingRequests)\\)`);
          if (re.test(p) && !/recepcao/.test(p)) problemas.push(`${f}#${m[1]} lê ${t} sem ramo da recepção`);
        }
      }
    }
    expect(problemas).toEqual([]);
  });
});
