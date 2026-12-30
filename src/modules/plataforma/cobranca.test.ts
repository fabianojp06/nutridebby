import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoTenant } from '../../../test/pacientes';
import type { Db } from '@/db/client';
import * as schema from '@/db/schema';
import { adminActions, cobrancaConfig, tenants } from '@/db/schema';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { ligarCobranca, PAGAMENTO_DISPONIVEL, previaDaLigacao } from './cobranca';
import { reativarConta, suspenderConta } from './suspensao';

// O clone não tem as tabelas do pg-boss (o produtor as cria no banco compartilhado): a suspensão e a reativação enfileiram
// o job da agenda pela transação (`fromDrizzle(tx)`), então aqui a fila só confirma o envio. O assunto é a assinatura.
vi.mock('@/jobs/boss', () => ({ getBoss: async () => ({ send: async () => randomUUID() }), stopBoss: async () => undefined }));

// A ligação varre TODAS as contas e grava a chave global da cobrança: um banco clonado só para este arquivo (test/ddl.ts,
// molde do motor.test.ts), para não pôr em teste as contas dos outros arquivos que rodam em paralelo.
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
// Cada teste começa com a cobrança desligada e nenhuma conta elegível nem isenta pela admin (as das fixtures e dos testes
// anteriores ficam isentas, sem DPA e sem a marca).
beforeEach(async () => {
  await dono.execute(sql`update cobranca_config set ligada_em = null, ligada_por = null`);
  await dono.execute(
    sql`update tenants set assinatura_estado = 'isenta', plano = null, assinatura_pausa_de = null, assinatura_pausa_dias = null, assinatura_isenta_pela_admin = false, dpa_aceito_em = null, status = 'ativa'`,
  );
});

// 23:30 de 09/03 em Brasília (02:30 UTC do dia 10): o dia do início do teste é o 09/03 (Review Focus 1)
const AGORA = new Date('2027-03-10T02:30:00Z');
const COM_PAGAMENTO = { pagamentoDisponivel: true };
const admin = randomUUID();

type Conta = { id: string; nome: string };
async function conta(c: { dpa?: boolean; status?: 'ativa' | 'suspensa'; isentaPelaAdmin?: boolean } = {}): Promise<Conta> {
  const nome = `Consultório ${randomUUID().slice(0, 6)}`;
  const T = await novoTenant(app.db, nome);
  await dono
    .update(tenants)
    .set({ dpaAceitoEm: c.dpa === false ? null : new Date('2027-01-05T12:00:00Z'), status: c.status ?? 'ativa', assinaturaIsentaPelaAdmin: c.isentaPelaAdmin ?? false })
    .where(eq(tenants.id, T.tenantId));
  return { id: T.tenantId, nome };
}
const linha = async (id: string) => (await dono.select().from(tenants).where(eq(tenants.id, id)))[0];
const config = async () => (await dono.select().from(cobrancaConfig))[0];
const ligacoes = async () => (await dono.select().from(adminActions).where(eq(adminActions.acao, 'ligar_cobranca'))).length;

async function cenario() {
  const elegivel = await conta();
  const debby = await conta({ isentaPelaAdmin: true });
  const semDpa = await conta({ dpa: false });
  const suspensa = await conta({ status: 'suspensa' });
  return { elegivel, debby, semDpa, suspensa };
}

describe('PAGAMENTO_DISPONIVEL (rev.)', () => {
  it('nesta entrega o pagamento ainda não está disponível', () => {
    expect(PAGAMENTO_DISPONIVEL).toBe(false);
  });
});

describe('previaDaLigacao (E2-08)', () => {
  it('separa quem entra em teste, as isentas pela admin, as sem convite aceito e as suspensas', async () => {
    const c = await cenario();
    const p = await previaDaLigacao(app.db);
    expect(p.entramEmTeste).toEqual([c.elegivel]);
    expect(p.isentasPelaAdmin).toEqual([c.debby]);
    expect(p.semConviteAceito).toEqual(expect.arrayContaining([c.semDpa]));
    expect(p.semConviteAceito.map((x) => x.id)).not.toContain(c.elegivel.id);
    expect(p.suspensas).toEqual([c.suspensa]);
  });
});

describe('ligarCobranca (E2-08)', () => {
  it('liga: as elegíveis vão a `teste` com a data da ligação; a isenta pela admin, a sem DPA e a suspensa ficam isentas', async () => {
    const c = await cenario();
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO)).toEqual({ ok: true, emTeste: 1 });
    const t = await linha(c.elegivel.id);
    expect([t.assinaturaEstado, t.assinaturaEstadoEm.toISOString(), t.assinaturaCicloRef]).toEqual(['teste', AGORA.toISOString(), '2027-03-09']);
    for (const x of [c.debby, c.semDpa, c.suspensa]) expect((await linha(x.id)).assinaturaEstado).toBe('isenta');
    const cfg = await config();
    expect([cfg.ligadaEm?.toISOString(), cfg.ligadaPor, cfg.bloqueioLigado]).toEqual([AGORA.toISOString(), admin, false]);
    const [acao] = await dono.select().from(adminActions).where(eq(adminActions.acao, 'ligar_cobranca')).orderBy(sql`criado_em desc`).limit(1);
    expect(acao).toMatchObject({ adminUserId: admin, origem: 'admin', alvoTenantId: null });
  });

  it('a segunda ligação dá erro com a data da primeira e não muda nada', async () => {
    await cenario();
    await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO);
    const nova = await conta();
    const antes = await ligacoes();
    const r = await ligarCobranca(app.db, { adminUserId: randomUUID(), agora: new Date('2027-03-20T12:00:00Z') }, COM_PAGAMENTO);
    expect(r).toEqual({ erro: 'A cobrança já está ligada desde 09/03/2027.' });
    expect((await linha(nova.id)).assinaturaEstado).toBe('isenta');
    expect((await config()).ligadaEm?.toISOString()).toBe(AGORA.toISOString());
    expect(await ligacoes()).toBe(antes);
  });

  it('(rev.) sem o pagamento disponível: erro e nada muda', async () => {
    const c = await cenario();
    const antes = await ligacoes();
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, { pagamentoDisponivel: false })).toEqual({
      erro: 'A cobrança só pode ser ligada quando o pagamento pelo NutriDeby estiver disponível.',
    });
    // o padrão é a constante (falsa nesta entrega)
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA })).toEqual({ erro: 'A cobrança só pode ser ligada quando o pagamento pelo NutriDeby estiver disponível.' });
    expect((await linha(c.elegivel.id)).assinaturaEstado).toBe('isenta');
    expect((await config()).ligadaEm).toBeNull();
    expect(await ligacoes()).toBe(antes);
  });

  it('(rev.) sem nenhuma conta isenta pela admin: erro e nada muda', async () => {
    const elegivel = await conta();
    const antes = await ligacoes();
    expect(await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO)).toEqual({ erro: 'Marque antes como Isenta as contas que não serão cobradas.' });
    expect((await linha(elegivel.id)).assinaturaEstado).toBe('isenta');
    expect((await config()).ligadaEm).toBeNull();
    expect(await ligacoes()).toBe(antes);
  });
});

describe('reativarConta com a cobrança ligada (rev.)', () => {
  it('a suspensa no dia da ligação fica isenta e vai a `teste` na reativação', async () => {
    const c = await cenario();
    await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO);
    expect((await linha(c.suspensa.id)).assinaturaEstado).toBe('isenta');
    await reativarConta(c.suspensa.id, admin, app.db);
    const t = await linha(c.suspensa.id);
    expect([t.status, t.assinaturaEstado, t.assinaturaCicloRef]).toEqual(['ativa', 'teste', hojeNoFuso('America/Sao_Paulo')]);
    expect(Date.now() - t.assinaturaEstadoEm.getTime()).toBeLessThan(60_000);
  });

  it('reativar a isenta pela admin, ou sem a cobrança ligada, mantém isenta', async () => {
    const debby = await conta({ isentaPelaAdmin: true, status: 'suspensa' });
    const semLigacao = await conta({ status: 'suspensa' });
    await reativarConta(semLigacao.id, admin, app.db);
    expect((await linha(semLigacao.id)).assinaturaEstado).toBe('isenta');
    await ligarCobranca(app.db, { adminUserId: admin, agora: AGORA }, COM_PAGAMENTO);
    await reativarConta(debby.id, admin, app.db);
    expect((await linha(debby.id)).assinaturaEstado).toBe('isenta');
    // a suspensão de novo não muda a assinatura
    await suspenderConta(debby.id, admin, app.db);
    expect((await linha(debby.id)).assinaturaEstado).toBe('isenta');
  });
});
