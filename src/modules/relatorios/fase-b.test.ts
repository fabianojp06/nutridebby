import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { consultaDireta, em, localPrincipal, novoLocal } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { consultations, finLancamentos } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { listarCategorias, salvarConfiguracoes } from '@/modules/financeiro/configuracoes';
import { criarLancamento } from '@/modules/financeiro/lancamentos';
import { RelatorioSemPermissaoError, type Acesso } from './acesso';
import { relatorioAgenda } from './agenda';
import { relatorioAtendimentos } from './atendimentos';
import { relatorioFinanceiro } from './financeiro';
import { relatorioPacientes } from './pacientes';
import { periodoDaUrl } from './periodo';
import { relatorioPlanos } from './planos';
import { relatorioRanking } from './ranking';

/**
 * Plano 26 (T11a, T11b; RN-482, RN-490, RN-510, RE-D39): a Fase B dos Relatórios — o filtro de local, as previsões de retorno — e
 * a leitura da recepção, no banco de verdade. A recepção vê o mesmo que a nutricionista, menos os bloqueados e anonimizados.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(() => Promise.all([app.pool.end(), owner.pool.end()]));
const agora = new Date('2026-11-20T15:00:00Z');
const tenant = { fuso: 'America/Sao_Paulo' };
const P = periodoDaUrl(new URLSearchParams({ de: '2026-10', ate: '2026-11' }), agora, tenant.fuso).periodo;
const NUTRI: Acesso = { papel: 'nutri', financeiro: true };
const RECEPCAO: Acesso = { papel: 'recepcao', financeiro: true };
const deps = { db: app.db, agora };

let T: TenantDeTeste;
let rec: TenantContext & { role: 'recepcao' };
let L1: string;
let L2: string;
let ana: string;
let bia: string;
const o = (acesso: Acesso, localId: string | null = null) => ({ acesso, localId, por: 'consultas' as const });
const bloquear = (id: string) => owner.pool.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [id]);
const mes = <R extends { mes: string }>(meses: R[], m: string) => meses.find((x) => x.mes === m)!;

beforeAll(async () => {
  T = await novoTenant(app.db);
  const recId = randomUUID();
  await owner.pool.query(`insert into "user" (id, name, email, app_role, tenant_id) values ($1, 'Carla Lima', $2, 'recepcao', $3)`, [recId, `rec-${recId.slice(0, 8)}@teste.dev`, T.tenantId]);
  await withTenant(T.ctx, (tx) => tx.execute(sql`insert into equipe_membros (tenant_id, user_id, papel, financeiro, convidada_por) values (${T.tenantId}, ${recId}, 'recepcao', true, ${T.nutriId})`), app.db);
  rec = { tenantId: T.tenantId, role: 'recepcao', actorUserId: recId, ip: '203.0.113.36' };
  L1 = await localPrincipal(app.db, T.ctx);
  L2 = await novoLocal(app.db, T.ctx, { nome: 'Clínica Centro' });
  ana = (await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza', sexo: 'F' })).id;
  bia = (await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima', sexo: 'F' })).id;
  // outubro: Ana já foi atendida no L2 (retorno depois); novembro: Ana no L1 (realizada e uma marcada) e no L2; Bia no L1
  await consultaDireta(app.db, T.ctx, ana, em('2026-10-05', '09:00'), 60, { status: 'realizada', localId: L2 });
  await consultaDireta(app.db, T.ctx, ana, em('2026-11-03', '09:00'), 60, { status: 'realizada', localId: L1 });
  await consultaDireta(app.db, T.ctx, ana, em('2026-11-10', '09:00'), 60, { status: 'realizada', localId: L2 });
  await consultaDireta(app.db, T.ctx, ana, em('2026-11-25', '09:00'), 60, { status: 'agendada', localId: L1 });
  await consultaDireta(app.db, T.ctx, bia, em('2026-11-05', '10:00'), 60, { status: 'realizada', localId: L1 });
  // um atendimento registrado sem consulta e a previsão de retorno da Ana (do último atendimento com previsão): 27/11
  await withTenant(T.ctx, (tx) => tx.insert(consultations).values({ tenantId: T.tenantId, patientId: ana, data: '2026-11-03', retornoPrevistoEm: '2026-11-27' }), app.db);
  await bloquear(bia);
});

describe('Fase B: o filtro de local (RN-482)', () => {
  it('Pacientes: só quem tem consulta não cancelada no local no período', async () => {
    const todos = await relatorioPacientes(T.ctx, tenant, P, o(NUTRI), deps);
    const noL2 = await relatorioPacientes(T.ctx, tenant, P, o(NUTRI, L2), deps);
    expect(todos.situacao.total).toBe(2);
    expect(noL2.situacao).toEqual({ ativos: 1, arquivados: 0, bloqueados: 0, total: 1 }); // só a Ana esteve no L2
  });

  it('Atendimentos: só as consultas realizadas no local; o atendimento sem consulta fica fora; novo × retorno olha a vida toda', async () => {
    const noL1 = await relatorioAtendimentos(T.ctx, tenant, P, o(NUTRI, L1), deps);
    expect(mes(noL1.meses, '2026-11')).toMatchObject({ consultasRealizadas: 2, atendimentosRegistrados: 0, atendidos: 2 }); // Ana e Bia no L1; o atendimento registrado não tem local
    // a Ana já tinha consulta realizada em outubro (no L2): em novembro, no L1, ela é retorno; a Bia é nova
    expect(mes(noL1.meses, '2026-11')).toMatchObject({ novos: 1, retorno: 1 });
    const geral = await relatorioAtendimentos(T.ctx, tenant, P, o(NUTRI), deps);
    expect(mes(geral.meses, '2026-11').atendimentosRegistrados).toBe(1);
  });

  it('Agenda: as consultas do local; a previsão não tem local — com o filtro, "—" (nulo)', async () => {
    const noL2 = await relatorioAgenda(T.ctx, tenant, P, o(NUTRI, L2), deps);
    expect(mes(noL2.meses, '2026-11')).toMatchObject({ marcadas: 1, realizadas: 1, retornosPrevistos: null, previstosComConsulta: null });
    const todos = await relatorioAgenda(T.ctx, tenant, P, o(NUTRI), deps);
    expect(mes(todos.meses, '2026-11')).toMatchObject({ marcadas: 4, realizadas: 3, retornosPrevistos: 1, previstosComConsulta: 1 }); // Ana: previsão 27/11 e consulta marcada em 25/11
    expect(mes(todos.meses, '2026-10')).toMatchObject({ retornosPrevistos: 0, previstosComConsulta: 0 });
  });

  it('Ranking e Planos: o Ranking por consultas recorta pelo local; Planos aceita o período e ignora o local (a tela o desliga)', async () => {
    const r = await relatorioRanking(T.ctx, tenant, P, o(NUTRI, L2), deps);
    expect(r.linhas.map((l) => [l.nomeRegistro, l.valor])).toEqual([['Ana Souza', 2]]);
    await expect(relatorioPlanos(T.ctx, tenant, P, o(NUTRI), deps)).resolves.toBeDefined();
  });

  it('Financeiro: "Recebido" só das entradas de consulta do local; "Pago" e o resultado sem valor; as saídas não entram', async () => {
    const d = { db: app.db, agora };
    await salvarConfiguracoes(T.ctx, T.tenant, { saldoInicialEm: '2026-01-01', saldoInicial: '0,00', valorConsulta: '250,00' }, d);
    const cats = await listarCategorias(T.ctx, d);
    const cat = (nome: string) => cats.find((c) => c.nome === nome)!.id;
    const consultaL2 = await consultaDireta(app.db, T.ctx, ana, em('2026-11-12', '14:00'), 60, { status: 'realizada', localId: L2 });
    await withTenant(T.ctx, (tx) => tx.insert(finLancamentos).values({ tenantId: T.tenantId, tipo: 'entrada', categoriaId: cat('Consultas'), valorCentavos: 25_000, vencimento: '2026-11-12', pagoEm: '2026-11-12', formaPagamento: 'pix', patientId: ana, appointmentId: consultaL2, criadoPor: T.nutriId }), app.db);
    await criarLancamento(T.ctx, T.tenant, { tipo: 'entrada', valor: '80,00', categoriaId: cat('Outras entradas'), vencimento: '2026-11-14', pagoEm: '2026-11-14', forma: 'pix' }, d); // sem consulta: fora do filtro
    await criarLancamento(T.ctx, T.tenant, { tipo: 'saida', valor: '100,00', categoriaId: cat('Material e insumos'), vencimento: '2026-11-13', pagoEm: '2026-11-13', forma: 'pix' }, d);
    const sem = await relatorioFinanceiro(T.ctx, tenant, P, o(NUTRI), deps);
    const comLocal = await relatorioFinanceiro(T.ctx, tenant, P, o(NUTRI, L2), deps);
    expect(sem.configurado && mes(sem.meses, '2026-11')).toMatchObject({ recebido: 33000, pago: 10000 });
    expect(comLocal.configurado && mes(comLocal.meses, '2026-11').recebido).toBe(25000); // só a entrada ligada à consulta do L2
    expect(comLocal.configurado && mes(comLocal.meses, '2026-11').pago).toBeNull();
    expect(comLocal.configurado && comLocal.porCategoria.saidas).toEqual([]);
  });

  it('local que não é um id → RangeError (erro de programação)', async () => {
    await expect(relatorioAgenda(T.ctx, tenant, P, o(NUTRI, 'abc'), deps)).rejects.toThrow(RangeError);
  });
});

describe('a recepção nos Relatórios (RN-480, RN-483, RN-490, RN-510, RE-D39)', () => {
  it('as seções da recepção: Atendimentos, Planos e Ranking recusados antes da transação; o contexto da nutricionista não serve ao acesso dela', async () => {
    for (const fn of [relatorioAtendimentos, relatorioPlanos, relatorioRanking] as const) {
      await expect(fn(rec, tenant, P, o(RECEPCAO), deps)).rejects.toBeInstanceOf(RelatorioSemPermissaoError);
    }
    await expect(relatorioPacientes(T.ctx, tenant, P, o(RECEPCAO), deps)).rejects.toBeInstanceOf(RelatorioSemPermissaoError);
  });

  it('Pacientes: sem a linha de bloqueados, o total só do que ela vê; a nutricionista vê o bloqueado', async () => {
    const dela = await relatorioPacientes(rec, tenant, P, o(RECEPCAO), deps);
    const nutri = await relatorioPacientes(T.ctx, tenant, P, o(NUTRI), deps);
    expect('bloqueados' in dela.situacao).toBe(false);
    expect(dela.situacao.total).toBe(1);
    expect(nutri.situacao).toMatchObject({ ativos: 1, bloqueados: 1, total: 2 });
  });

  it('Agenda: "Retornos" e as previsões pelas funções SECURITY DEFINER, iguais às da nutricionista para os pacientes visíveis', async () => {
    const dela = await relatorioAgenda(rec, tenant, P, o(RECEPCAO), deps);
    const nutri = await relatorioAgenda(T.ctx, tenant, P, o(NUTRI), deps);
    const nov = (r: typeof dela) => mes(r.meses, '2026-11');
    // a Bia (bloqueada) sai da leitura da recepção: 1 marcada e 1 realizada a menos, e o retorno da Ana continua
    expect(nov(dela).marcadas).toBe(nov(nutri).marcadas - 1);
    expect(nov(dela).realizadas).toBe(nov(nutri).realizadas - 1);
    expect(nov(dela).retornos).toBe(nov(nutri).retornos); // a Bia era "primeira consulta": não muda os retornos
    expect(nov(dela).retornos).toBeGreaterThan(0); // sem a função, a leitura de `consultations` voltaria vazia e todo retorno seria "primeira"
    expect(nov(dela).retornosPrevistos).toBe(1);
    expect(nov(dela).previstosComConsulta).toBe(1);
    expect(mes(dela.meses, '2026-10').retornos).toBe(mes(nutri.meses, '2026-10').retornos);
  });

  it('Financeiro com a permissão lê; sem a permissão (tirada no banco) a RLS devolve "não configurado", sem erro', async () => {
    const comPermissao = await relatorioFinanceiro(rec, tenant, P, o(RECEPCAO), deps);
    expect(comPermissao.configurado).toBe(true);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update equipe_membros set financeiro = false where user_id = ${rec.actorUserId}`), app.db);
    const sem = await relatorioFinanceiro(rec, tenant, P, o(RECEPCAO), deps);
    expect(sem).toEqual({ configurado: false });
    await withTenant(T.ctx, (tx) => tx.execute(sql`update equipe_membros set financeiro = true where user_id = ${rec.actorUserId}`), app.db);
  });
});
