import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import type { Db } from '@/db/client';
import * as schema from '@/db/schema';
import { adminActions, assinaturaAvisos, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import { diaDoCiclo, FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { rodarMotor } from '@/modules/assinatura/motor';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import { definirAssinatura, pacientesAtivosDoConsultorio, retomarCiclo } from './assinatura';

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

const admin = () => randomUUID();
const leitura = async (tenantId: string) => (await app.db.select().from(tenants).where(eq(tenants.id, tenantId)))[0];
const acoes = async (tenantId: string) => (await app.db.select().from(adminActions).where(eq(adminActions.alvoTenantId, tenantId))).filter((a) => a.acao === 'definir_assinatura');

async function com30Ativos(tenantId: string, ctx: Parameters<typeof withTenant>[0]) {
  const marca = randomUUID().slice(0, 8);
  await withTenant(
    ctx,
    (tx) =>
      tx.execute(sql`insert into patients (tenant_id, nome, data_nascimento, sexo, email)
        select ${tenantId}, 'Paciente ' || g, '1990-01-01', 'F', 'a' || g || '-' || ${marca} || '@ex.com' from generate_series(1, 30) g`),
    app.db,
  );
}

describe('definirAssinatura (E1-07)', () => {
  it('marca ativa/essencial e grava a ação com o alvo', async () => {
    const T = await novoTenant(app.db);
    const a = admin();
    expect(await definirAssinatura(app.db, { adminUserId: a, tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' })).toEqual({ ok: true });
    const t = await leitura(T.tenantId);
    expect(t.assinaturaEstado).toBe('ativa');
    expect(t.plano).toBe('essencial');
    const [acao] = await acoes(T.tenantId);
    expect(acao).toMatchObject({ acao: 'definir_assinatura', origem: 'admin', adminUserId: a, alvoTenantId: T.tenantId });
  });

  it('ativa sem plano devolve o erro e não grava', async () => {
    const T = await novoTenant(app.db);
    const r = await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: null });
    expect(r).toEqual({ erro: 'Escolha o plano da conta ativa.' });
    expect((await leitura(T.tenantId)).assinaturaEstado).toBe('isenta');
    expect(await acoes(T.tenantId)).toHaveLength(0);
  });

  it('pausada sem plano é aceita', async () => {
    const T = await novoTenant(app.db);
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null })).toEqual({ ok: true });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaEstado, t.plano]).toEqual(['pausada', null]);
  });

  it('trocar só o plano mantém assinatura_estado_em; trocar o estado muda', async () => {
    const T = await novoTenant(app.db);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' });
    const antes = (await leitura(T.tenantId)).assinaturaEstadoEm;
    await new Promise((r) => setTimeout(r, 20));
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'consultorio' });
    const meio = await leitura(T.tenantId);
    expect(meio.plano).toBe('consultorio');
    expect(meio.assinaturaEstadoEm.getTime()).toBe(antes.getTime());
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: 'consultorio' });
    expect((await leitura(T.tenantId)).assinaturaEstadoEm.getTime()).toBeGreaterThan(antes.getTime());
  });

  it('isenta com plano escolhido grava plano nulo', async () => {
    const T = await novoTenant(app.db);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'completo' });
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'isenta', plano: 'completo' });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaEstado, t.plano]).toEqual(['isenta', null]);
  });

  it('conta inexistente devolve erro e não grava ação', async () => {
    const id = randomUUID();
    const r = await definirAssinatura(app.db, { adminUserId: admin(), tenantId: id, estado: 'isenta', plano: null });
    expect('erro' in r).toBe(true);
    expect(await acoes(id)).toHaveLength(0);
  });

  it('o limite passa a valer na hora: 31º paciente recusado no Essencial', async () => {
    const T = await novoTenant(app.db);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' });
    await com30Ativos(T.tenantId, T.ctx);
    await expect(novoPaciente(app.db, T.ctx, { nome: 'Trigésimo primeiro' })).rejects.toThrow();
  });

  it('tenant isenta continua cadastrando além de 30 (nada muda para as contas atuais)', async () => {
    const T = await novoTenant(app.db);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'isenta', plano: null });
    await com30Ativos(T.tenantId, T.ctx);
    await expect(novoPaciente(app.db, T.ctx, { nome: 'Trigésimo primeiro' })).resolves.toBeDefined();
  });
});

// E2-09 (revisão, rev3 nº1): a admin lê o tenant `FOR NO KEY UPDATE`, como o motor. Com `FOR UPDATE`, a conferência da
// chave estrangeira do cadastro (FOR KEY SHARE no tenant) esperava a admin, que esperava a trava por consultório do
// cadastro: 40P01. O cadastro de um paciente ativo toma a trava no gatilho BEFORE e só depois confere a chave; o teste
// abre esse intervalo tomando a mesma trava antes do INSERT, na mesma transação da nutricionista.
describe('admin × cadastro de paciente sem deadlock (E2-09, revisão)', () => {
  const esperaNaTrava = async () => {
    for (let i = 0; i < 100; i++) {
      const { rows } = await app.pool.query(`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`);
      if (rows[0].n > 0) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('a admin não chegou à trava do limite');
  };

  it('a admin indo ao Essencial enquanto a nutricionista cadastra: as duas confirmam, sem 40P01', async () => {
    const T = await novoTenant(app.db);
    const c1 = await app.pool.connect();
    let cadastro: unknown = null;
    let daAdmin: unknown;
    try {
      await c1.query('begin');
      await c1.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [T.tenantId, T.nutriId]);
      await c1.query(`select pg_advisory_xact_lock(hashtext('patients_limite_do_plano'), hashtext($1::text))`, [T.tenantId]);
      const troca = definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' }).then(
        (r) => r,
        (e: unknown) => e,
      );
      await esperaNaTrava();
      cadastro = await c1
        .query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Novo', '1990-01-01', 'F', $2)`, [T.tenantId, `novo-${randomUUID().slice(0, 8)}@ex.com`])
        .then(
          () => null,
          (e: unknown) => e,
        );
      await c1.query(cadastro ? 'rollback' : 'commit');
      daAdmin = await troca;
    } finally {
      c1.release();
    }
    expect((cadastro as { code?: string } | null)?.code).toBeUndefined();
    expect(daAdmin).toEqual({ ok: true });
    expect(await pacientesAtivosDoConsultorio(app.db, T.tenantId)).toBe(1);
    expect((await leitura(T.tenantId)).plano).toBe('essencial');
  });
});

// E2-08 (Task 9): pausa, retomada, marca da isenção e o Essencial na admin
const DIA = 86_400_000;
const AGORA = new Date('2027-03-10T11:00:00Z');
const hoje = (d: Date) => hojeNoFuso(FUSO_DA_COBRANCA, d);
const situacao = (t: Awaited<ReturnType<typeof leitura>>) => ({ estado: t.assinaturaEstado as EstadoAssinatura, estadoEm: t.assinaturaEstadoEm, periodoFim: t.assinaturaPeriodoFim, cicloRef: t.assinaturaCicloRef, renovacaoCancelada: false });

async function noCiclo(db: Db, c: { estado: EstadoAssinatura; estadoEm: Date; plano?: string; periodoFim?: string }) {
  const T = await novoTenant(db);
  await db.execute(sql`update tenants set assinatura_estado = ${c.estado}, assinatura_estado_em = ${c.estadoEm.toISOString()}, plano = ${c.plano ?? null},
    assinatura_periodo_fim = ${c.periodoFim ?? null}, assinatura_ciclo_ref = ${c.estado === 'em_atraso' && c.periodoFim ? c.periodoFim : hoje(c.estadoEm)} where id = ${T.tenantId}`);
  return T;
}

describe('definirAssinatura: "manter" a situação de uma conta do ciclo (E2-09, revisão)', () => {
  it('conta em teste: "manter" troca só o plano; estado, data do estado e marca da isenção ficam', async () => {
    const T = await noCiclo(app.db, { estado: 'teste', estadoEm: new Date(AGORA.getTime() - 12 * DIA) });
    const antes = await leitura(T.tenantId);
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'manter', plano: 'consultorio', agora: AGORA })).toEqual({ ok: true });
    const t = await leitura(T.tenantId);
    expect(t.assinaturaEstado).toBe('teste');
    expect(t.assinaturaEstadoEm).toEqual(antes.assinaturaEstadoEm);
    expect(t.assinaturaIsentaPelaAdmin).toBe(antes.assinaturaIsentaPelaAdmin);
    expect(t.plano).toBe('consultorio');
    expect(await acoes(T.tenantId)).toHaveLength(1);
  });

  it('conta em atraso: "manter" não mexe no vencimento nem na pausa', async () => {
    const T = await noCiclo(app.db, { estado: 'em_atraso', estadoEm: new Date(AGORA.getTime() - 3 * DIA), plano: 'essencial', periodoFim: '2027-03-07' });
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'manter', plano: 'consultorio', agora: AGORA })).toEqual({ ok: true });
    const t = await leitura(T.tenantId);
    expect({ e: t.assinaturaEstado, p: t.plano, fim: t.assinaturaPeriodoFim, pausa: t.assinaturaPausaDe }).toEqual({ e: 'em_atraso', p: 'consultorio', fim: '2027-03-07', pausa: null });
  });
});

describe('definirAssinatura: a marca da isenção (E2-08)', () => {
  it('marcar `isenta` grava a marca da admin; marcar `ativa` a apaga', async () => {
    const T = await novoTenant(app.db);
    expect((await leitura(T.tenantId)).assinaturaIsentaPelaAdmin).toBe(false);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'isenta', plano: null });
    expect((await leitura(T.tenantId)).assinaturaIsentaPelaAdmin).toBe(true);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'completo' });
    expect((await leitura(T.tenantId)).assinaturaIsentaPelaAdmin).toBe(false);
  });
});

describe('pausar e retomar o ciclo (E2-08)', () => {
  it('pausar no dia 12 do teste e retomar 5 dias depois dá dia 12 na retomada; a referência dos avisos não muda', async () => {
    const T = await noCiclo(app.db, { estado: 'teste', estadoEm: new Date(AGORA.getTime() - 12 * DIA) });
    const ref = (await leitura(T.tenantId)).assinaturaCicloRef;
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null, agora: AGORA })).toEqual({ ok: true });
    const p = await leitura(T.tenantId);
    expect([p.assinaturaEstado, p.assinaturaPausaDe, p.assinaturaPausaDias, p.assinaturaCicloRef]).toEqual(['pausada', 'teste', 12, ref]);
    const depois = new Date(AGORA.getTime() + 5 * DIA);
    const a = admin();
    expect(await retomarCiclo(app.db, { adminUserId: a, tenantId: T.tenantId, agora: depois })).toEqual({ ok: true });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaEstado, t.assinaturaPausaDe, t.assinaturaPausaDias, t.assinaturaCicloRef]).toEqual(['teste', null, null, ref]);
    expect(diaDoCiclo(situacao(t), hoje(depois))).toBe(12);
    expect((await acoes(T.tenantId)).some((x) => x.adminUserId === a)).toBe(true);
  });

  it('pausar em atraso no dia 3 e retomar mantém o dia 3 (o vencimento anda) e o plano da conta', async () => {
    const vencimento = hoje(new Date(AGORA.getTime() - 3 * DIA));
    const T = await noCiclo(app.db, { estado: 'em_atraso', estadoEm: new Date(AGORA.getTime() - 2 * DIA), plano: 'consultorio', periodoFim: vencimento });
    // o formulário vem com o plano vazio: a pausa mantém o plano da conta
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null, agora: AGORA })).toEqual({ ok: true });
    const p = await leitura(T.tenantId);
    expect([p.assinaturaPausaDe, p.assinaturaPausaDias, p.plano]).toEqual(['em_atraso', 3, 'consultorio']);
    const depois = new Date(AGORA.getTime() + 10 * DIA);
    expect(await retomarCiclo(app.db, { adminUserId: admin(), tenantId: T.tenantId, agora: depois })).toEqual({ ok: true });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaEstado, t.plano, t.assinaturaPeriodoFim, t.assinaturaCicloRef]).toEqual(['em_atraso', 'consultorio', hoje(new Date(depois.getTime() - 3 * DIA)), vencimento]);
    expect(diaDoCiclo(situacao(t), hoje(depois))).toBe(3);
  });

  it('pausar `ativa` com o formulário sem plano mantém o plano e a retomada volta a `ativa` sem violar o CHECK', async () => {
    const T = await noCiclo(app.db, { estado: 'ativa', estadoEm: new Date(AGORA.getTime() - 40 * DIA), plano: 'completo', periodoFim: hoje(new Date(AGORA.getTime() + 10 * DIA)) });
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null, agora: AGORA })).toEqual({ ok: true });
    expect(await retomarCiclo(app.db, { adminUserId: admin(), tenantId: T.tenantId, agora: AGORA })).toEqual({ ok: true });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaEstado, t.plano]).toEqual(['ativa', 'completo']);
  });

  it('(rev.) sair de `pausada` para `ativa` e para `isenta` passa, com os campos da pausa limpos', async () => {
    for (const [estado, plano] of [['ativa', 'consultorio'], ['isenta', null]] as const) {
      const T = await noCiclo(app.db, { estado: 'teste', estadoEm: new Date(AGORA.getTime() - 5 * DIA) });
      await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null, agora: AGORA });
      expect((await leitura(T.tenantId)).assinaturaPausaDe).toBe('teste');
      expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado, plano, agora: AGORA })).toEqual({ ok: true });
      const t = await leitura(T.tenantId);
      expect([t.assinaturaEstado, t.assinaturaPausaDe, t.assinaturaPausaDias]).toEqual([estado, null, null]);
    }
  });

  it('salvar de novo a conta já pausada não perde o ciclo guardado', async () => {
    const T = await noCiclo(app.db, { estado: 'teste', estadoEm: new Date(AGORA.getTime() - 7 * DIA) });
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null, agora: AGORA });
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: 'completo', agora: new Date(AGORA.getTime() + 3 * DIA) });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaPausaDe, t.assinaturaPausaDias, t.plano]).toEqual(['teste', 7, 'completo']);
  });

  it('retomar sem o ciclo guardado (pausada vinda de isenta, ou conta fora da pausa): erro e nada muda', async () => {
    const T = await novoTenant(app.db);
    await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null });
    expect(await retomarCiclo(app.db, { adminUserId: admin(), tenantId: T.tenantId, agora: AGORA })).toEqual({ erro: 'Esta pausa não guardou um ciclo para retomar.' });
    expect((await leitura(T.tenantId)).assinaturaEstado).toBe('pausada');
    const U = await novoTenant(app.db);
    expect(await retomarCiclo(app.db, { adminUserId: admin(), tenantId: U.tenantId, agora: AGORA })).toEqual({ erro: 'Esta pausa não guardou um ciclo para retomar.' });
    expect('erro' in (await retomarCiclo(app.db, { adminUserId: admin(), tenantId: randomUUID(), agora: AGORA }))).toBe(true);
  });
});

describe('Review Focus 5: o Essencial na admin (E2-08)', () => {
  const ERRO_31 = 'O consultório tem 31 pacientes ativos, e o plano Essencial permite 30. A nutricionista precisa arquivar 1 antes da troca.';
  async function com31(T: Awaited<ReturnType<typeof novoTenant>>) {
    await com30Ativos(T.tenantId, T.ctx);
    await novoPaciente(app.db, T.ctx, { nome: 'Trigésimo primeiro' });
  }

  it('com exatamente 30 ativos, a troca para o Essencial passa', async () => {
    const T = await novoTenant(app.db);
    await com30Ativos(T.tenantId, T.ctx);
    expect(await pacientesAtivosDoConsultorio(app.db, T.tenantId)).toBe(30);
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' })).toEqual({ ok: true });
  });

  it('com 31 ativos, `ativa`/Essencial devolve o erro com "31" e "arquivar 1" e não grava nada', async () => {
    const T = await novoTenant(app.db);
    await com31(T);
    expect(await pacientesAtivosDoConsultorio(app.db, T.tenantId)).toBe(31);
    const r = await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' });
    expect(r).toMatchObject({ erro: ERRO_31 });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaEstado, t.plano]).toEqual(['isenta', null]);
    expect(await acoes(T.tenantId)).toHaveLength(0);
  });

  it('com 31 ativos, pausar com o plano Essencial vindo de `isenta` ou de `teste` também devolve o erro', async () => {
    const I = await novoTenant(app.db);
    await com31(I);
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: I.tenantId, estado: 'pausada', plano: 'essencial', agora: AGORA })).toMatchObject({ erro: ERRO_31 });
    const T = await noCiclo(app.db, { estado: 'teste', estadoEm: new Date(AGORA.getTime() - 4 * DIA) });
    await com31(T);
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: 'essencial', agora: AGORA })).toMatchObject({ erro: ERRO_31 });
    const t = await leitura(T.tenantId);
    expect([t.assinaturaEstado, t.assinaturaPausaDe]).toEqual(['teste', null]);
  });
});

// (rev.) Pausar no dia 22 do teste e retomar não gera um novo `teste_20` no motor: o motor varre todas as contas e lê a
// chave global, então este caso roda num banco clonado (test/ddl.ts), como o motor.test.ts
describe('pausa e retomada diante do motor (rev.)', () => {
  const banco = bancoProprioParaDdl();
  let clone: { pool: Pool; db: Db };
  let dono: Db;
  beforeAll(() => {
    clone = makeDb(banco.appUrl);
    dono = drizzle({ client: banco.pool, schema }) as unknown as Db;
  });
  afterAll(async () => {
    await clone.pool.end();
  });

  it('o `teste_20` já enviado continua contando depois da retomada; o `teste_27` sai no dia 27', async () => {
    await dono.execute(sql`update cobranca_config set ligada_em = ${new Date(AGORA.getTime() - 40 * DIA).toISOString()}`);
    const T = await noCiclo(clone.db, { estado: 'teste', estadoEm: new Date(AGORA.getTime() - 22 * DIA) });
    const enviados: EmailMessage[] = [];
    const deps = { enfileirar: async (m: EmailMessage) => void enviados.push(m), appUrl: 'https://app.teste.dev' };
    const avisos = async () =>
      (await dono.select({ tipo: assinaturaAvisos.tipo, situacao: assinaturaAvisos.situacao }).from(assinaturaAvisos).where(and(eq(assinaturaAvisos.tenantId, T.tenantId)))).map((a) => a.tipo).sort();
    const doTenant = () => enviados.filter((m) => m.tipo === 'assinatura_aviso' && m.para.startsWith('nutri-')).map((m) => (m as { aviso: string }).aviso);

    await rodarMotor(clone.db, AGORA, deps);
    expect(await avisos()).toEqual(['teste_20']);
    expect(await definirAssinatura(clone.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null, agora: AGORA })).toEqual({ ok: true });
    const depois = new Date(AGORA.getTime() + 5 * DIA);
    await rodarMotor(clone.db, depois, deps); // pausada: o motor pula
    expect(await retomarCiclo(clone.db, { adminUserId: admin(), tenantId: T.tenantId, agora: depois })).toEqual({ ok: true });
    const antes = doTenant().length;
    await rodarMotor(clone.db, depois, deps);
    expect(doTenant().length).toBe(antes);
    expect(await avisos()).toEqual(['teste_20']);
    await rodarMotor(clone.db, new Date(depois.getTime() + 5 * DIA), deps); // dia 27
    expect(await avisos()).toEqual(['teste_20', 'teste_27']);
  });
});

// E3-09a (Decisão 27, rev. 2): isenta ou pausada com assinatura do Asaas enfileira o cancelamento dela, na mesma transação
describe('definirAssinatura e a assinatura do Asaas (E3-09a)', () => {
  async function comAssinatura() {
    const T = await novoTenant(app.db);
    await app.db.execute(sql`update tenants set asaas_ambiente = 'sandbox', asaas_cliente_id = ${`cus_${randomUUID().slice(0, 8)}`}, asaas_assinatura_id = 'sub_viva' where id = ${T.tenantId}`);
    return T;
  }
  const caixa = () => {
    const jobs: { tenantId: string; assinaturaId: string }[] = [];
    return { jobs, enfileirarCancelamento: async (j: { tenantId: string; assinaturaId: string }) => void jobs.push(j) };
  };

  it.each(['isenta', 'pausada'] as const)('marcar %s uma conta com assinatura enfileira um `asaas-assinatura-cancelar`', async (estado) => {
    const T = await comAssinatura();
    const cx = caixa();
    const guardado = (await app.db.select({ a: tenants.asaasAssinaturaId }).from(tenants).where(eq(tenants.id, T.tenantId)))[0].a;
    expect(guardado).toBe('sub_viva');
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado, plano: null }, cx)).toEqual({ ok: true });
    expect(cx.jobs).toEqual([{ tenantId: T.tenantId, assinaturaId: 'sub_viva' }]);
  });

  it('marcar ativa não enfileira; a conta sem assinatura também não', async () => {
    const T = await comAssinatura();
    const cx = caixa();
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'ativa', plano: 'essencial' }, cx)).toEqual({ ok: true });
    const U = await novoTenant(app.db);
    expect(await definirAssinatura(app.db, { adminUserId: admin(), tenantId: U.tenantId, estado: 'isenta', plano: null }, cx)).toEqual({ ok: true });
    expect(cx.jobs).toEqual([]);
  });

  it('se o enfileiramento falha, nada muda (a mesma transação)', async () => {
    const T = await comAssinatura();
    await expect(definirAssinatura(app.db, { adminUserId: admin(), tenantId: T.tenantId, estado: 'pausada', plano: null }, { enfileirarCancelamento: async () => { throw new Error('fila fora'); } })).rejects.toThrow('fila fora');
    expect((await leitura(T.tenantId)).assinaturaEstado).toBe('isenta');
    expect(await acoes(T.tenantId)).toHaveLength(0);
  });
});
