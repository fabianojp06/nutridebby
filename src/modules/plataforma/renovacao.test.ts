import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { criarSimuladorAsaas } from '../../../test/asaas-simulador';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { cobrancas, equipeMembros, tenants, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { criarClienteAsaas } from '@/modules/cobranca/asaas/cliente';
import { iniciarPagamento } from '@/modules/cobranca/pagamento';
import { MSG_COBRANCA as M } from '@/modules/cobranca/textos';
import { agendarNaRenovacao, aplicarPlanoSemCobranca, desfazerAgendamento } from './renovacao';

// Planos e Cobrança, Entrega 3 (E3-05, Task 7): o que a troca grava em `tenants` no contexto vazio — o agendamento para a
// renovação (descer, ciclo e forma; Decisões 13 e 14, §8, rev. 8) e a subida sem cobrança (Decisão 12).
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

const AGORA = new Date('2027-02-14T15:00:00Z');

async function contaAtiva(c: { plano: string; ativos?: number; recepcao?: boolean; forma?: string; ciclo?: string }): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db, `Consultório ${randomUUID().slice(0, 6)}`);
  await app.db
    .update(tenants)
    .set({
      assinaturaEstado: 'ativa',
      assinaturaEstadoEm: new Date('2027-01-31T15:00:00Z'),
      assinaturaCicloRef: '2027-01-31',
      plano: c.plano,
      assinaturaPeriodoInicio: '2027-01-31',
      assinaturaPeriodoFim: '2027-02-28',
      assinaturaCiclo: c.ciclo ?? 'mensal',
      assinaturaForma: c.forma ?? 'pix',
    })
    .where(eq(tenants.id, T.tenantId));
  for (let i = 0; i < (c.ativos ?? 0); i++) await novoPaciente(app.db, T.ctx);
  if (c.recepcao) {
    const rid = randomUUID();
    await app.db.insert(user).values({ id: rid, name: 'Recepção', email: `rec-${rid.slice(0, 8)}@teste.dev`, appRole: 'recepcao', tenantId: T.tenantId });
    await withTenant(T.ctx, (tx) => tx.insert(equipeMembros).values({ tenantId: T.tenantId, userId: rid, papel: 'recepcao', convidadaPor: T.nutriId }), app.db);
  }
  return T;
}
const contaNoBanco = async (T: TenantDeTeste) => (await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId)))[0];
const agendar = (T: TenantDeTeste, i: { plano?: 'essencial' | 'consultorio' | 'completo'; ciclo?: 'mensal' | 'anual'; forma?: 'cartao' | 'pix' | 'boleto' }) =>
  agendarNaRenovacao(app.db, { tenantId: T.tenantId, userId: T.nutriId, agora: AGORA, ...i }, { ambiente: 'sandbox' });

describe('agendarNaRenovacao: descer de plano (§8, Decisão 14)', () => {
  it('Essencial com 31 ativos: erro com "arquive 1" — a contagem sai da sessão `nutri`, não do contexto vazio (rev. 8)', async () => {
    const T = await contaAtiva({ plano: 'consultorio', ativos: 31 });
    const r = await agendar(T, { plano: 'essencial' });
    expect('erro' in r && r.erro).toContain('arquive 1 paciente');
    expect((await contaNoBanco(T)).assinaturaPlanoProximo).toBeNull();
  });

  it('com 30 ativos: agenda o Essencial; a cobrança da renovação sai a 4990', async () => {
    const T = await contaAtiva({ plano: 'consultorio', ativos: 30 });
    expect(await agendar(T, { plano: 'essencial' })).toEqual({ ok: true });
    expect(await contaNoBanco(T)).toMatchObject({ plano: 'consultorio', assinaturaPlanoProximo: 'essencial', assinaturaCicloProximo: null, assinaturaFormaProxima: null });

    // A renovação (Task 6, trilha A) não está neste branch: o caminho da renovação da Task 5 (em atraso, sem cobrança
    // aberta) lê o mesmo agendamento e cobra o Essencial.
    const sim = criarSimuladorAsaas();
    sim.avancarDia('2027-03-01');
    const asaas = criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: { info: () => undefined, warn: () => undefined, error: () => undefined } });
    const cliente = await asaas.criarCliente({ nome: 'Pagadora', cpfCnpj: '52998224725', email: 'p@nutridebby.test', referencia: T.tenantId });
    await app.db.update(tenants).set({ assinaturaEstado: 'em_atraso', asaasAmbiente: 'sandbox', asaasClienteId: cliente.id }).where(eq(tenants.id, T.tenantId));
    const r = await iniciarPagamento(T.ctx, { plano: 'consultorio', ciclo: 'mensal', forma: 'pix', parcelas: 1 }, { db: app.db, asaas, ambiente: 'sandbox', agora: new Date('2027-03-01T15:00:00Z'), emProducao: false });
    expect(r).toMatchObject({ ok: true });
    const [l] = await withTenant(T.ctx, (tx) => tx.select().from(cobrancas).where(eq(cobrancas.tenantId, T.tenantId)), app.db);
    expect(l).toMatchObject({ tipo: 'periodo', plano: 'essencial', valorCentavos: 4990 });
  });

  it('sair do Completo com uma recepção ativa: erro com "desative a recepção"; os dois ajustes juntos', async () => {
    const T = await contaAtiva({ plano: 'completo', recepcao: true });
    let r = await agendar(T, { plano: 'consultorio' });
    expect('erro' in r && r.erro).toContain('desative a recepção');
    const U = await contaAtiva({ plano: 'completo', recepcao: true, ativos: 32 });
    r = await agendar(U, { plano: 'essencial' });
    expect('erro' in r && r.erro).toContain('arquive 2 paciente');
    expect('erro' in r && r.erro).toContain('desative a recepção');
    expect((await contaNoBanco(U)).assinaturaPlanoProximo).toBeNull();
  });

  it('subir não se agenda (vale com a diferença paga); o mesmo plano limpa o agendado; fora de `ativa` com período, erro', async () => {
    const T = await contaAtiva({ plano: 'consultorio' });
    expect(await agendar(T, { plano: 'completo' })).toEqual({ erro: M.escolhaInvalida });
    expect(await agendar(T, { plano: 'essencial' })).toEqual({ ok: true });
    expect(await agendar(T, { plano: 'consultorio' })).toEqual({ ok: true });
    expect((await contaNoBanco(T)).assinaturaPlanoProximo).toBeNull();
    expect(await agendar(T, {})).toEqual({ erro: M.escolhaInvalida });

    await app.db.update(tenants).set({ assinaturaEstado: 'em_atraso' }).where(eq(tenants.id, T.tenantId));
    expect(await agendar(T, { plano: 'essencial' })).toEqual({ erro: M.trocaSoNaAtiva });
  });

  it('Decisão 11: com uma cobrança aberta, nada se agenda', async () => {
    const T = await contaAtiva({ plano: 'consultorio' });
    await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) =>
        tx.insert(cobrancas).values({ tenantId: T.tenantId, ambiente: 'sandbox', tipo: 'periodo', plano: 'consultorio', ciclo: 'mensal', forma: 'pix', valorCentavos: 8990, vencimento: '2027-02-28', status: 'pendente', asaasId: `pay_${randomUUID().slice(0, 8)}` }),
      app.db,
    );
    const r = await agendar(T, { forma: 'boleto' });
    expect('erro' in r && r.erro).toMatch(/^Há uma cobrança em aberto de R\$ 89,90, com vencimento em 28\/02\/2027\./);
    expect((await contaNoBanco(T)).assinaturaFormaProxima).toBeNull();
  });
});

describe('agendarNaRenovacao: ciclo e forma (Decisão 13) e desfazerAgendamento', () => {
  it('grava o ciclo e a forma da renovação; o igual ao atual não agenda; desfazer zera os três', async () => {
    const T = await contaAtiva({ plano: 'consultorio', ciclo: 'mensal', forma: 'pix', ativos: 2 });
    expect(await agendar(T, { ciclo: 'anual', forma: 'pix' })).toEqual({ ok: true });
    expect(await contaNoBanco(T)).toMatchObject({ assinaturaCicloProximo: 'anual', assinaturaFormaProxima: null, assinaturaPlanoProximo: null });
    expect(await agendar(T, { plano: 'essencial', forma: 'boleto' })).toEqual({ ok: true });
    expect(await contaNoBanco(T)).toMatchObject({ assinaturaCicloProximo: 'anual', assinaturaFormaProxima: 'boleto', assinaturaPlanoProximo: 'essencial' });

    await desfazerAgendamento(app.db, { tenantId: T.tenantId, userId: T.nutriId });
    expect(await contaNoBanco(T)).toMatchObject({ assinaturaCicloProximo: null, assinaturaFormaProxima: null, assinaturaPlanoProximo: null, plano: 'consultorio', assinaturaCiclo: 'mensal', assinaturaForma: 'pix' });
  });
});

describe('aplicarPlanoSemCobranca (Decisão 12)', () => {
  it('troca o plano da conta ativa na hora, sem mexer no período; fora de `ativa`, nada muda', async () => {
    const T = await contaAtiva({ plano: 'essencial' });
    await aplicarPlanoSemCobranca(app.db, { tenantId: T.tenantId, plano: 'completo' }, { enfileirarJob: async () => undefined });
    expect(await contaNoBanco(T)).toMatchObject({ plano: 'completo', assinaturaPeriodoInicio: '2027-01-31', assinaturaPeriodoFim: '2027-02-28', assinaturaEstado: 'ativa' });

    const U = await contaAtiva({ plano: 'essencial' });
    await app.db.update(tenants).set({ assinaturaEstado: 'so_exportar' }).where(eq(tenants.id, U.tenantId));
    await aplicarPlanoSemCobranca(app.db, { tenantId: U.tenantId, plano: 'completo' }, { enfileirarJob: async () => undefined });
    expect((await contaNoBanco(U)).plano).toBe('essencial');
  });
});
