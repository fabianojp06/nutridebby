import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../test/db';
import { novoTenant } from '../../test/pacientes';
import { withTenant, type TenantContext } from './tenant';

// Planos e Cobrança, Entrega 3 (Task 1, E3-01a): colunas do Asaas e da renovação em `tenants`, dados da nota fiscal e lista
// de consultórios de teste em `cobranca_config`, `cobrancas` e `asaas_eventos` (0173/0174). As colunas novas da assinatura
// só mudam pela admin e pelo worker com o marcador do motor; a nutricionista só cria e liga a própria cobrança; o worker
// aplica o pagamento; os eventos do webhook só são gravados no contexto vazio.
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

const causa = (e: unknown) => ((e as { cause?: unknown }).cause ?? e) as { code?: string; message?: string; constraint?: string };
const DA_ADMIN = 'só a admin muda o plano e a assinatura do consultório';
const negadoPor = (code: string, trecho: string) => (e: unknown) => causa(e).code === code && String(causa(e).message).includes(trecho);
const negado = (e: unknown) => causa(e).code === '42501';
const semPrivilegio = (e: unknown) => causa(e).code === '42501' && /permission denied/.test(String(causa(e).message));
const viola = (nome: string) => (e: unknown) => causa(e).code === '23514' && causa(e).constraint === nome;
const repetida = (nome: string) => (e: unknown) => causa(e).code === '23505' && causa(e).constraint === nome;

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

type Cobranca = { tipo?: string; status?: string; forma?: string; parcelas?: number; por?: SQL; assinatura?: string | null; ambiente?: string };
/** INSERT de uma cobrança; `por` padrão = a usuária da sessão. */
const nova = (tenantId: string, c: Cobranca = {}) =>
  sql`insert into cobrancas (tenant_id, ambiente, tipo, plano, ciclo, forma, parcelas, valor_centavos, vencimento, status, solicitado_por, asaas_assinatura_id)
      values (${tenantId}, ${c.ambiente ?? 'sandbox'}, ${c.tipo ?? 'periodo'}, 'essencial', 'mensal', ${c.forma ?? 'pix'}, ${c.parcelas ?? 1}, 4990, '2027-02-05',
              ${c.status ?? 'criando'}, ${c.por ?? sql`app_current_user()`}, ${c.assinatura ?? null})
      returning id`;
const idDe = (r: { rows: Record<string, unknown>[] }) => r.rows[0].id as string;

describe('colunas novas da assinatura em tenants', () => {
  it('nascem nulas', async () => {
    const A = await novoTenant(app.db);
    const r = (
      await admin(sql`select assinatura_ciclo, assinatura_forma, assinatura_plano_proximo, assinatura_ciclo_proximo, assinatura_forma_proxima,
        assinatura_renovacao_cancelada_em, assinatura_primeiro_pagamento_em, assinatura_periodo_inicio, asaas_ambiente, asaas_cliente_id,
        asaas_assinatura_id from tenants where id = ${A.tenantId}`)
    ).rows[0];
    expect(Object.values(r).every((v) => v === null)).toBe(true);
    expect(Object.keys(r)).toHaveLength(11);
  });

  it('nutri não muda as colunas novas da assinatura; o worker só com o marcador; o contexto vazio muda', async () => {
    const A = await novoTenant(app.db);
    for (const s of [
      sql`asaas_cliente_id = 'cus_x', asaas_ambiente = 'sandbox'`,
      sql`assinatura_renovacao_cancelada_em = now()`,
      sql`assinatura_plano_proximo = 'essencial'`,
      sql`assinatura_periodo_inicio = '2027-01-05'`,
      sql`assinatura_ciclo = 'mensal'`,
      sql`assinatura_forma = 'pix'`,
      sql`assinatura_ciclo_proximo = 'anual'`,
      sql`assinatura_forma_proxima = 'boleto'`,
      sql`assinatura_primeiro_pagamento_em = now()`,
      sql`asaas_assinatura_id = 'sub_x'`,
    ]) {
      await expect(comoNutri(A.ctx, sql`update tenants set ${s} where id = ${A.tenantId}`)).rejects.toSatisfy(negadoPor('42501', DA_ADMIN));
    }
    const mudar = sql`update tenants set asaas_cliente_id = 'cus_w', asaas_ambiente = 'sandbox', assinatura_periodo_inicio = '2027-01-05' where id = ${A.tenantId}`;
    await expect(comoWorker(A.tenantId, mudar)).rejects.toSatisfy(negadoPor('42501', DA_ADMIN));
    await comoWorker(A.tenantId, mudar, true);
    await admin(sql`update tenants set assinatura_renovacao_cancelada_em = now(), assinatura_plano_proximo = 'consultorio' where id = ${A.tenantId}`);
    const r = (await admin(sql`select asaas_cliente_id, assinatura_plano_proximo from tenants where id = ${A.tenantId}`)).rows[0];
    expect(r).toEqual({ asaas_cliente_id: 'cus_w', assinatura_plano_proximo: 'consultorio' });
    // a nutricionista segue mudando o que é dela
    await comoNutri(A.ctx, sql`update tenants set antecedencia_min_h = 6 where id = ${A.tenantId}`);
  });

  it('CHECKs: ciclo, forma, próximos, ambiente e o cliente junto com o ambiente', async () => {
    const A = await novoTenant(app.db);
    const tenta = (s: SQL) => admin(sql`update tenants set ${s} where id = ${A.tenantId}`);
    await expect(tenta(sql`assinatura_ciclo = 'semanal'`)).rejects.toSatisfy(viola('tenants_assinatura_ciclo_valido'));
    await expect(tenta(sql`assinatura_forma = 'dinheiro'`)).rejects.toSatisfy(viola('tenants_assinatura_forma_valida'));
    await expect(tenta(sql`assinatura_plano_proximo = 'ouro'`)).rejects.toSatisfy(viola('tenants_assinatura_plano_proximo_valido'));
    await expect(tenta(sql`assinatura_ciclo_proximo = 'semanal'`)).rejects.toSatisfy(viola('tenants_assinatura_ciclo_proximo_valido'));
    await expect(tenta(sql`assinatura_forma_proxima = 'dinheiro'`)).rejects.toSatisfy(viola('tenants_assinatura_forma_proxima_valida'));
    await expect(tenta(sql`asaas_ambiente = 'teste', asaas_cliente_id = 'cus_1'`)).rejects.toSatisfy(viola('tenants_asaas_ambiente_valido'));
    await expect(tenta(sql`asaas_cliente_id = 'cus_1'`)).rejects.toSatisfy(viola('tenants_asaas_coerente'));
    await expect(tenta(sql`asaas_ambiente = 'sandbox'`)).rejects.toSatisfy(viola('tenants_asaas_coerente'));
  });

  it('cliente do Asaas único por ambiente', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const C = await novoTenant(app.db);
    const cliente = `cus_${randomUUID().slice(0, 8)}`;
    await admin(sql`update tenants set asaas_ambiente = 'sandbox', asaas_cliente_id = ${cliente} where id = ${A.tenantId}`);
    await expect(admin(sql`update tenants set asaas_ambiente = 'sandbox', asaas_cliente_id = ${cliente} where id = ${B.tenantId}`)).rejects.toSatisfy(
      repetida('tenants_asaas_cliente_unico'),
    );
    await admin(sql`update tenants set asaas_ambiente = 'producao', asaas_cliente_id = ${cliente} where id = ${C.tenantId}`);
  });
});

describe('cobranca_config ganha a nota fiscal e os consultórios de teste', () => {
  it('nascem vazios; a nutri e o worker não mudam; a admin muda', async () => {
    const A = await novoTenant(app.db);
    const { rows } = await admin(sql`select nf_servico_id, nf_servico_codigo, nf_servico_nome, nf_aliquota_iss, nf_descricao, consultorios_de_teste from cobranca_config`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ nf_servico_id: null, nf_servico_codigo: null, nf_servico_nome: null, nf_aliquota_iss: null, nf_descricao: null });
    const mudar = sql`update cobranca_config set consultorios_de_teste = array[${A.tenantId}]::uuid[], nf_aliquota_iss = 2.5`;
    await expect(comoNutri(A.ctx, mudar)).rejects.toSatisfy(negado);
    await expect(comoWorker(A.tenantId, mudar, true)).rejects.toSatisfy(negado);
    try {
      await admin(mudar);
      const r = (await admin(sql`select consultorios_de_teste, nf_aliquota_iss from cobranca_config`)).rows[0];
      expect(r).toEqual({ consultorios_de_teste: [A.tenantId], nf_aliquota_iss: '2.50' });
    } finally {
      await admin(sql`update cobranca_config set consultorios_de_teste = '{}', nf_aliquota_iss = null`);
    }
  });
});

describe('cobrancas', () => {
  it('a nutri cria só criando, em nome próprio; com outro status ou outra pessoa, 42501', async () => {
    const A = await novoTenant(app.db);
    expect(idDe(await comoNutri(A.ctx, nova(A.tenantId)))).toMatch(/[0-9a-f-]{36}/);
    await expect(comoNutri(A.ctx, nova(A.tenantId, { tipo: 'diferenca', status: 'pendente' }))).rejects.toSatisfy(negado);
    await expect(comoNutri(A.ctx, nova(A.tenantId, { tipo: 'diferenca', por: sql`${randomUUID()}::uuid` }))).rejects.toSatisfy(negado);
    await expect(comoNutri(A.ctx, nova(A.tenantId, { tipo: 'diferenca', por: sql`null` }))).rejects.toSatisfy(negado);
  });

  it('a nutri liga a própria criando a pendente; não leva pendente a paga; o worker leva; a nutri cancela a aberta', async () => {
    const A = await novoTenant(app.db);
    const id = idDe(await comoNutri(A.ctx, nova(A.tenantId)));
    await comoNutri(A.ctx, sql`update cobrancas set status = 'pendente', asaas_id = ${`pay_${id}`}, link_fatura = 'https://sandbox.asaas.com/i/x', updated_at = now() where id = ${id}`);
    await expect(comoNutri(A.ctx, sql`update cobrancas set status = 'paga', pago_em = now() where id = ${id}`)).rejects.toSatisfy(negado);
    await expect(comoNutri(A.ctx, sql`update cobrancas set status = 'paga' where id = ${id}`)).rejects.toSatisfy(negado);
    await expect(comoNutri(A.ctx, sql`update cobrancas set valor_centavos = 1 where id = ${id}`)).rejects.toSatisfy(negado);
    await comoNutri(A.ctx, sql`update cobrancas set status = status where id = ${id}`); // UPDATE sem mudança passa
    await comoWorker(A.tenantId, sql`update cobrancas set status = 'paga', pago_em = now(), nota_status = 'agendada' where id = ${id}`);
    const r = await comoNutri(A.ctx, sql`select status, asaas_id from cobrancas where id = ${id}`);
    expect(r.rows).toEqual([{ status: 'paga', asaas_id: `pay_${id}` }]);
    // paga não vai a cancelada pela nutricionista
    await expect(comoNutri(A.ctx, sql`update cobrancas set status = 'cancelada' where id = ${id}`)).rejects.toSatisfy(negado);

    // a nutricionista cancela a aberta, inclusive a criada pelo worker (renovação)
    const daRenovacao = idDe(await comoWorker(A.tenantId, nova(A.tenantId, { status: 'pendente', por: sql`null` })));
    await expect(comoNutri(A.ctx, sql`update cobrancas set status = 'pendente', link_fatura = 'x' where id = ${daRenovacao}`)).rejects.toSatisfy(negado);
    await expect(comoNutri(A.ctx, sql`update cobrancas set status = 'cancelada', asaas_id = 'pay_outro' where id = ${daRenovacao}`)).rejects.toSatisfy(negado);
    await comoNutri(A.ctx, sql`update cobrancas set status = 'cancelada', updated_at = now() where id = ${daRenovacao}`);
  });

  it('a nutri só liga a criando que é dela, a pendente ou falhou', async () => {
    const A = await novoTenant(app.db);
    const outra: TenantContext = { ...A.ctx, actorUserId: randomUUID() };
    const id = idDe(await comoNutri(outra, nova(A.tenantId)));
    await expect(comoNutri(A.ctx, sql`update cobrancas set status = 'pendente', asaas_id = 'pay_1' where id = ${id}`)).rejects.toSatisfy(negado);
    await expect(comoNutri(outra, sql`update cobrancas set status = 'paga' where id = ${id}`)).rejects.toSatisfy(negado);
    await expect(comoNutri(outra, sql`update cobrancas set status = 'falhou', solicitado_por = ${A.nutriId} where id = ${id}`)).rejects.toSatisfy(negado);
    await comoNutri(outra, sql`update cobrancas set status = 'falhou' where id = ${id}`);
  });

  it('o worker insere em qualquer status e não muda id, tenant_id, ambiente, tipo nem created_at', async () => {
    const A = await novoTenant(app.db);
    const id = idDe(await comoWorker(A.tenantId, nova(A.tenantId, { status: 'pendente', por: sql`null` })));
    await comoWorker(A.tenantId, nova(A.tenantId, { status: 'paga', por: sql`null` }));
    for (const s of [sql`ambiente = 'producao'`, sql`tipo = 'diferenca'`, sql`created_at = now() - interval '1 day'`, sql`id = gen_random_uuid()`]) {
      await expect(comoWorker(A.tenantId, sql`update cobrancas set ${s} where id = ${id}`)).rejects.toSatisfy(negado);
    }
    await comoWorker(A.tenantId, sql`update cobrancas set status = 'vencida', vencimento = '2027-02-08', duplicidade = true where id = ${id}`);
  });

  it('a recepção não lê nenhuma linha nem grava; o paciente também não; DELETE é recusado', async () => {
    const A = await novoTenant(app.db);
    const id = idDe(await comoNutri(A.ctx, nova(A.tenantId)));
    const recepcao: TenantContext = { tenantId: A.tenantId, role: 'recepcao', actorUserId: randomUUID() };
    expect((await comoNutri(recepcao, sql`select 1 from cobrancas`)).rows).toEqual([]);
    expect((await comoNutri(recepcao, sql`update cobrancas set status = 'cancelada' where id = ${id}`)).rowCount).toBe(0);
    await expect(comoNutri(recepcao, nova(A.tenantId, { tipo: 'diferenca' }))).rejects.toSatisfy(negado);
    const paciente: TenantContext = { tenantId: A.tenantId, role: 'paciente', patientId: randomUUID(), actorUserId: randomUUID() };
    expect((await comoNutri(paciente, sql`select 1 from cobrancas`)).rows).toEqual([]);
    await expect(comoNutri(A.ctx, sql`delete from cobrancas where id = ${id}`)).rejects.toSatisfy(semPrivilegio);
    await expect(comoWorker(A.tenantId, sql`delete from cobrancas where id = ${id}`)).rejects.toSatisfy(semPrivilegio);
    // outro consultório: a nutricionista de B não vê nem muda a de A
    const B = await novoTenant(app.db);
    expect((await comoNutri(B.ctx, sql`select 1 from cobrancas where id = ${id}`)).rows).toEqual([]);
    expect((await comoNutri(B.ctx, sql`update cobrancas set status = 'cancelada' where id = ${id}`)).rowCount).toBe(0);
  });

  it('uma aberta por tipo e ambiente; a agendada fica fora; agendada só da assinatura', async () => {
    const A = await novoTenant(app.db);
    await comoNutri(A.ctx, nova(A.tenantId));
    await expect(comoNutri(A.ctx, nova(A.tenantId))).rejects.toSatisfy(repetida('cobrancas_uma_aberta'));
    await expect(comoWorker(A.tenantId, nova(A.tenantId, { status: 'vencida', por: sql`null` }))).rejects.toSatisfy(repetida('cobrancas_uma_aberta'));
    await comoNutri(A.ctx, nova(A.tenantId, { tipo: 'diferenca' }));
    await comoNutri(A.ctx, nova(A.tenantId, { ambiente: 'producao' }));

    const B = await novoTenant(app.db);
    await comoWorker(B.tenantId, nova(B.tenantId, { status: 'pendente', forma: 'cartao', assinatura: 'sub_1', por: sql`null` }));
    await comoWorker(B.tenantId, nova(B.tenantId, { status: 'agendada', forma: 'cartao', assinatura: 'sub_1', por: sql`null` }));
    await expect(comoWorker(B.tenantId, nova(B.tenantId, { tipo: 'diferenca', status: 'agendada', forma: 'cartao', por: sql`null` }))).rejects.toSatisfy(
      viola('cobrancas_agendada_da_assinatura'),
    );
  });

  it('CHECKs: parcelas só no cartão e até 3; valor positivo; status, tipo, forma e nota conhecidos', async () => {
    const A = await novoTenant(app.db);
    const w = (s: SQL) => comoWorker(A.tenantId, s);
    await expect(w(nova(A.tenantId, { parcelas: 2, forma: 'pix', status: 'paga', por: sql`null` }))).rejects.toSatisfy(viola('cobrancas_parcelas_validas'));
    await expect(w(nova(A.tenantId, { parcelas: 4, forma: 'cartao', status: 'paga', por: sql`null` }))).rejects.toSatisfy(viola('cobrancas_parcelas_validas'));
    await w(nova(A.tenantId, { parcelas: 3, forma: 'cartao', status: 'paga', por: sql`null` }));
    await expect(w(nova(A.tenantId, { status: 'esquecida', por: sql`null` }))).rejects.toSatisfy(viola('cobrancas_status_valido'));
    await expect(w(nova(A.tenantId, { tipo: 'bonus', status: 'paga', por: sql`null` }))).rejects.toSatisfy(viola('cobrancas_tipo_valido'));
    await expect(w(nova(A.tenantId, { forma: 'dinheiro', status: 'paga', por: sql`null` }))).rejects.toSatisfy(viola('cobrancas_forma_valida'));
    await expect(w(nova(A.tenantId, { ambiente: 'teste', status: 'paga', por: sql`null` }))).rejects.toSatisfy(viola('cobrancas_ambiente_valido'));
    const id = idDe(await w(nova(A.tenantId, { status: 'paga', por: sql`null` })));
    await expect(w(sql`update cobrancas set valor_centavos = 0 where id = ${id}`)).rejects.toSatisfy(viola('cobrancas_valor_positivo'));
    await expect(w(sql`update cobrancas set nota_status = 'emitida' where id = ${id}`)).rejects.toSatisfy(viola('cobrancas_nota_status_valido'));
    await expect(w(sql`update cobrancas set plano = 'ouro' where id = ${id}`)).rejects.toSatisfy(viola('cobrancas_plano_valido'));
    await expect(w(sql`update cobrancas set ciclo = 'semanal' where id = ${id}`)).rejects.toSatisfy(viola('cobrancas_ciclo_valido'));
  });

  it('o asaas_id é único por ambiente', async () => {
    const A = await novoTenant(app.db);
    const pay = `pay_${randomUUID().slice(0, 8)}`;
    const a = idDe(await comoWorker(A.tenantId, nova(A.tenantId, { status: 'paga', por: sql`null` })));
    const b = idDe(await comoWorker(A.tenantId, nova(A.tenantId, { status: 'paga', por: sql`null` })));
    const c = idDe(await comoWorker(A.tenantId, nova(A.tenantId, { status: 'paga', ambiente: 'producao', por: sql`null` })));
    await comoWorker(A.tenantId, sql`update cobrancas set asaas_id = ${pay} where id = ${a}`);
    await expect(comoWorker(A.tenantId, sql`update cobrancas set asaas_id = ${pay} where id = ${b}`)).rejects.toSatisfy(repetida('cobrancas_asaas_id_unico'));
    await comoWorker(A.tenantId, sql`update cobrancas set asaas_id = ${pay} where id = ${c}`);
  });
});

describe('asaas_eventos (só o contexto vazio grava)', () => {
  it('o contexto vazio insere sem duplicar; worker e nutri recebem 42501', async () => {
    const A = await novoTenant(app.db);
    const evento = `evt_${randomUUID()}`;
    const gravar = sql`insert into asaas_eventos (id, evento, recurso_id, cliente_id) values (${evento}, 'PAYMENT_CONFIRMED', 'pay_1', 'cus_1') on conflict (id) do nothing`;
    expect((await admin(gravar)).rowCount).toBe(1);
    expect((await admin(gravar)).rowCount).toBe(0);
    const r = (await admin(sql`select evento, recebido_em is not null as recebido, processado_em, resultado from asaas_eventos where id = ${evento}`)).rows;
    expect(r).toEqual([{ evento: 'PAYMENT_CONFIRMED', recebido: true, processado_em: null, resultado: null }]);
    await admin(sql`update asaas_eventos set processado_em = now(), resultado = 'aplicado' where id = ${evento}`);
    await expect(admin(sql`update asaas_eventos set resultado = 'outro' where id = ${evento}`)).rejects.toSatisfy(viola('asaas_eventos_resultado_valido'));
    const outro = sql`insert into asaas_eventos (id, evento) values (${`evt_${randomUUID()}`}, 'PAYMENT_RECEIVED')`;
    await expect(comoWorker(A.tenantId, outro)).rejects.toSatisfy(negado);
    await expect(comoWorker(A.tenantId, outro, true)).rejects.toSatisfy(negado);
    await expect(comoNutri(A.ctx, outro)).rejects.toSatisfy(negado);
    await expect(comoWorker(A.tenantId, sql`update asaas_eventos set resultado = 'ignorado' where id = ${evento}`)).rejects.toSatisfy(negado);
    await expect(comoWorker(A.tenantId, sql`delete from asaas_eventos where id = ${evento}`)).rejects.toSatisfy(negado);
    await admin(sql`delete from asaas_eventos where id = ${evento}`);
  });
});

describe('admin_actions', () => {
  it('aceita as quatro ações novas sem alvo e as recusa com alvo', async () => {
    const A = await novoTenant(app.db);
    for (const acao of ['ligar_bloqueio', 'desligar_bloqueio', 'configurar_nota_fiscal', 'definir_consultorios_teste']) {
      await admin(sql`insert into admin_actions (acao, origem) values (${acao}, 'cli')`);
      await expect(admin(sql`insert into admin_actions (acao, alvo_tenant_id, origem) values (${acao}, ${A.tenantId}, 'cli')`)).rejects.toSatisfy(
        viola('admin_actions_alvo_coerente'),
      );
    }
  });
});
