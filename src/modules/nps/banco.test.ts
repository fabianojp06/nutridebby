import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { consultaRealizada, lerPesquisa, ligarNps, pesquisaDireta, pesquisaExpirada } from '../../../test/nps';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { withTenant, type TenantContext } from '@/db/tenant';
import { dispensarPesquisa, pesquisaAberta, responderPesquisa } from './paciente';

/**
 * PD-135 (spec §9, RN-NPS-03 a RN-NPS-13): a tabela nps_envios no banco — RLS (o paciente só a própria linha; outro paciente,
 * outro consultório, a recepção e o paciente sem login não veem nem gravam), as transições do gatilho nps_envios_regras por
 * papel, o DELETE negado e a regra dos 90 dias sob a trava do titular, também em concorrência. O gatilho recusa com 42501
 * antes dos CHECKs (o 23514 levaria a linha, com o motivo, ao log do Postgres).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const DIA = 86_400_000;
const codigo = (e: unknown): string | undefined => (((e as { cause?: unknown }).cause ?? e) as { code?: string }).code;
const mensagem = (e: unknown): string => (((e as { cause?: unknown }).cause ?? e) as { message?: string }).message ?? '';
const recusa = (texto: RegExp) => (e: unknown) => codigo(e) === '42501' && texto.test(mensagem(e));
const peloGatilho = (e: unknown) => codigo(e) === '42501' && !/row-level security|permission denied/.test(mensagem(e));
const pelaRls = (e: unknown) => codigo(e) === '42501' && /row-level security/.test(mensagem(e));
const semPermissao = (e: unknown) => codigo(e) === '42501' && /permission denied/.test(mensagem(e));
const como = (ctx: TenantContext, q: SQL) => withTenant(ctx, (tx) => tx.execute(q), app.db);
const worker = (T: TenantDeTeste): TenantContext => ({ tenantId: T.tenantId, role: 'worker' });
const recepcao = (T: TenantDeTeste): TenantContext => ({ tenantId: T.tenantId, role: 'recepcao', actorUserId: randomUUID() });
const bloquear = (patientId: string) => owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${patientId}`);

/** Consultório com a pesquisa ligada, um paciente com conta (com a pesquisa aberta) e outro com conta, sem pesquisa. */
async function cenario() {
  const T = await novoTenant(app.db);
  await ligarNps(owner.db, T.tenantId);
  const ana = await pacienteComConta(app.db, T);
  const bia = await pacienteComConta(app.db, T);
  const id = await pesquisaDireta(owner.db, T, ana.paciente.id);
  return { T, ana, bia, id, ctxAna: ctxPaciente(T.tenantId, ana.paciente.id, ana.userId), ctxBia: ctxPaciente(T.tenantId, bia.paciente.id, bia.userId) };
}

describe('nps_envios: o paciente com conta responde ou dispensa a própria pesquisa (RN-NPS-05, RN-NPS-06, RN-NPS-08)', () => {
  it('responde: nota e motivo gravados, respondido_em do relógio do banco; a resposta não muda depois', async () => {
    const C = await cenario();
    expect(await pesquisaAberta(C.ctxAna, { db: app.db })).toMatchObject({ id: C.id });
    expect(await responderPesquisa(C.ctxAna, C.id, { nota: '9', motivo: '  Atendimento ótimo 😀 ' }, { db: app.db })).toEqual({ ok: true });
    const l = await lerPesquisa(owner.db, C.id);
    expect(l).toMatchObject({ status: 'respondida', nota: 9, motivo: 'Atendimento ótimo 😀', dispensado_em: null });
    expect(Math.abs(l!.respondido_em!.getTime() - Date.now())).toBeLessThan(60_000);
    expect(await pesquisaAberta(C.ctxAna, { db: app.db })).toBeNull();
    // de novo (outra aba): fechada; e a linha não muda
    expect(await responderPesquisa(C.ctxAna, C.id, { nota: '2', motivo: null }, { db: app.db })).toEqual({ ok: false, motivo: 'fechada' });
    expect(await dispensarPesquisa(C.ctxAna, C.id, { db: app.db })).toEqual({ ok: false, motivo: 'fechada' });
    await expect(como(C.ctxAna, sql`update nps_envios set nota = 1 where id = ${C.id}`)).rejects.toSatisfy(recusa(/não está mais aberta/));
    expect((await lerPesquisa(owner.db, C.id))?.nota).toBe(9);
  });

  it('"Agora não": dispensada, com dispensado_em do relógio do banco, sem nota nem motivo', async () => {
    const C = await cenario();
    expect(await dispensarPesquisa(C.ctxAna, C.id, { db: app.db })).toEqual({ ok: true });
    expect(await lerPesquisa(owner.db, C.id)).toMatchObject({ status: 'dispensada', nota: null, motivo: null, respondido_em: null });
    expect((await lerPesquisa(owner.db, C.id))?.dispensado_em).toBeInstanceOf(Date);
  });

  it('a validação recusa antes do banco: nota fora de 0 a 10 e motivo acima de 500 caracteres', async () => {
    const C = await cenario();
    for (const nota of ['', '11', '-1', '7.5', 'dez', null]) {
      const r = await responderPesquisa(C.ctxAna, C.id, { nota, motivo: null }, { db: app.db });
      expect(r, String(nota)).toMatchObject({ ok: false, motivo: 'pedido' });
    }
    expect(await responderPesquisa(C.ctxAna, C.id, { nota: '5', motivo: 'x'.repeat(501) }, { db: app.db })).toMatchObject({ ok: false, motivo: 'pedido', erros: { motivo: expect.any(String) } });
    expect(await responderPesquisa(C.ctxAna, C.id, { nota: '0', motivo: 'x'.repeat(500) }, { db: app.db })).toEqual({ ok: true });
  });

  it('o gatilho recusa com 42501 (antes do CHECK) a nota e o motivo inválidos, a coluna fixa e o que não é responder ou dispensar', async () => {
    const C = await cenario();
    const upd = (set: SQL) => como(C.ctxAna, sql`update nps_envios set ${set} where id = ${C.id}`);
    await expect(upd(sql`status = 'respondida', nota = 11`)).rejects.toSatisfy(recusa(/0 a 10/));
    await expect(upd(sql`status = 'respondida', nota = null`)).rejects.toSatisfy(recusa(/0 a 10/));
    await expect(upd(sql`status = 'respondida', nota = 5, motivo = ${'y'.repeat(501)}`)).rejects.toSatisfy(recusa(/500/));
    await expect(upd(sql`status = 'respondida', nota = 5, motivo = ''`)).rejects.toSatisfy(recusa(/500/));
    await expect(upd(sql`expira_em = expira_em + interval '1 day'`)).rejects.toSatisfy(recusa(/coluna fixa/));
    await expect(upd(sql`appointment_id = gen_random_uuid()`)).rejects.toSatisfy(recusa(/coluna fixa/));
    await expect(upd(sql`status = 'expirada'`)).rejects.toSatisfy(recusa(/só responde ou dispensa/));
    await expect(upd(sql`status = 'dispensada', nota = 3`)).rejects.toSatisfy(recusa(/só dispensa/));
    await expect(upd(sql`status = 'respondida', nota = 3, dispensado_em = now()`)).rejects.toSatisfy(recusa(/só grava a nota/));
    // respondido_em mandado pelo cliente é trocado pelo relógio do banco
    await upd(sql`status = 'respondida', nota = 3, respondido_em = '2001-01-01'`);
    expect((await lerPesquisa(owner.db, C.id))!.respondido_em!.getUTCFullYear()).toBeGreaterThan(2020);
  });

  it('depois de expira_em (relógio do banco) o paciente não responde nem dispensa', async () => {
    const C = await cenario();
    const vencida = await pesquisaDireta(owner.db, C.T, C.bia.paciente.id, { enviadoEm: new Date(Date.now() - 20 * DIA), expiraEm: new Date(Date.now() - DIA) });
    expect(await pesquisaAberta(C.ctxBia, { db: app.db })).toBeNull();
    expect(await responderPesquisa(C.ctxBia, vencida, { nota: '8', motivo: null }, { db: app.db })).toEqual({ ok: false, motivo: 'fechada' });
    await expect(como(C.ctxBia, sql`update nps_envios set status = 'respondida', nota = 8 where id = ${vencida}`)).rejects.toSatisfy(recusa(/prazo/));
    await expect(como(C.ctxBia, sql`update nps_envios set status = 'dispensada' where id = ${vencida}`)).rejects.toSatisfy(recusa(/prazo/));
  });

  it('titular bloqueado não responde (a trava e o gatilho conferem o titular ativo)', async () => {
    const C = await cenario();
    await bloquear(C.ana.paciente.id);
    expect(await responderPesquisa(C.ctxAna, C.id, { nota: '8', motivo: null }, { db: app.db })).toEqual({ ok: false, motivo: 'fechada' });
    expect((await lerPesquisa(owner.db, C.id))?.status).toBe('enviada');
  });
});

describe('nps_envios: RLS — só o titular com conta, nunca outro paciente, outro consultório, a recepção ou a sessão sem login (RN-NPS-05, RN-NPS-11)', () => {
  it('outro paciente do mesmo consultório não vê nem muda a pesquisa (0 linhas; o módulo diz "fechada")', async () => {
    const C = await cenario();
    expect((await como(C.ctxBia, sql`select id from nps_envios`)).rows).toEqual([]);
    expect((await como(C.ctxBia, sql`update nps_envios set status = 'dispensada' where id = ${C.id}`)).rowCount).toBe(0);
    expect(await responderPesquisa(C.ctxBia, C.id, { nota: '1', motivo: 'de outro' }, { db: app.db })).toEqual({ ok: false, motivo: 'fechada' });
    expect((await lerPesquisa(owner.db, C.id))?.status).toBe('enviada');
    // e o titular vê só a própria
    expect((await como(C.ctxAna, sql`select id from nps_envios`)).rows).toEqual([{ id: C.id }]);
  });

  it('outro consultório (nutricionista, worker e paciente) não vê nem grava', async () => {
    const C = await cenario();
    const B = await novoTenant(app.db);
    expect((await como(B.ctx, sql`select id from nps_envios where id = ${C.id}`)).rows).toEqual([]);
    expect((await como(worker(B), sql`select id from nps_envios where id = ${C.id}`)).rows).toEqual([]);
    expect((await como(worker(B), sql`update nps_envios set status = 'expirada' where id = ${C.id}`)).rowCount).toBe(0);
    const p = await novoPaciente(app.db, B.ctx);
    await expect(como(worker(B), sql`insert into nps_envios (tenant_id, patient_id, expira_em) values (${C.T.tenantId}, ${C.ana.paciente.id}, now() + interval '1 day')`)).rejects.toSatisfy(pelaRls);
    expect((await como(ctxPaciente(B.tenantId, p.id), sql`select id from nps_envios`)).rows).toEqual([]);
  });

  it('a recepção do consultório não lê nem grava nada (nem a nota): recepcao_negada', async () => {
    const C = await cenario();
    await responderPesquisa(C.ctxAna, C.id, { nota: '10', motivo: 'ótimo' }, { db: app.db });
    expect((await como(recepcao(C.T), sql`select nota, motivo from nps_envios`)).rows).toEqual([]);
    expect((await como(recepcao(C.T), sql`select count(*)::int as n from nps_envios`)).rows).toEqual([{ n: 0 }]);
    expect((await como(recepcao(C.T), sql`update nps_envios set nota = nota`)).rowCount).toBe(0);
    await expect(como(recepcao(C.T), sql`insert into nps_envios (tenant_id, patient_id, expira_em) values (${C.T.tenantId}, ${C.bia.paciente.id}, now() + interval '1 day')`)).rejects.toSatisfy(pelaRls);
    // o aviso da pesquisa (notifications) também fica fora da recepção (TIPOS_FORA_DA_RECEPCAO)
    await owner.db.execute(sql`insert into notifications (tenant_id, patient_id, canal, tipo, agendada_para) values (${C.T.tenantId}, ${C.ana.paciente.id}, 'email', 'nps_pesquisa', now())`);
    expect((await como(recepcao(C.T), sql`select 1 from notifications where tipo = 'nps_pesquisa'`)).rows).toEqual([]);
  });

  it('a sessão de paciente sem login (link, convite) não lê nem a própria pesquisa (paciente_nps_com_conta)', async () => {
    const C = await cenario();
    const semConta: TenantContext = { tenantId: C.T.tenantId, role: 'paciente', patientId: C.ana.paciente.id, semConta: true };
    expect((await como(semConta, sql`select id from nps_envios`)).rows).toEqual([]);
    expect((await como(semConta, sql`update nps_envios set status = 'dispensada' where id = ${C.id}`)).rowCount).toBe(0);
    // o módulo recusa antes do banco
    await expect(responderPesquisa(semConta, C.id, { nota: '1', motivo: null }, { db: app.db })).rejects.toThrow(/com conta/);
  });

  it('a nutricionista lê as pesquisas do consultório e não muda nem cria nenhuma', async () => {
    const C = await cenario();
    expect((await como(C.T.ctx, sql`select id from nps_envios`)).rows).toEqual([{ id: C.id }]);
    await expect(como(C.T.ctx, sql`update nps_envios set status = 'expirada' where id = ${C.id}`)).rejects.toSatisfy(recusa(/transição não permitida/));
    await expect(como(C.T.ctx, sql`update nps_envios set status = 'respondida', nota = 10 where id = ${C.id}`)).rejects.toSatisfy(peloGatilho);
    await expect(como(C.T.ctx, sql`insert into nps_envios (tenant_id, patient_id, expira_em) values (${C.T.tenantId}, ${C.bia.paciente.id}, now() + interval '1 day')`)).rejects.toSatisfy(recusa(/só sai pelo envio automático/));
  });

  it('o paciente não cria pesquisa (paciente_sem_insert), nem para si', async () => {
    const C = await cenario();
    await expect(como(C.ctxBia, sql`insert into nps_envios (tenant_id, patient_id, expira_em) values (${C.T.tenantId}, ${C.bia.paciente.id}, now() + interval '1 day')`)).rejects.toSatisfy(pelaRls);
  });
});

describe('nps_envios: nunca se apaga (RN-NPS-13)', () => {
  it('DELETE e TRUNCATE negados à aplicação: nutricionista, worker, paciente e recepção', async () => {
    const C = await cenario();
    for (const ctx of [C.T.ctx, worker(C.T), C.ctxAna, recepcao(C.T)]) {
      await expect(como(ctx, sql`delete from nps_envios where id = ${C.id}`), ctx.role).rejects.toSatisfy(semPermissao);
    }
    await expect(como(C.T.ctx, sql`truncate nps_envios`)).rejects.toSatisfy((e: unknown) => codigo(e) === '42501');
    expect(await lerPesquisa(owner.db, C.id)).toBeDefined();
  });
});

describe('nps_envios: o envio do worker (RN-NPS-02, RN-NPS-03) — só pela consulta realizada do titular com conta, uma a cada 90 dias', () => {
  it('grava enviado_em e expira_em (14 dias) do relógio do banco, ignorando o valor mandado', async () => {
    const C = await cenario();
    const c = await consultaRealizada(app.db, C.T.ctx, C.bia.paciente.id, new Date(Date.now() - 30 * 3_600_000));
    const { rows } = await como(worker(C.T), sql`insert into nps_envios (tenant_id, patient_id, appointment_id, enviado_em, expira_em) values (${C.T.tenantId}, ${C.bia.paciente.id}, ${c}, '2001-01-01', '2001-01-02') returning id`);
    const l = await lerPesquisa(owner.db, rows[0].id as string);
    expect(Math.abs(l!.enviado_em.getTime() - Date.now())).toBeLessThan(60_000);
    expect(l!.expira_em.getTime() - l!.enviado_em.getTime()).toBe(14 * DIA);
    expect(l!.status).toBe('enviada');
  });

  it('recusa: titular sem conta, bloqueado, consulta não realizada ou de outro titular, sem consulta, pesquisa desligada e nascer respondida', async () => {
    const C = await cenario();
    const semConta = await novoPaciente(app.db, C.T.ctx);
    const fim = new Date(Date.now() - 30 * 3_600_000);
    const ins = (patientId: string, appointmentId: string | null) =>
      como(worker(C.T), sql`insert into nps_envios (tenant_id, patient_id, appointment_id, expira_em) values (${C.T.tenantId}, ${patientId}, ${appointmentId}, now() + interval '1 day')`);
    const daSemConta = await consultaRealizada(app.db, C.T.ctx, semConta.id, fim);
    await expect(ins(semConta.id, daSemConta)).rejects.toSatisfy(recusa(/com conta/));
    const daBia = await consultaRealizada(app.db, C.T.ctx, C.bia.paciente.id, fim);
    await expect(ins(C.bia.paciente.id, null)).rejects.toSatisfy(recusa(/consulta realizada/));
    await expect(ins(C.bia.paciente.id, daSemConta)).rejects.toSatisfy((e: unknown) => codigo(e) === '42501' || codigo(e) === '23503');
    const agendada = await withTenant(C.T.ctx, (tx) => tx.execute(sql`insert into appointments (tenant_id, patient_id, inicio, fim, modalidade, origem) values (${C.T.tenantId}, ${C.bia.paciente.id}, now() + interval '5 days', now() + interval '5 days 1 hour', 'presencial', 'nutri') returning id`), app.db);
    await expect(ins(C.bia.paciente.id, agendada.rows[0].id as string)).rejects.toSatisfy(recusa(/consulta realizada/));
    await expect(
      como(worker(C.T), sql`insert into nps_envios (tenant_id, patient_id, appointment_id, expira_em, status, nota, respondido_em) values (${C.T.tenantId}, ${C.bia.paciente.id}, ${daBia}, now() + interval '1 day', 'respondida', 10, now())`),
    ).rejects.toSatisfy(recusa(/nasce enviada/));
    await owner.db.execute(sql`update tenants set nps_ativado_em = null where id = ${C.T.tenantId}`);
    await expect(ins(C.bia.paciente.id, daBia)).rejects.toSatisfy(recusa(/desligada/));
    await ligarNps(owner.db, C.T.tenantId);
    await bloquear(C.bia.paciente.id);
    await expect(ins(C.bia.paciente.id, daBia)).rejects.toSatisfy(recusa(/titular ativo/));
  });

  it('90 dias: com uma pesquisa enviada há 89 dias, recusa; com a de 91 dias, aceita', async () => {
    const C = await cenario();
    const fim = new Date(Date.now() - 30 * 3_600_000);
    await pesquisaExpirada(owner.db, C.T, C.bia.paciente.id, new Date(Date.now() - 89 * DIA));
    const c = await consultaRealizada(app.db, C.T.ctx, C.bia.paciente.id, fim);
    const ins = (p: string, a: string) => como(worker(C.T), sql`insert into nps_envios (tenant_id, patient_id, appointment_id, expira_em) values (${C.T.tenantId}, ${p}, ${a}, now() + interval '1 day')`);
    await expect(ins(C.bia.paciente.id, c)).rejects.toSatisfy(recusa(/90 dias/));
    const cris = await pacienteComConta(app.db, C.T);
    await pesquisaExpirada(owner.db, C.T, cris.paciente.id, new Date(Date.now() - 91 * DIA));
    await expect(ins(cris.paciente.id, await consultaRealizada(app.db, C.T.ctx, cris.paciente.id, fim))).resolves.toBeDefined();
  });

  it('concorrência: dois envios para o mesmo titular ao mesmo tempo — a trava serializa e só um grava (o outro, 42501 dos 90 dias)', async () => {
    const C = await cenario();
    const fim = new Date(Date.now() - 30 * 3_600_000);
    const c1 = await consultaRealizada(app.db, C.T.ctx, C.bia.paciente.id, fim);
    const c2 = await consultaRealizada(app.db, C.T.ctx, C.bia.paciente.id, new Date(fim.getTime() - 2 * 3_600_000));
    let soltar!: () => void;
    const segura = new Promise<void>((r) => (soltar = r));
    let gravou1!: () => void;
    const primeiroGravou = new Promise<void>((r) => (gravou1 = r));
    const ins = (a: string) => sql`insert into nps_envios (tenant_id, patient_id, appointment_id, expira_em) values (${C.T.tenantId}, ${C.bia.paciente.id}, ${a}, now() + interval '1 day')`;
    const primeiro = withTenant(
      worker(C.T),
      async (tx) => {
        await tx.execute(ins(c1));
        gravou1();
        await segura; // segura a trava (e a linha nova) até o segundo esperar
      },
      app.db,
    );
    await primeiroGravou;
    const segundo = withTenant(worker(C.T), (tx) => tx.execute(ins(c2)), app.db);
    // o segundo fica na trava consultiva do titular
    for (let i = 0; i < 50; i++) {
      const { rows } = await owner.db.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and wait_event = 'advisory'`);
      if (rows[0].n > 0) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    soltar();
    await primeiro;
    await expect(segundo).rejects.toSatisfy(recusa(/90 dias/));
    const { rows } = await owner.db.execute<{ n: number }>(sql`select count(*)::int as n from nps_envios where patient_id = ${C.bia.paciente.id}`);
    expect(rows[0].n).toBe(1);
  });
});

describe('nps_envios: a manutenção do worker (RN-NPS-04) e a anonimização (RN-NPS-13)', () => {
  it('expirar: só com o prazo vencido ou o titular fora; só o status muda', async () => {
    const C = await cenario();
    await expect(como(worker(C.T), sql`update nps_envios set status = 'expirada' where id = ${C.id}`)).rejects.toSatisfy(recusa(/ainda não venceu/));
    await expect(como(worker(C.T), sql`update nps_envios set status = 'expirada', nota = 5 where id = ${C.id}`)).rejects.toSatisfy(recusa(/transição não permitida/));
    await bloquear(C.ana.paciente.id);
    await como(worker(C.T), sql`update nps_envios set status = 'expirada' where id = ${C.id}`);
    expect((await lerPesquisa(owner.db, C.id))?.status).toBe('expirada');
    const vencida = await pesquisaDireta(owner.db, C.T, C.bia.paciente.id, { enviadoEm: new Date(Date.now() - 20 * DIA), expiraEm: new Date(Date.now() - DIA) });
    await como(worker(C.T), sql`update nps_envios set status = 'expirada' where id = ${vencida}`);
    expect((await lerPesquisa(owner.db, vencida))?.status).toBe('expirada');
    // expirada não volta
    await expect(como(worker(C.T), sql`update nps_envios set status = 'enviada' where id = ${vencida}`)).rejects.toSatisfy(peloGatilho);
  });

  it('o motivo só vai a nulo com o titular bloqueado (nutri, na exclusão atendida; worker, na rede) ou anonimizado, e só ele muda', async () => {
    const C = await cenario();
    await responderPesquisa(C.ctxAna, C.id, { nota: '4', motivo: 'texto livre de saúde' }, { db: app.db });
    // titular ativo: nem a nutricionista nem o worker anulam
    await expect(como(worker(C.T), sql`update nps_envios set motivo = null where id = ${C.id}`)).rejects.toSatisfy(recusa(/bloqueado ou anonimizado/));
    await expect(como(C.T.ctx, sql`update nps_envios set motivo = null where id = ${C.id}`)).rejects.toSatisfy(recusa(/exclusão atendida/));
    await bloquear(C.ana.paciente.id);
    // com o titular bloqueado: só o motivo (a nota não muda junto), pela nutricionista
    await expect(como(C.T.ctx, sql`update nps_envios set motivo = null, nota = 10 where id = ${C.id}`)).rejects.toSatisfy(peloGatilho);
    await expect(como(C.T.ctx, sql`update nps_envios set motivo = 'outro' where id = ${C.id}`)).rejects.toSatisfy(peloGatilho);
    await como(C.T.ctx, sql`update nps_envios set motivo = null where id = ${C.id}`);
    expect(await lerPesquisa(owner.db, C.id)).toMatchObject({ status: 'respondida', nota: 4, motivo: null });
    // o worker, com o titular anonimizado (a rede)
    const outra = await cenario();
    await responderPesquisa(outra.ctxAna, outra.id, { nota: 7, motivo: 'sobrou' }, { db: app.db });
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2020-01-01', anonimizado_em = now() where id = ${outra.ana.paciente.id}`);
    await expect(como(worker(outra.T), sql`update nps_envios set motivo = null, nota = 10 where id = ${outra.id}`)).rejects.toSatisfy(peloGatilho);
    await como(worker(outra.T), sql`update nps_envios set motivo = null where id = ${outra.id}`);
    expect(await lerPesquisa(owner.db, outra.id)).toMatchObject({ nota: 7, motivo: null });
  });

  it('a auditoria grava só ids: nenhuma linha do audit_log leva a nota nem o motivo', async () => {
    const C = await cenario();
    await responderPesquisa(C.ctxAna, C.id, { nota: '6', motivo: 'MARCADOR-NPS-AUDIT' }, { db: app.db });
    const { rows } = await owner.db.execute<{ acao: string; entidade: string; actor_user_id: string | null; texto: string }>(
      sql`select acao, entidade, actor_user_id, row_to_json(a)::text as texto from audit_log a where entidade = 'nps' and entidade_id = ${C.id}`,
    );
    expect(rows.map((r) => [r.acao, r.actor_user_id])).toContainEqual(['alterar', C.ana.userId]);
    for (const r of rows) expect(r.texto).not.toContain('MARCADOR-NPS-AUDIT');
  });
});
