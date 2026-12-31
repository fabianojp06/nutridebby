import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../test/db';
import { novoPaciente, novoTenant } from '../../test/pacientes';
import { withTenant, type TenantContext } from './tenant';

// Planos e Cobrança, Entrega 2 (Task 1, E2-01a): colunas do ciclo em `tenants`, config global da cobrança, avisos, histórico,
// resumos e exportação completa (0171/0172). O worker só muda a assinatura com o marcador do motor; a admin não põe no
// Essencial (plano efetivo) um consultório com mais de 30 pacientes ativos, nem numa corrida com um cadastro.
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
});

const causa = (e: unknown) => ((e as { cause?: unknown }).cause ?? e) as { code?: string; message?: string; constraint?: string };
const DA_ADMIN = 'só a admin muda o plano e a assinatura do consultório';
const ESSENCIAL = 'o plano Essencial não comporta os pacientes ativos do consultório';
const negadoPor = (code: string, trecho: string) => (e: unknown) => causa(e).code === code && String(causa(e).message).includes(trecho);
const negado = (e: unknown) => causa(e).code === '42501';
const semPrivilegio = (e: unknown) => causa(e).code === '42501' && /permission denied/.test(String(causa(e).message));
const viola = (nome: string) => (e: unknown) => causa(e).code === '23514' && causa(e).constraint === nome;

const admin = (s: SQL) => app.db.execute(s);
const comoWorker = (tenantId: string, s: SQL, motor = false) =>
  withTenant(
    { tenantId, role: 'worker' },
    async (tx) => {
      if (motor) await tx.execute(sql`select set_config('app.assinatura_motor', 'on', true)`);
      return tx.execute(s);
    },
    app.db,
  );
const comoNutri = (ctx: TenantContext, s: SQL) => withTenant(ctx, (tx) => tx.execute(s), app.db);

/** `n` pacientes ativos num INSERT só, na sessão da nutricionista. */
async function pacientes(ctx: TenantContext, n: number, status: 'ativo' | 'arquivado' = 'ativo') {
  const marca = randomUUID().slice(0, 8);
  await comoNutri(
    ctx,
    sql`insert into patients (tenant_id, nome, data_nascimento, sexo, email, status)
      select ${ctx.tenantId}, 'Paciente ' || g, '1990-01-01', 'F', 'p' || g || '-' || ${marca} || '@ex.com', ${status}
        from generate_series(1, ${n}) g`,
  );
}
const ativos = async (tenantId: string) =>
  Number(((await comoWorker(tenantId, sql`select count(*)::int as n from patients where tenant_id = ${tenantId} and status = 'ativo'`)).rows[0] as { n: number }).n);
const assinaturaDe = async (tenantId: string) =>
  (await admin(sql`select plano, assinatura_estado from tenants where id = ${tenantId}`)).rows[0] as { plano: string | null; assinatura_estado: string };

describe('colunas do ciclo em tenants', () => {
  it('nascem vazias; a isenção pela admin nasce falsa; a pausa só com o estado pausada e só de estados conhecidos', async () => {
    const A = await novoTenant(app.db);
    const r = (await admin(sql`select assinatura_periodo_fim, assinatura_pausa_de, assinatura_pausa_dias, assinatura_isenta_pela_admin,
        assinatura_ciclo_ref, eliminacao_avisada_em, eliminacao_inventario, dados_eliminados_em from tenants where id = ${A.tenantId}`)).rows[0];
    expect(r).toEqual({
      assinatura_periodo_fim: null,
      assinatura_pausa_de: null,
      assinatura_pausa_dias: null,
      assinatura_isenta_pela_admin: false,
      assinatura_ciclo_ref: null,
      eliminacao_avisada_em: null,
      eliminacao_inventario: null,
      dados_eliminados_em: null,
    });
    await expect(admin(sql`update tenants set assinatura_pausa_de = 'teste' where id = ${A.tenantId}`)).rejects.toSatisfy(viola('tenants_pausa_coerente'));
    await expect(admin(sql`update tenants set assinatura_pausa_dias = 3 where id = ${A.tenantId}`)).rejects.toSatisfy(viola('tenants_pausa_coerente'));
    await expect(admin(sql`update tenants set assinatura_estado = 'pausada', assinatura_pausa_de = 'isenta' where id = ${A.tenantId}`)).rejects.toSatisfy(viola('tenants_pausa_de_valida'));
    await admin(sql`update tenants set assinatura_estado = 'pausada', assinatura_pausa_de = 'teste', assinatura_pausa_dias = 12 where id = ${A.tenantId}`);
    await admin(sql`update tenants set assinatura_estado = 'teste', assinatura_pausa_de = null, assinatura_pausa_dias = null where id = ${A.tenantId}`);
  });
});

describe('worker sem o marcador não muda a assinatura', () => {
  it('o worker só muda com app.assinatura_motor; o contexto vazio muda sem marcador', async () => {
    const A = await novoTenant(app.db);
    const mudar = sql`update tenants set assinatura_estado = 'teste' where id = ${A.tenantId}`;
    await expect(comoWorker(A.tenantId, mudar)).rejects.toSatisfy(negadoPor('42501', DA_ADMIN));
    await expect(comoWorker(A.tenantId, sql`update tenants set assinatura_ciclo_ref = '2027-01-05' where id = ${A.tenantId}`)).rejects.toSatisfy(negadoPor('42501', DA_ADMIN));
    expect((await assinaturaDe(A.tenantId)).assinatura_estado).toBe('isenta');
    await comoWorker(A.tenantId, mudar, true);
    expect((await assinaturaDe(A.tenantId)).assinatura_estado).toBe('teste');
    await admin(sql`update tenants set assinatura_estado = 'isenta', assinatura_isenta_pela_admin = true where id = ${A.tenantId}`);
    expect((await assinaturaDe(A.tenantId)).assinatura_estado).toBe('isenta');
    // o marcador não escapa da transação (set_config local)
    await expect(comoWorker(A.tenantId, mudar)).rejects.toSatisfy(negadoPor('42501', DA_ADMIN));
  });

  it('a nutricionista recebe 42501 também nas colunas novas', async () => {
    const A = await novoTenant(app.db);
    for (const s of [
      sql`assinatura_pausa_de = 'teste'`,
      sql`assinatura_ciclo_ref = '2027-01-05'`,
      sql`eliminacao_inventario = '{"pacientes": 1}'::jsonb`,
      sql`assinatura_periodo_fim = '2027-02-05'`,
      sql`assinatura_isenta_pela_admin = true`,
      sql`dados_eliminados_em = now()`,
      sql`eliminacao_avisada_em = now()`,
    ]) {
      await expect(comoNutri(A.ctx, sql`update tenants set ${s} where id = ${A.tenantId}`)).rejects.toSatisfy(negadoPor('42501', DA_ADMIN));
    }
    await comoNutri(A.ctx, sql`update tenants set antecedencia_min_h = 6 where id = ${A.tenantId}`);
  });
});

describe('Essencial só cabendo (§12.8)', () => {
  it('isenta com 31 ativos não vai a ativa/Essencial; com 30 vai; Consultório com 31 vai', async () => {
    const A = await novoTenant(app.db);
    await pacientes(A.ctx, 31);
    await expect(admin(sql`update tenants set assinatura_estado = 'ativa', plano = 'essencial' where id = ${A.tenantId}`)).rejects.toSatisfy(negadoPor('P0001', ESSENCIAL));
    expect(await assinaturaDe(A.tenantId)).toEqual({ plano: null, assinatura_estado: 'isenta' });
    await admin(sql`update tenants set assinatura_estado = 'ativa', plano = 'consultorio' where id = ${A.tenantId}`);

    const B = await novoTenant(app.db);
    await pacientes(B.ctx, 30);
    await pacientes(B.ctx, 4, 'arquivado');
    await admin(sql`update tenants set assinatura_estado = 'ativa', plano = 'essencial' where id = ${B.tenantId}`);
    expect(await assinaturaDe(B.tenantId)).toEqual({ plano: 'essencial', assinatura_estado: 'ativa' });
  });

  it('o worker com o marcador também é recusado ao entrar no Essencial com 31', async () => {
    const A = await novoTenant(app.db);
    await pacientes(A.ctx, 31);
    await expect(comoWorker(A.tenantId, sql`update tenants set assinatura_estado = 'ativa', plano = 'essencial' where id = ${A.tenantId}`, true)).rejects.toSatisfy(negadoPor('P0001', ESSENCIAL));
  });

  it('já no Essencial com 31 (gravado sem o gatilho): mudar outra coluna passa — só a entrada confere', async () => {
    const A = await novoTenant(app.db);
    await pacientes(A.ctx, 31);
    const c = await owner.pool.connect();
    try {
      await c.query('begin');
      await c.query('set local session_replication_role = replica');
      await c.query(`update tenants set assinatura_estado = 'ativa', plano = 'essencial' where id = $1`, [A.tenantId]);
      await c.query('commit');
    } finally {
      c.release();
    }
    await admin(sql`update tenants set assinatura_estado_em = now(), assinatura_periodo_fim = '2027-02-05' where id = ${A.tenantId}`);
    await admin(sql`update tenants set assinatura_estado = 'em_atraso' where id = ${A.tenantId}`);
    expect(await assinaturaDe(A.tenantId)).toEqual({ plano: 'essencial', assinatura_estado: 'em_atraso' });
  });

  it('pausada com plano Essencial vinda de teste, com 31 ativos, é recusada', async () => {
    const A = await novoTenant(app.db);
    await admin(sql`update tenants set assinatura_estado = 'teste' where id = ${A.tenantId}`);
    await pacientes(A.ctx, 31);
    await expect(
      admin(sql`update tenants set assinatura_estado = 'pausada', plano = 'essencial', assinatura_pausa_de = 'teste', assinatura_pausa_dias = 10 where id = ${A.tenantId}`),
    ).rejects.toSatisfy(negadoPor('P0001', ESSENCIAL));
    expect(await assinaturaDe(A.tenantId)).toEqual({ plano: null, assinatura_estado: 'teste' });
  });
});

describe('corrida do Essencial: cadastro do 31º × troca para o Essencial com 30', () => {
  async function cliente(): Promise<PoolClient> {
    const c = await app.pool.connect();
    await c.query('begin');
    return c;
  }
  const comoNutriNo = (c: PoolClient, ctx: TenantContext) =>
    c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [ctx.tenantId, ctx.actorUserId]);
  const cadastrar = (c: PoolClient, tenantId: string) =>
    c.query(`insert into patients (tenant_id, nome, data_nascimento, sexo, email) values ($1, 'Corrida', '1990-01-01', 'F', $2)`, [tenantId, `corrida-${randomUUID().slice(0, 8)}@ex.com`]);
  const paraEssencial = (c: PoolClient, tenantId: string) => c.query(`update tenants set assinatura_estado = 'ativa', plano = 'essencial' where id = $1`, [tenantId]);
  /** Espera a outra conexão parar na trava do limite (advisory lock não concedido). */
  async function esperaNaTrava() {
    for (let i = 0; i < 100; i++) {
      const { rows } = await app.pool.query(`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`);
      if (rows[0].n > 0) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('a segunda conexão não chegou à trava');
  }
  const fim = async (c: PoolClient, como: 'commit' | 'rollback') => {
    await c.query(como).catch(() => undefined);
    c.release();
  };

  it('o cadastro chega antes: a troca espera a trava, conta 31 e é recusada', async () => {
    const A = await novoTenant(app.db);
    await pacientes(A.ctx, 30);
    const c1 = await cliente();
    const c2 = await cliente();
    try {
      await comoNutriNo(c1, A.ctx);
      await cadastrar(c1, A.tenantId);
      const troca = paraEssencial(c2, A.tenantId).then(
        () => null,
        (e: unknown) => e,
      );
      await esperaNaTrava();
      await c1.query('commit');
      expect(negadoPor('P0001', ESSENCIAL)(await troca)).toBe(true);
    } finally {
      await fim(c1, 'rollback');
      await fim(c2, 'rollback');
    }
    expect(await ativos(A.tenantId)).toBe(31);
    expect(await assinaturaDe(A.tenantId)).toEqual({ plano: null, assinatura_estado: 'isenta' });
  });

  it('a troca chega antes: o cadastro espera a trava, lê o Essencial e é recusado', async () => {
    const A = await novoTenant(app.db);
    await pacientes(A.ctx, 30);
    const c1 = await cliente();
    const c2 = await cliente();
    try {
      await paraEssencial(c2, A.tenantId);
      await comoNutriNo(c1, A.ctx);
      const cadastro = cadastrar(c1, A.tenantId).then(
        () => null,
        (e: unknown) => e,
      );
      await esperaNaTrava();
      await c2.query('commit');
      expect(negadoPor('P0001', 'limite de pacientes ativos do plano')(await cadastro)).toBe(true);
    } finally {
      await fim(c1, 'rollback');
      await fim(c2, 'rollback');
    }
    expect(await ativos(A.tenantId)).toBe(30);
    expect(await assinaturaDe(A.tenantId)).toEqual({ plano: 'essencial', assinatura_estado: 'ativa' });
  });
});

describe('app_pacientes_ativos_do_tenant', () => {
  it('conta só os ativos do consultório pedido, no contexto vazio e no worker (de outro consultório); a nutri recebe 42501', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    await pacientes(A.ctx, 3);
    await pacientes(A.ctx, 2, 'arquivado');
    await pacientes(B.ctx, 1);
    const contar = sql`select app_pacientes_ativos_do_tenant(${A.tenantId}) as n`;
    expect((await admin(contar)).rows[0]).toEqual({ n: 3 });
    const doWorker = await withTenant(
      { tenantId: B.tenantId, role: 'worker' },
      async (tx) => {
        const n = (await tx.execute(contar)).rows[0];
        const ctx = (await tx.execute(sql`select current_setting('app.tenant_id', true) as t, current_setting('app.role', true) as r`)).rows[0];
        return { n, ctx };
      },
      app.db,
    );
    expect(doWorker).toEqual({ n: { n: 3 }, ctx: { t: B.tenantId, r: 'worker' } });
    await expect(comoNutri(A.ctx, contar)).rejects.toSatisfy(negado);
    await expect(withTenant({ tenantId: A.tenantId, role: 'publico' }, (tx) => tx.execute(contar), app.db)).rejects.toSatisfy(negado);
  });
});

describe('cobranca_config (linha única, só a admin)', () => {
  it('nasce desligada; nutri e worker não mudam; a admin muda; INSERT e DELETE recusados', async () => {
    const A = await novoTenant(app.db);
    const { rows } = await admin(sql`select id, ligada_em, ligada_por, bloqueio_ligado from cobranca_config`);
    expect(rows).toEqual([{ id: true, ligada_em: null, ligada_por: null, bloqueio_ligado: false }]);
    const tocar = sql`update cobranca_config set updated_at = now()`;
    await expect(comoNutri(A.ctx, tocar)).rejects.toSatisfy(negado);
    await expect(comoWorker(A.tenantId, tocar)).rejects.toSatisfy(negado);
    await expect(comoWorker(A.tenantId, tocar, true)).rejects.toSatisfy(negado);
    expect((await admin(tocar)).rowCount).toBe(1);
    await expect(admin(sql`insert into cobranca_config (id) values (true)`)).rejects.toSatisfy(semPrivilegio);
    await expect(admin(sql`delete from cobranca_config`)).rejects.toSatisfy(semPrivilegio);
  });
});

describe('assinatura_avisos (só o worker insere, uma vez por tipo e referência)', () => {
  it('o worker insere sem duplicar; a nutri recebe 42501; UPDATE e DELETE recusados', async () => {
    const A = await novoTenant(app.db);
    const inserir = sql`insert into assinatura_avisos (tenant_id, tipo, referencia, situacao) values (${A.tenantId}, 'teste_20', '2027-01-05', 'enviado')
      on conflict (tenant_id, tipo, referencia) do nothing`;
    expect((await comoWorker(A.tenantId, inserir)).rowCount).toBe(1);
    expect((await comoWorker(A.tenantId, inserir)).rowCount).toBe(0);
    await comoWorker(A.tenantId, sql`insert into assinatura_avisos (tenant_id, tipo, referencia, situacao) values (${A.tenantId}, 'teste_27', '2027-01-05', 'pulado')`);
    await expect(comoWorker(A.tenantId, sql`insert into assinatura_avisos (tenant_id, tipo, referencia, situacao) values (${A.tenantId}, 'teste_21', '2027-01-05', 'enviado')`)).rejects.toSatisfy(
      viola('assinatura_avisos_tipo_valido'),
    );
    await expect(comoNutri(A.ctx, sql`insert into assinatura_avisos (tenant_id, tipo, referencia, situacao) values (${A.tenantId}, 'teste_30', '2027-01-05', 'enviado')`)).rejects.toSatisfy(negado);
    await expect(comoWorker(A.tenantId, sql`update assinatura_avisos set situacao = 'pulado'`)).rejects.toSatisfy(semPrivilegio);
    await expect(comoWorker(A.tenantId, sql`delete from assinatura_avisos`)).rejects.toSatisfy(semPrivilegio);
    const r = await comoWorker(A.tenantId, sql`select tipo, situacao from assinatura_avisos where tenant_id = ${A.tenantId} order by tipo`);
    expect(r.rows).toEqual([
      { tipo: 'teste_20', situacao: 'enviado' },
      { tipo: 'teste_27', situacao: 'pulado' },
    ]);
  });
});

describe('assinatura_historico e assinatura_resumos', () => {
  it('historico: o worker insere uma vez por (tenant, dia, tipo); a nutri recebe 42501', async () => {
    const A = await novoTenant(app.db);
    const inserir = sql`insert into assinatura_historico (tenant_id, dia, tipo, de, para) values (${A.tenantId}, '2027-02-05', 'segurada', 'teste', 'so_exportar')
      on conflict (tenant_id, dia, tipo) do nothing`;
    expect((await comoWorker(A.tenantId, inserir)).rowCount).toBe(1);
    expect((await comoWorker(A.tenantId, inserir)).rowCount).toBe(0);
    await expect(comoNutri(A.ctx, sql`insert into assinatura_historico (tenant_id, dia, tipo, de, para) values (${A.tenantId}, '2027-02-06', 'mudou', 'teste', 'ativa')`)).rejects.toSatisfy(negado);
    await expect(comoWorker(A.tenantId, sql`update assinatura_historico set para = 'ativa'`)).rejects.toSatisfy(semPrivilegio);
    await expect(comoWorker(A.tenantId, sql`delete from assinatura_historico`)).rejects.toSatisfy(semPrivilegio);
  });

  it('resumos: o worker marca o dia uma vez; a nutri e a admin recebem 42501', async () => {
    const A = await novoTenant(app.db);
    const dia = `21${String(10 + Math.floor(Math.random() * 89))}-0${1 + Math.floor(Math.random() * 9)}-1${Math.floor(Math.random() * 9)}`;
    const marcar = sql`insert into assinatura_resumos (dia) values (${dia}) on conflict (dia) do nothing returning dia`;
    expect((await comoWorker(A.tenantId, marcar)).rows).toHaveLength(1);
    expect((await comoWorker(A.tenantId, marcar)).rows).toHaveLength(0);
    await expect(comoNutri(A.ctx, sql`insert into assinatura_resumos (dia) values ('2099-01-01')`)).rejects.toSatisfy(negado);
    await expect(admin(sql`insert into assinatura_resumos (dia) values ('2099-01-02')`)).rejects.toSatisfy(negado);
    await expect(admin(sql`delete from assinatura_resumos where dia = ${dia}`)).rejects.toSatisfy(semPrivilegio);
  });
});

describe('exportacoes_consultorio', () => {
  it('a nutri pede pendente em nome próprio; o worker leva a pronta; a nutri não muda; a recepção não lê', async () => {
    const A = await novoTenant(app.db);
    const pedir = (status: string, por: string) =>
      comoNutri(A.ctx, sql`insert into exportacoes_consultorio (tenant_id, solicitado_por, status) values (${A.tenantId}, ${por}, ${status}) returning id`);
    const id = (await pedir('pendente', A.nutriId)).rows[0].id as string;
    await expect(pedir('pronta', A.nutriId)).rejects.toSatisfy(negado);
    await expect(pedir('pendente', randomUUID())).rejects.toSatisfy(negado);
    await expect(comoNutri(A.ctx, sql`update exportacoes_consultorio set status = 'falhou' where id = ${id}`)).rejects.toSatisfy(negado);
    await comoNutri(A.ctx, sql`update exportacoes_consultorio set status = status where id = ${id}`); // UPDATE sem mudança passa
    await comoWorker(
      A.tenantId,
      sql`update exportacoes_consultorio set status = 'pronta', arquivos = '[{"nome":"consultorio.zip","bytes":10}]'::jsonb, pronta_em = now(),
        expira_em = now() + interval '7 days', updated_at = now() where id = ${id}`,
    );
    await expect(comoWorker(A.tenantId, sql`update exportacoes_consultorio set solicitado_por = ${randomUUID()} where id = ${id}`)).rejects.toSatisfy(negado);
    await expect(comoWorker(A.tenantId, sql`update exportacoes_consultorio set created_at = now() - interval '1 day' where id = ${id}`)).rejects.toSatisfy(negado);
    await expect(comoNutri(A.ctx, sql`delete from exportacoes_consultorio where id = ${id}`)).rejects.toSatisfy(semPrivilegio);
    const r = await comoNutri(A.ctx, sql`select status, arquivos from exportacoes_consultorio where id = ${id}`);
    expect(r.rows).toEqual([{ status: 'pronta', arquivos: [{ nome: 'consultorio.zip', bytes: 10 }] }]);
    const daRecepcao = await withTenant({ tenantId: A.tenantId, role: 'recepcao', actorUserId: randomUUID() }, (tx) => tx.execute(sql`select 1 from exportacoes_consultorio`), app.db);
    expect(daRecepcao.rows).toEqual([]);
  });
});

describe('admin_actions', () => {
  it('aceita ligar_cobranca sem alvo, e recusa com alvo', async () => {
    const A = await novoTenant(app.db);
    await admin(sql`insert into admin_actions (acao, origem) values ('ligar_cobranca', 'cli')`);
    await expect(admin(sql`insert into admin_actions (acao, alvo_tenant_id, origem) values ('ligar_cobranca', ${A.tenantId}, 'cli')`)).rejects.toSatisfy(viola('admin_actions_alvo_coerente'));
  });
});

// O paciente criado pelo helper (status padrão `ativo`) também passa pela trava: o cadastro comum segue funcionando
describe('cadastro comum depois da trava sempre', () => {
  it('o cadastro de paciente ativo num consultório isento segue passando', async () => {
    const A = await novoTenant(app.db);
    await novoPaciente(app.db, A.ctx);
    expect(await ativos(A.tenantId)).toBe(1);
  });
});
