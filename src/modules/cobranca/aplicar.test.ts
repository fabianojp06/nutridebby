import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { criarSimuladorAsaas, type SimuladorAsaas } from '../../../test/asaas-simulador';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Db, Tx } from '@/db/client';
import * as schema from '@/db/schema';
import { asaasEventos, cobrancas, tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import { acessoDoConsultorio } from '@/modules/assinatura/acesso';
import { rodarMotor } from '@/modules/assinatura/motor';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import { retomarCiclo } from '@/modules/plataforma/assinatura';
import { aplicarSituacaoDaCobranca, type JobDaCobranca } from './aplicar';
import { criarClienteAsaas, type ClienteAsaas, type CobrancaAsaas } from './asaas/cliente';
import { processarEventoAsaas } from './eventos-job';

// Planos e Cobrança, Entrega 3 (Task 4, Review Focus 1 e 2): a aplicação da situação da cobrança relida no Asaas. Alguns
// casos rodam o motor da E2 no dia seguinte, e o motor varre TODAS as contas e lê a chave global da cobrança: um banco
// clonado só para este arquivo (test/ddl.ts), como em motor.test.ts.
const banco = bancoProprioParaDdl();
let app: { pool: Pool; db: Db };
let dono: Db;
beforeAll(() => {
  app = makeDb(banco.appUrl);
  dono = drizzle({ client: banco.pool, schema }) as unknown as Db;
});
afterAll(async () => {
  await app.pool.end();
});
afterEach(async () => {
  await dono.execute(sql`update cobranca_config set ligada_em = null, bloqueio_ligado = false`);
  await dono.execute(sql`update tenants set assinatura_estado = 'isenta', assinatura_pausa_de = null, assinatura_pausa_dias = null, status = 'ativa'`);
});

const APP = 'https://app.teste.dev';
/** 12:00 de Brasília do dia. */
const em = (dia: string) => new Date(`${dia}T15:00:00Z`);

type Caixa = { emails: EmailMessage[]; jobs: JobDaCobranca[]; enfileirar: (m: EmailMessage, tx: Tx) => Promise<void>; enfileirarJob: (j: JobDaCobranca, tx: Tx) => Promise<void> };
function caixa(): Caixa {
  const emails: EmailMessage[] = [];
  const jobs: JobDaCobranca[] = [];
  return {
    emails,
    jobs,
    enfileirar: async (m, tx) => {
      expect(tx).toBeDefined();
      emails.push(m);
    },
    enfileirarJob: async (j, tx) => {
      expect(tx).toBeDefined();
      jobs.push(j);
    },
  };
}

type Mundo = { sim: SimuladorAsaas; asaas: ClienteAsaas };
const mundo = (): Mundo => {
  const sim = criarSimuladorAsaas();
  return { sim, asaas: criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: { info: () => undefined, warn: () => undefined, error: () => undefined } }) };
};

type Conta = TenantDeTeste & { nome: string; email: string; clienteId: string };

/** Um consultório com o cliente no Asaas (sandbox) e a assinatura do jeito pedido (gravada pelo dono, como a admin). */
async function conta(
  m: Mundo,
  c: {
    estado: EstadoAssinatura;
    estadoEm?: Date;
    plano?: string | null;
    periodoInicio?: string | null;
    periodoFim?: string | null;
    ciclo?: string | null;
    forma?: string | null;
    pausaDe?: string | null;
    pausaDias?: number | null;
    assinaturaId?: string | null;
    planoProximo?: string | null;
  },
): Promise<Conta> {
  const nome = `Consultório ${randomUUID().slice(0, 6)}`;
  const T = await novoTenant(app.db, nome);
  const [u] = await app.db.select({ email: user.email }).from(user).where(eq(user.tenantId, T.tenantId));
  const cliente = await m.asaas.criarCliente({ nome: 'Pagadora de Teste', cpfCnpj: '52998224725', email: 'pagadora@nutridebby.test', referencia: T.tenantId });
  await dono
    .update(tenants)
    .set({
      assinaturaEstado: c.estado,
      assinaturaEstadoEm: c.estadoEm ?? em('2027-01-01'),
      plano: c.plano ?? null,
      assinaturaPeriodoInicio: c.periodoInicio ?? null,
      assinaturaPeriodoFim: c.periodoFim ?? null,
      assinaturaCiclo: c.ciclo ?? null,
      assinaturaForma: c.forma ?? null,
      assinaturaCicloRef: c.estado === 'em_atraso' && c.periodoFim ? c.periodoFim : '2027-01-01',
      assinaturaPausaDe: c.pausaDe ?? null,
      assinaturaPausaDias: c.pausaDias ?? null,
      assinaturaPlanoProximo: c.planoProximo ?? null,
      asaasAmbiente: 'sandbox',
      asaasClienteId: cliente.id,
      asaasAssinaturaId: c.assinaturaId ?? null,
    })
    .where(eq(tenants.id, T.tenantId));
  return { ...T, nome, email: u.email, clienteId: cliente.id };
}

type NovaCobranca = {
  tipo?: 'periodo' | 'diferenca';
  plano?: string;
  ciclo?: string;
  forma?: string;
  parcelas?: number;
  valor: number;
  vencimento: string;
  status?: string;
  asaasId?: string | null;
  parcelamentoId?: string | null;
  assinaturaId?: string | null;
};
/** A linha em `cobrancas`, gravada pelo worker (como a renovação e a tela fazem pelo caminho delas). */
async function linhaDeCobranca(T: Conta, c: NovaCobranca): Promise<string> {
  const [l] = await withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) =>
      tx
        .insert(cobrancas)
        .values({
          tenantId: T.tenantId,
          ambiente: 'sandbox',
          tipo: c.tipo ?? 'periodo',
          plano: c.plano ?? 'essencial',
          ciclo: c.ciclo ?? 'mensal',
          forma: c.forma ?? 'pix',
          parcelas: c.parcelas ?? 1,
          valorCentavos: c.valor,
          vencimento: c.vencimento,
          status: c.status ?? 'pendente',
          asaasId: c.asaasId ?? null,
          asaasParcelamentoId: c.parcelamentoId ?? null,
          asaasAssinaturaId: c.assinaturaId ?? null,
        })
        .returning({ id: cobrancas.id }),
    app.db,
  );
  return l.id;
}

/** PIX (ou boleto) criado no simulador e a linha dele no banco. */
async function cobrancaPix(m: Mundo, T: Conta, c: Omit<NovaCobranca, 'asaasId'> & { forma?: 'pix' | 'boleto' }): Promise<{ id: string; asaasId: string }> {
  const referencia = randomUUID();
  const a = await m.asaas.criarCobranca({ clienteId: T.clienteId, forma: c.forma === 'boleto' ? 'BOLETO' : 'PIX', valorCentavos: c.valor, vencimento: c.vencimento, descricao: 'NutriDeby', referencia, parcelas: 1 });
  const id = await linhaDeCobranca(T, { ...c, asaasId: a.id });
  return { id, asaasId: a.id };
}

const aplicar = (T: Conta, c: CobrancaAsaas, agora: Date, cx: Caixa, extra: { parcelas?: CobrancaAsaas[] } = {}) =>
  withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) => aplicarSituacaoDaCobranca(tx, T.tenantId, c, agora, { ambiente: 'sandbox', enfileirar: cx.enfileirar, enfileirarJob: cx.enfileirarJob, appUrl: APP, ...extra }),
    app.db,
  );

const tenant = async (T: Conta) => (await dono.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0];
const cobranca = async (id: string) => (await dono.select().from(cobrancas).where(eq(cobrancas.id, id)))[0];
const cobrancasDe = async (T: Conta) => dono.select().from(cobrancas).where(eq(cobrancas.tenantId, T.tenantId));

async function ligarCobranca(c: { bloqueio: boolean }) {
  await dono.execute(sql`update cobranca_config set ligada_em = ${em('2027-01-01').toISOString()}, bloqueio_ligado = ${c.bloqueio}`);
}
// E3-04: o motor enfileira o asaas-assinatura-cancelar na ida a so_exportar (o banco clonado não tem as filas do pg-boss)
const motor = (agora: Date) => rodarMotor(app.db, agora, { enfileirar: async () => undefined, appUrl: APP, enfileirarJob: async () => undefined });

describe('aplicarSituacaoDaCobranca: o pagamento move a assinatura', () => {
  it('teste → ativa: PIX da tela pago → ativa, início hoje, fim hoje + 1 mês, ciclo_ref hoje, primeiro pagamento e um pagamento_confirmado por nutricionista', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', estadoEm: em('2027-01-25') });
    const outra = `nutri2-${randomUUID().slice(0, 8)}@teste.dev`;
    await app.db.insert(user).values({ id: randomUUID(), name: 'Outra', email: outra, appRole: 'nutri', tenantId: T.tenantId });
    const c = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-02-13' });
    m.sim.pagar(c.asaasId, '2027-02-10');
    const cx = caixa();
    const agora = em('2027-02-10');
    expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), agora, cx)).toBe('pago');

    const t = await tenant(T);
    expect({
      estado: t.assinaturaEstado,
      plano: t.plano,
      inicio: t.assinaturaPeriodoInicio,
      fim: t.assinaturaPeriodoFim,
      ref: t.assinaturaCicloRef,
      ciclo: t.assinaturaCiclo,
      forma: t.assinaturaForma,
    }).toEqual({ estado: 'ativa', plano: 'essencial', inicio: '2027-02-10', fim: '2027-03-10', ref: '2027-02-10', ciclo: 'mensal', forma: 'pix' });
    expect(t.assinaturaEstadoEm.getTime()).toBe(agora.getTime());
    expect(t.assinaturaPrimeiroPagamentoEm?.getTime()).toBe(agora.getTime());
    const l = await cobranca(c.id);
    expect([l.status, l.pagoEm?.getTime(), l.duplicidade]).toEqual(['paga', agora.getTime(), false]);

    const confirmados = cx.emails.filter((e) => e.tipo === 'pagamento_confirmado');
    expect(confirmados.map((e) => e.para).sort()).toEqual([T.email, outra].sort());
    expect(confirmados[0]).toEqual({ tipo: 'pagamento_confirmado', para: confirmados[0].para, consultorio: T.nome, valor: 'R$ 49,90', periodoAte: '10/03/2027', link: `${APP}/conta/pagamento` });
    expect(cx.jobs).toEqual([{ fila: 'asaas-nota', dados: { tenantId: T.tenantId, cobrancaId: c.id } }]);
  });

  describe('Review Focus 1: webhook repetido e fora de ordem', () => {
    it('CONFIRMED depois RECEIVED da mesma cobrança: o período estende uma vez; OVERDUE depois do RECEIVED: continua paga', async () => {
      const m = mundo();
      const T = await conta(m, { estado: 'ativa', plano: 'essencial', periodoInicio: '2027-02-10', periodoFim: '2027-03-10', ciclo: 'mensal', forma: 'pix' });
      const c = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-03-10' });
      m.sim.pagar(c.asaasId, '2027-03-02');
      const lida = await m.asaas.lerCobranca(c.asaasId);
      const cx = caixa();
      expect(await aplicar(T, { ...lida, status: 'CONFIRMED' }, em('2027-03-02'), cx)).toBe('pago');
      expect(await aplicar(T, { ...lida, status: 'RECEIVED' }, em('2027-03-03'), cx)).toBe('sem_mudanca');
      expect(await aplicar(T, { ...lida, status: 'OVERDUE' }, em('2027-03-11'), cx)).toBe('sem_mudanca');
      const t = await tenant(T);
      expect([t.assinaturaPeriodoInicio, t.assinaturaPeriodoFim, t.assinaturaEstado]).toEqual(['2027-03-10', '2027-04-10', 'ativa']);
      expect((await cobranca(c.id)).status).toBe('paga');
      expect(cx.emails.filter((e) => e.tipo === 'pagamento_confirmado')).toHaveLength(1);
      expect(cx.jobs.filter((j) => j.fila === 'asaas-nota')).toHaveLength(1);
    });

    it('o mesmo evento processado duas vezes → ja_processado; dois jobs concorrentes da mesma cobrança → uma só extensão', async () => {
      const m = mundo();
      const T = await conta(m, { estado: 'ativa', plano: 'consultorio', periodoInicio: '2027-02-10', periodoFim: '2027-03-10', ciclo: 'mensal', forma: 'boleto' });
      const c = await cobrancaPix(m, T, { forma: 'boleto', plano: 'consultorio', valor: 8990, vencimento: '2027-03-10' });
      m.sim.pagar(c.asaasId, '2027-03-05');
      const eventos = [`evt_${randomUUID()}`, `evt_${randomUUID()}`, `evt_${randomUUID()}`];
      await app.db.insert(asaasEventos).values(eventos.map((id, i) => ({ id, evento: i === 0 ? 'PAYMENT_CONFIRMED' : 'PAYMENT_RECEIVED', recursoId: c.asaasId, clienteId: T.clienteId })));
      const cx = caixa();
      const deps = { db: app.db, asaas: m.asaas, ambiente: 'sandbox' as const, agora: em('2027-03-05'), enfileirar: cx.enfileirar, enfileirarJob: cx.enfileirarJob, appUrl: APP };
      expect(await processarEventoAsaas({ eventoId: eventos[0] }, deps)).toBe('aplicado');
      expect(await processarEventoAsaas({ eventoId: eventos[0] }, deps)).toBe('ja_processado');
      const [r1, r2] = await Promise.allSettled([processarEventoAsaas({ eventoId: eventos[1] }, deps), processarEventoAsaas({ eventoId: eventos[2] }, deps)]);
      expect([r1.status, r2.status]).toEqual(['fulfilled', 'fulfilled']);
      expect((await tenant(T)).assinaturaPeriodoFim).toBe('2027-04-10');
      expect(cx.emails.filter((e) => e.tipo === 'pagamento_confirmado')).toHaveLength(1);
      const marcados = await dono.select().from(asaasEventos).where(sql`${asaasEventos.id} in (${sql.join(eventos.map((e) => sql`${e}`), sql`, `)})`);
      expect(marcados.every((e) => e.processadoEm !== null)).toBe(true);
    });

    it('dois jobs concorrentes aplicando a mesma cobrança (Promise.allSettled) → uma só extensão', async () => {
      const m = mundo();
      const T = await conta(m, { estado: 'em_atraso', plano: 'essencial', periodoInicio: '2027-01-10', periodoFim: '2027-02-10', ciclo: 'mensal', forma: 'pix' });
      const c = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-02-10', status: 'vencida' });
      m.sim.pagar(c.asaasId, '2027-02-12');
      const lida = await m.asaas.lerCobranca(c.asaasId);
      const cx = caixa();
      const rs = await Promise.allSettled([aplicar(T, lida, em('2027-02-12'), cx), aplicar(T, lida, em('2027-02-12'), cx)]);
      expect(rs.map((r) => (r.status === 'fulfilled' ? r.value : 'erro')).sort()).toEqual(['pago', 'sem_mudanca']);
      expect((await tenant(T)).assinaturaPeriodoFim).toBe('2027-03-10');
    });
  });

  describe('Review Focus 2: pagamento de conta fechada e de cobrança cancelada', () => {
    it('so_exportar paga → ativa na hora, com estado_em e ciclo_ref novos, e o acesso volta a `aberto`', async () => {
      const m = mundo();
      const T = await conta(m, { estado: 'so_exportar', estadoEm: em('2027-02-01'), plano: 'essencial', periodoFim: '2027-01-20', ciclo: 'mensal', forma: 'pix' });
      expect(acessoDoConsultorio({ status: 'ativa', assinaturaEstado: (await tenant(T)).assinaturaEstado })).toBe('so_exportar');
      const c = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-02-13' });
      m.sim.pagar(c.asaasId, '2027-02-10');
      const agora = em('2027-02-10');
      expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), agora, caixa())).toBe('pago');
      const t = await tenant(T);
      expect([t.assinaturaEstado, t.assinaturaPeriodoInicio, t.assinaturaPeriodoFim, t.assinaturaCicloRef]).toEqual(['ativa', '2027-02-10', '2027-03-10', '2027-02-10']);
      expect(t.assinaturaEstadoEm.getTime()).toBe(agora.getTime());
      expect(acessoDoConsultorio(t)).toBe('aberto');
    });

    it('encerrada sem eliminação → ativa, e (rev. 15) a marca e o inventário da eliminação são limpos', async () => {
      const m = mundo();
      const T = await conta(m, { estado: 'encerrada', estadoEm: em('2027-01-30'), plano: 'consultorio' });
      await dono.update(tenants).set({ eliminacaoAvisadaEm: em('2027-01-30'), eliminacaoInventario: { pacientes: 3 } }).where(eq(tenants.id, T.tenantId));
      const c = await cobrancaPix(m, T, { plano: 'consultorio', valor: 8990, vencimento: '2027-02-13' });
      m.sim.pagar(c.asaasId, '2027-02-10');
      expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), em('2027-02-10'), caixa())).toBe('pago');
      const t = await tenant(T);
      expect([t.assinaturaEstado, t.plano, t.assinaturaPeriodoFim, t.eliminacaoAvisadaEm, t.eliminacaoInventario]).toEqual(['ativa', 'consultorio', '2027-03-10', null, null]);
    });

    it('encerrada com dados_eliminados_em → continua encerrada e a cobrança fica `duplicidade`, sem e-mail de confirmação', async () => {
      const m = mundo();
      const T = await conta(m, { estado: 'encerrada', estadoEm: em('2027-01-30'), plano: 'consultorio' });
      await dono.update(tenants).set({ dadosEliminadosEm: em('2027-02-05') }).where(eq(tenants.id, T.tenantId));
      const c = await cobrancaPix(m, T, { plano: 'consultorio', valor: 8990, vencimento: '2027-02-13' });
      m.sim.pagar(c.asaasId, '2027-02-10');
      const cx = caixa();
      expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), em('2027-02-10'), cx)).toBe('duplicidade');
      const t = await tenant(T);
      expect([t.assinaturaEstado, t.assinaturaPeriodoFim]).toEqual(['encerrada', null]);
      expect(await cobranca(c.id)).toMatchObject({ status: 'paga', duplicidade: true });
      expect(cx.emails).toEqual([]);
    });

    it('cobrança `cancelada` paga com a conta `ativa` → duplicidade e o período intacto; com a conta em so_exportar → reabre', async () => {
      const m = mundo();
      const A = await conta(m, { estado: 'ativa', plano: 'essencial', periodoInicio: '2027-02-10', periodoFim: '2027-03-10', ciclo: 'mensal', forma: 'pix' });
      const ca = await cobrancaPix(m, A, { valor: 4990, vencimento: '2027-03-10', status: 'cancelada' });
      m.sim.pagar(ca.asaasId, '2027-03-01');
      expect(await aplicar(A, await m.asaas.lerCobranca(ca.asaasId), em('2027-03-01'), caixa())).toBe('duplicidade');
      expect((await tenant(A)).assinaturaPeriodoFim).toBe('2027-03-10');
      expect(await cobranca(ca.id)).toMatchObject({ status: 'paga', duplicidade: true });

      const B = await conta(m, { estado: 'so_exportar', estadoEm: em('2027-02-20'), plano: 'essencial', periodoFim: '2027-02-10', ciclo: 'mensal', forma: 'pix' });
      const cb = await cobrancaPix(m, B, { valor: 4990, vencimento: '2027-02-10', status: 'cancelada' });
      m.sim.pagar(cb.asaasId, '2027-03-01');
      expect(await aplicar(B, await m.asaas.lerCobranca(cb.asaasId), em('2027-03-01'), caixa())).toBe('pago');
      expect([(await tenant(B)).assinaturaEstado, (await tenant(B)).assinaturaPeriodoFim]).toEqual(['ativa', '2027-04-01']);
      expect(await cobranca(cb.id)).toMatchObject({ status: 'paga', duplicidade: false });
    });

    it('(revisão final) corrida com o cancelamento da renovação: o passo 2 leva a linha a `cancelada` entre a leitura e o UPDATE da aplicação → o pagamento não se perde (vira duplicidade, Decisão 9)', async () => {
      const m = mundo();
      const T = await conta(m, { estado: 'ativa', plano: 'essencial', periodoInicio: '2027-02-10', periodoFim: '2027-03-10', ciclo: 'mensal', forma: 'pix' });
      const c = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-03-10' });
      m.sim.pagar(c.asaasId, '2027-03-05');
      const lida = await m.asaas.lerCobranca(c.asaasId);
      await dono.update(tenants).set({ assinaturaRenovacaoCanceladaEm: em('2027-03-05') }).where(eq(tenants.id, T.tenantId));

      // o passo 2 de cancelarRenovacao (sessão nutri) segura a linha `cancelada` sem commit…
      let soltar!: () => void;
      const solta = new Promise<void>((r) => (soltar = r));
      let travou!: () => void;
      const travada = new Promise<void>((r) => (travou = r));
      const passo2 = withTenant(
        T.ctx,
        async (tx) => {
          await tx.update(cobrancas).set({ status: 'cancelada', updatedAt: em('2027-03-05') }).where(eq(cobrancas.id, c.id));
          travou();
          await solta;
        },
        app.db,
      );
      await travada;
      // …a aplicação começa e espera uma trava (na leitura da linha ou no UPDATE)…
      const aplicacao = aplicar(T, lida, em('2027-03-05'), caixa());
      let esperando = false;
      for (let i = 0; i < 200 && !esperando; i++) {
        const r = await dono.execute(sql`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query ilike '%cobrancas%'`);
        esperando = (r.rows[0] as { n: number }).n > 0;
        if (!esperando) await new Promise((r) => setTimeout(r, 25));
      }
      expect(esperando, 'a aplicação devia estar esperando a trava da linha').toBe(true);
      // …e o passo 2 faz o commit
      soltar();
      await passo2;
      expect(await aplicacao).toBe('duplicidade');
      expect(await cobranca(c.id)).toMatchObject({ status: 'paga', duplicidade: true });
    });
  });

  it('renovação em atraso: em_atraso com fim 10/02, pago em 14/02 → fim 10/03 (a data se mantém)', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'em_atraso', estadoEm: em('2027-02-11'), plano: 'essencial', periodoInicio: '2027-01-10', periodoFim: '2027-02-10', ciclo: 'mensal', forma: 'boleto' });
    const c = await cobrancaPix(m, T, { forma: 'boleto', valor: 4990, vencimento: '2027-02-10', status: 'vencida' });
    m.sim.pagar(c.asaasId, '2027-02-14');
    expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), em('2027-02-14'), caixa())).toBe('pago');
    const t = await tenant(T);
    expect([t.assinaturaEstado, t.assinaturaPeriodoInicio, t.assinaturaPeriodoFim, t.assinaturaCicloRef]).toEqual(['ativa', '2027-02-10', '2027-03-10', '2027-02-14']);
  });

  it('(rev. 6) em_atraso com fim 10/01 pago em 20/02 → começa no dia do pagamento (20/02 a 20/03), e o motor do dia seguinte a mantém ativa', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'em_atraso', estadoEm: em('2027-01-11'), plano: 'essencial', periodoInicio: '2026-12-10', periodoFim: '2027-01-10', ciclo: 'mensal', forma: 'pix' });
    const c = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-01-10', status: 'vencida' });
    m.sim.pagar(c.asaasId, '2027-02-20');
    expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), em('2027-02-20'), caixa())).toBe('pago');
    expect([(await tenant(T)).assinaturaPeriodoInicio, (await tenant(T)).assinaturaPeriodoFim]).toEqual(['2027-02-20', '2027-03-20']);
    await ligarCobranca({ bloqueio: false });
    await motor(new Date('2027-02-21T11:00:00Z'));
    expect((await tenant(T)).assinaturaEstado).toBe('ativa');
  });

  it('Essencial que não cabe: 31 ativos na confirmação → ativa no Consultório e o Essencial agendado para a renovação (Decisão 15)', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', estadoEm: em('2027-01-25') });
    for (let i = 0; i < 31; i++) await novoPaciente(app.db, T.ctx);
    const c = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-02-13' });
    m.sim.pagar(c.asaasId, '2027-02-10');
    expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), em('2027-02-10'), caixa())).toBe('pago');
    const t = await tenant(T);
    expect([t.assinaturaEstado, t.plano, t.assinaturaPlanoProximo, t.assinaturaPeriodoFim]).toEqual(['ativa', 'consultorio', 'essencial', '2027-03-10']);
  });

  it('diferença paga: o plano novo, o período igual e um job asaas-assinatura-valor no mensal em cartão', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'ativa', plano: 'essencial', periodoInicio: '2027-01-31', periodoFim: '2027-02-28', ciclo: 'mensal', forma: 'cartao', assinaturaId: 'sub_qualquer' });
    const a = await m.asaas.criarCobranca({ clienteId: T.clienteId, forma: 'CREDIT_CARD', valorCentavos: 2000, vencimento: '2027-02-17', descricao: 'NutriDeby', referencia: randomUUID(), parcelas: 1 });
    const id = await linhaDeCobranca(T, { tipo: 'diferenca', plano: 'consultorio', forma: 'cartao', valor: 2000, vencimento: '2027-02-17', asaasId: a.id });
    m.sim.pagar(a.id, '2027-02-14');
    const cx = caixa();
    expect(await aplicar(T, await m.asaas.lerCobranca(a.id), em('2027-02-14'), cx)).toBe('pago');
    const t = await tenant(T);
    expect([t.plano, t.assinaturaPeriodoInicio, t.assinaturaPeriodoFim, t.assinaturaEstado]).toEqual(['consultorio', '2027-01-31', '2027-02-28', 'ativa']);
    expect(cx.jobs).toEqual([
      { fila: 'asaas-assinatura-valor', dados: { tenantId: T.tenantId } },
      { fila: 'asaas-nota', dados: { tenantId: T.tenantId, cobrancaId: id } },
    ]);
  });

  it('(revisão final) a subida paga desfaz a descida agendada: Consultório → Essencial agendado, diferença da Clínica paga → plano_proximo nulo', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'ativa', plano: 'consultorio', periodoInicio: '2027-01-31', periodoFim: '2027-02-28', ciclo: 'mensal', forma: 'pix', planoProximo: 'essencial' });
    const dif = await cobrancaPix(m, T, { tipo: 'diferenca', plano: 'completo', valor: 2000, vencimento: '2027-02-17' });
    m.sim.pagar(dif.asaasId, '2027-02-14');
    expect(await aplicar(T, await m.asaas.lerCobranca(dif.asaasId), em('2027-02-14'), caixa())).toBe('pago');
    expect(await tenant(T)).toMatchObject({ plano: 'completo', assinaturaPlanoProximo: null, assinaturaPeriodoFim: '2027-02-28' });
  });

  it('(Task 11) mensal em cartão: com a diferença paga, a cobrança aberta da assinatura passa ao plano e ao valor novos, e o débito dela no vencimento mantém o plano novo', async () => {
    const m = mundo();
    m.sim.avancarDia('2027-01-20');
    const T = await conta(m, { estado: 'ativa', plano: 'consultorio', periodoInicio: '2027-01-15', periodoFim: '2027-02-15', ciclo: 'mensal', forma: 'cartao' });
    const sub = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 8990, proximoVencimento: '2027-02-15', descricao: 'NutriDeby', referencia: randomUUID() });
    await dono.update(tenants).set({ asaasAssinaturaId: sub.id }).where(eq(tenants.id, T.tenantId));
    const [fev] = await m.asaas.cobrancasDaAssinatura(sub.id);
    const cx = caixa();
    expect(await aplicar(T, fev, em('2027-01-20'), cx)).toBe('mudou'); // a de 15/02 nasce `agendada`, no Consultório
    const dif = await m.asaas.criarCobranca({ clienteId: T.clienteId, forma: 'PIX', valorCentavos: 2580, vencimento: '2027-02-02', descricao: 'NutriDeby', referencia: randomUUID(), parcelas: 1 });
    await linhaDeCobranca(T, { tipo: 'diferenca', plano: 'completo', valor: 2580, vencimento: '2027-02-02', asaasId: dif.id });
    m.sim.pagar(dif.id, '2027-01-30');
    expect(await aplicar(T, await m.asaas.lerCobranca(dif.id), em('2027-01-30'), cx)).toBe('pago');
    expect((await cobrancasDe(T)).find((l) => l.asaasId === fev.id)).toMatchObject({ status: 'agendada', plano: 'completo', valorCentavos: 13990 });
    // o job asaas-assinatura-valor leva o valor novo ao Asaas (updatePendingPayments); o cartão é debitado no vencimento
    await m.asaas.atualizarAssinatura(sub.id, { valorCentavos: 13990 });
    m.sim.pagar(fev.id, '2027-02-15');
    expect(await aplicar(T, await m.asaas.lerCobranca(fev.id), em('2027-02-15'), cx)).toBe('pago');
    expect(await tenant(T)).toMatchObject({ plano: 'completo', assinaturaPeriodoFim: '2027-03-15' });
  });

  it('estorno do período: estornada, renovação cancelada, fim = hoje, cobranca_estornada e a assinatura do Asaas a apagar; o motor do dia seguinte (bloqueio liberado) leva a so_exportar', async () => {
    const m = mundo();
    m.sim.avancarDia('2027-02-10');
    const T = await conta(m, { estado: 'teste', estadoEm: em('2027-01-25') });
    const sub = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 4990, proximoVencimento: '2027-02-10', descricao: 'NutriDeby', referencia: randomUUID() });
    await dono.update(tenants).set({ asaasAssinaturaId: sub.id }).where(eq(tenants.id, T.tenantId));
    const [primeira] = await m.asaas.cobrancasDaAssinatura(sub.id);
    const id = await linhaDeCobranca(T, { forma: 'cartao', valor: 4990, vencimento: primeira.vencimento, asaasId: primeira.id, assinaturaId: sub.id });
    m.sim.pagar(primeira.id, '2027-02-10');
    expect(await aplicar(T, await m.asaas.lerCobranca(primeira.id), em('2027-02-10'), caixa())).toBe('pago');

    m.sim.estornar(primeira.id, '2027-02-12');
    const cx = caixa();
    expect(await aplicar(T, await m.asaas.lerCobranca(primeira.id), em('2027-02-12'), cx)).toBe('mudou');
    const l = await cobranca(id);
    expect(l.status).toBe('estornada');
    expect(l.estornadoEm?.getTime()).toBe(em('2027-02-12').getTime());
    const t = await tenant(T);
    expect(t.assinaturaRenovacaoCanceladaEm?.getTime()).toBe(em('2027-02-12').getTime());
    expect([t.assinaturaEstado, t.assinaturaPeriodoFim]).toEqual(['ativa', '2027-02-12']);
    expect(cx.emails).toEqual([{ tipo: 'cobranca_estornada', para: T.email, consultorio: T.nome, valor: 'R$ 49,90' }]);
    expect(cx.jobs).toEqual([{ fila: 'asaas-assinatura-cancelar', dados: { tenantId: T.tenantId, assinaturaId: sub.id } }]);

    await dono.execute(sql`update cobranca_config set ligada_em = ${em('2027-01-01').toISOString()}, bloqueio_ligado = true`);
    await motor(new Date('2027-02-13T11:00:00Z'));
    expect((await tenant(T)).assinaturaEstado).toBe('so_exportar');
  });

  it('(rev. 3) o estorno da duplicidade e o de uma `periodo` mais antiga não mudam a assinatura (só registram, para o resumo)', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', estadoEm: em('2027-01-01') });
    // a antiga (jan) e a atual (fev), pagas nessa ordem; e uma duplicidade (cancelada paga com a conta ativa)
    const antiga = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-01-13' });
    m.sim.pagar(antiga.asaasId, '2027-01-10');
    expect(await aplicar(T, await m.asaas.lerCobranca(antiga.asaasId), em('2027-01-10'), caixa())).toBe('pago');
    const atual = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-02-10' });
    m.sim.pagar(atual.asaasId, '2027-02-08');
    expect(await aplicar(T, await m.asaas.lerCobranca(atual.asaasId), em('2027-02-08'), caixa())).toBe('pago');
    const dup = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-02-10', status: 'cancelada' });
    m.sim.pagar(dup.asaasId, '2027-02-09');
    expect(await aplicar(T, await m.asaas.lerCobranca(dup.asaasId), em('2027-02-09'), caixa())).toBe('duplicidade');
    const antes = await tenant(T);
    expect([antes.assinaturaEstado, antes.assinaturaPeriodoFim]).toEqual(['ativa', '2027-03-10']);

    for (const c of [dup, antiga]) {
      m.sim.estornar(c.asaasId, '2027-02-15');
      const cx = caixa();
      expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), em('2027-02-15'), cx)).toBe('mudou');
      const l = await cobranca(c.id);
      expect([l.status, l.estornadoEm?.getTime()]).toEqual(['estornada', em('2027-02-15').getTime()]);
      expect(cx.jobs).toEqual([]);
    }
    const depois = await tenant(T);
    expect([depois.assinaturaEstado, depois.assinaturaPeriodoFim, depois.assinaturaRenovacaoCanceladaEm]).toEqual(['ativa', '2027-03-10', null]);
  });

  it('chargeback → desconhecida, nada muda', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'ativa', plano: 'essencial', periodoInicio: '2027-02-10', periodoFim: '2027-03-10', ciclo: 'mensal', forma: 'cartao' });
    const a = await m.asaas.criarCobranca({ clienteId: T.clienteId, forma: 'CREDIT_CARD', valorCentavos: 4990, vencimento: '2027-03-10', descricao: 'NutriDeby', referencia: randomUUID(), parcelas: 1 });
    const id = await linhaDeCobranca(T, { forma: 'cartao', valor: 4990, vencimento: '2027-03-10', asaasId: a.id, status: 'paga' });
    const antes = await tenant(T);
    const cx = caixa();
    expect(await aplicar(T, { ...(await m.asaas.lerCobranca(a.id)), status: 'CHARGEBACK_REQUESTED' }, em('2027-03-05'), cx)).toBe('desconhecida');
    expect((await cobranca(id)).status).toBe('paga');
    expect(await tenant(T)).toEqual(antes);
    expect([cx.emails, cx.jobs]).toEqual([[], []]);
  });

  it('pausada paga → continua pausada, com o período estendido', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'pausada', plano: 'essencial', periodoInicio: '2027-02-10', periodoFim: '2027-03-10', ciclo: 'mensal', forma: 'pix', pausaDe: 'ativa', pausaDias: 5 });
    const c = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-03-10' });
    m.sim.pagar(c.asaasId, '2027-03-01');
    expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), em('2027-03-01'), caixa())).toBe('pago');
    const t = await tenant(T);
    expect([t.assinaturaEstado, t.assinaturaPeriodoFim, t.assinaturaPausaDe, t.assinaturaPausaDias]).toEqual(['pausada', '2027-04-10', 'ativa', 0]);
  });

  it('(rev. 4) pausada em atraso paga → retomar → ativa com o período pago, e o motor do dia seguinte não a leva a em_atraso', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'pausada', plano: 'essencial', periodoInicio: '2027-01-10', periodoFim: '2027-02-10', ciclo: 'mensal', forma: 'pix', pausaDe: 'em_atraso', pausaDias: 3 });
    const c = await cobrancaPix(m, T, { valor: 4990, vencimento: '2027-02-10', status: 'vencida' });
    m.sim.pagar(c.asaasId, '2027-03-01');
    expect(await aplicar(T, await m.asaas.lerCobranca(c.asaasId), em('2027-03-01'), caixa())).toBe('pago');
    const pago = await tenant(T);
    expect([pago.assinaturaEstado, pago.assinaturaPausaDe, pago.assinaturaPausaDias, pago.assinaturaPeriodoFim]).toEqual(['pausada', 'ativa', 0, '2027-04-01']);
    expect(await retomarCiclo(app.db, { adminUserId: randomUUID(), tenantId: T.tenantId, agora: em('2027-03-01') })).toEqual({ ok: true });
    const retomada = await tenant(T);
    expect([retomada.assinaturaEstado, retomada.assinaturaPeriodoFim]).toEqual(['ativa', '2027-04-01']);
    await ligarCobranca({ bloqueio: true });
    await motor(new Date('2027-03-02T11:00:00Z'));
    expect((await tenant(T)).assinaturaEstado).toBe('ativa');
  });

  it('(rev. 1) duas da assinatura abertas: a de 10/03 (criada 40 dias antes) fica `agendada` sem 23505; paga a de 10/02, ela vira `pendente` relida em 28/02', async () => {
    const m = mundo();
    m.sim.avancarDia('2027-01-31');
    const T = await conta(m, { estado: 'ativa', plano: 'essencial', periodoInicio: '2027-01-10', periodoFim: '2027-02-10', ciclo: 'mensal', forma: 'cartao' });
    const sub = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 4990, proximoVencimento: '2027-02-10', descricao: 'NutriDeby', referencia: randomUUID() });
    await dono.update(tenants).set({ asaasAssinaturaId: sub.id }).where(eq(tenants.id, T.tenantId));
    m.sim.avancarDia('2027-02-01');
    const [fev, mar] = await m.asaas.cobrancasDaAssinatura(sub.id);
    expect([fev.vencimento, mar.vencimento]).toEqual(['2027-02-10', '2027-03-10']);
    const idFev = await linhaDeCobranca(T, { forma: 'cartao', valor: 4990, vencimento: fev.vencimento, asaasId: fev.id, assinaturaId: sub.id, status: 'pendente' });

    const cx = caixa();
    expect(await aplicar(T, mar, em('2027-02-01'), cx)).toBe('mudou');
    const linhas = await cobrancasDe(T);
    const linhaMar = linhas.find((l) => l.asaasId === mar.id)!;
    expect(linhaMar).toMatchObject({ status: 'agendada', tipo: 'periodo', plano: 'essencial', ciclo: 'mensal', forma: 'cartao', vencimento: '2027-03-10', asaasAssinaturaId: sub.id, duplicidade: false, solicitadoPor: null });

    m.sim.pagar(fev.id, '2027-02-10');
    expect(await aplicar(T, await m.asaas.lerCobranca(fev.id), em('2027-02-10'), cx)).toBe('pago');
    expect((await tenant(T)).assinaturaPeriodoFim).toBe('2027-03-10');
    expect((await cobranca(idFev)).status).toBe('paga');
    expect(await aplicar(T, await m.asaas.lerCobranca(mar.id), em('2027-02-28'), cx)).toBe('mudou');
    expect((await cobranca(linhaMar.id)).status).toBe('pendente');
  });

  it('(rev. 2) cobrança de uma assinatura que não é a gravada → linha `duplicidade`, período intacto e a antiga a apagar', async () => {
    const m = mundo();
    m.sim.avancarDia('2027-02-01');
    const T = await conta(m, { estado: 'ativa', plano: 'essencial', periodoInicio: '2027-02-01', periodoFim: '2027-03-01', ciclo: 'mensal', forma: 'cartao' });
    const antiga = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 4990, proximoVencimento: '2027-02-05', descricao: 'NutriDeby', referencia: randomUUID() });
    const nova = await m.asaas.criarAssinatura({ clienteId: T.clienteId, valorCentavos: 4990, proximoVencimento: '2027-03-01', descricao: 'NutriDeby', referencia: randomUUID() });
    await dono.update(tenants).set({ asaasAssinaturaId: nova.id }).where(eq(tenants.id, T.tenantId));
    const [daAntiga] = await m.asaas.cobrancasDaAssinatura(antiga.id);
    m.sim.pagar(daAntiga.id, '2027-02-05');
    const cx = caixa();
    expect(await aplicar(T, await m.asaas.lerCobranca(daAntiga.id), em('2027-02-05'), cx)).toBe('duplicidade');
    const [l] = (await cobrancasDe(T)).filter((x) => x.asaasId === daAntiga.id);
    expect(l).toMatchObject({ status: 'paga', duplicidade: true, asaasAssinaturaId: antiga.id });
    const t = await tenant(T);
    expect([t.assinaturaPeriodoFim, t.asaasAssinaturaId]).toEqual(['2027-03-01', nova.id]);
    expect(cx.jobs).toContainEqual({ fila: 'asaas-assinatura-cancelar', dados: { tenantId: T.tenantId, assinaturaId: antiga.id } });
    expect(cx.emails).toEqual([]);
  });

  it('(rev. 9) anual em 3x: as três parcelas estendem o período uma vez sem sobrescrever o asaas_id; uma parcela estornada só registra; as três estornadas → estornada', async () => {
    const m = mundo();
    const T = await conta(m, { estado: 'teste', estadoEm: em('2027-01-25') });
    const p1 = await m.asaas.criarCobranca({ clienteId: T.clienteId, forma: 'CREDIT_CARD', valorCentavos: 89900, vencimento: '2027-02-13', descricao: 'NutriDeby', referencia: randomUUID(), parcelas: 3 });
    const id = await linhaDeCobranca(T, { plano: 'consultorio', ciclo: 'anual', forma: 'cartao', parcelas: 3, valor: 89900, vencimento: '2027-02-13', asaasId: p1.id, parcelamentoId: p1.parcelamentoId });
    m.sim.pagar(p1.id, '2027-02-10');
    const parcelas = await m.asaas.cobrancasDoParcelamento(p1.parcelamentoId!);
    expect(parcelas).toHaveLength(3);
    const cx = caixa();
    const resultados = [];
    for (const p of parcelas) resultados.push(await aplicar(T, p, em('2027-02-10'), cx));
    expect(resultados).toEqual(['pago', 'sem_mudanca', 'sem_mudanca']);
    let t = await tenant(T);
    expect([t.assinaturaEstado, t.plano, t.assinaturaCiclo, t.assinaturaPeriodoFim]).toEqual(['ativa', 'consultorio', 'anual', '2028-02-10']);
    expect((await cobranca(id)).asaasId).toBe(p1.id);
    expect(await cobrancasDe(T)).toHaveLength(1);

    m.sim.estornar(parcelas[1].id, '2027-02-20');
    const depois1 = await m.asaas.cobrancasDoParcelamento(p1.parcelamentoId!);
    expect(await aplicar(T, depois1[1], em('2027-02-20'), cx, { parcelas: depois1 })).toBe('mudou');
    const parcial = await cobranca(id);
    expect([parcial.status, parcial.estornadoEm?.getTime()]).toEqual(['paga', em('2027-02-20').getTime()]);
    expect((await tenant(T)).assinaturaPeriodoFim).toBe('2028-02-10');

    m.sim.estornar(parcelas[0].id, '2027-02-21');
    m.sim.estornar(parcelas[2].id, '2027-02-21');
    const todas = await m.asaas.cobrancasDoParcelamento(p1.parcelamentoId!);
    expect(await aplicar(T, todas[0], em('2027-02-21'), cx, { parcelas: todas })).toBe('mudou');
    expect((await cobranca(id)).status).toBe('estornada');
    t = await tenant(T);
    expect(t.assinaturaPeriodoFim).toBe('2027-02-21');
    expect(t.assinaturaRenovacaoCanceladaEm).not.toBeNull();
  });
});
