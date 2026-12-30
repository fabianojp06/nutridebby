import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { criarSimuladorAsaas } from '../../../test/asaas-simulador';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import type { Db } from '@/db/client';
import * as schema from '@/db/schema';
import { asaasEventos, cobrancas, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { criarClienteAsaas, ErroAsaas, type NotaAsaas } from './asaas/cliente';
import { processarEventoAsaas } from './eventos-job';
import { agendarNotaDaCobranca, aplicarEventoDaNota } from './nota-fiscal';

// Planos e Cobrança, Entrega 3 (Task 9): a nota fiscal de cada pagamento. A config fiscal é a linha global da cobrança, então
// o arquivo roda num banco clonado (como o teste da ligação): nenhum outro arquivo vê a config que ele liga e desliga.
const banco = bancoProprioParaDdl();
let app: { pool: import('pg').Pool; db: Db };
let dono: Db;
beforeAll(() => {
  app = makeDb(banco.appUrl);
  dono = drizzle({ client: banco.pool, schema }) as unknown as Db;
});
afterAll(async () => {
  await app.pool.end();
});

const calado = { info: () => undefined, warn: () => undefined, error: () => undefined };
const AGORA = new Date('2027-02-10T15:00:00Z');

const comConfig = () =>
  dono.execute(
    sql`update cobranca_config set nf_servico_id = 'srv_1', nf_servico_codigo = null, nf_servico_nome = 'Licenciamento de software', nf_aliquota_iss = 2.5, nf_descricao = 'Assinatura do NutriDeby, plano {plano}, {periodo}'`,
  );
const semConfig = () => dono.execute(sql`update cobranca_config set nf_servico_id = null, nf_servico_codigo = null, nf_servico_nome = null, nf_aliquota_iss = null, nf_descricao = null`);

async function mundo(c: { status?: 'paga' | 'pendente'; duplicidade?: boolean; plano?: 'essencial' | 'consultorio'; ciclo?: 'mensal' | 'anual' } = {}) {
  const sim = criarSimuladorAsaas();
  const asaas = criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: calado });
  const T = await novoTenant(app.db, `Consultório ${randomUUID().slice(0, 6)}`);
  const cliente = await asaas.criarCliente({ nome: 'Pagadora de Teste', cpfCnpj: '52998224725', email: 'pagadora@nutridebby.test', referencia: T.tenantId });
  await dono.update(tenants).set({ asaasAmbiente: 'sandbox', asaasClienteId: cliente.id }).where(eq(tenants.id, T.tenantId));
  const a = await asaas.criarCobranca({ clienteId: cliente.id, forma: 'PIX', valorCentavos: 8990, vencimento: '2027-02-13', descricao: 'NutriDeby', referencia: randomUUID(), parcelas: 1 });
  const status = c.status ?? 'paga';
  const [l] = await withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) =>
      tx
        .insert(cobrancas)
        .values({
          tenantId: T.tenantId, ambiente: 'sandbox', tipo: 'periodo', plano: c.plano ?? 'consultorio', ciclo: c.ciclo ?? 'mensal', forma: 'pix', valorCentavos: 8990,
          vencimento: '2027-02-13', status, asaasId: a.id, pagoEm: status === 'paga' ? AGORA : null, duplicidade: c.duplicidade ?? false,
        })
        .returning({ id: cobrancas.id }),
    app.db,
  );
  return { sim, asaas, T, clienteId: cliente.id, asaasId: a.id, cobrancaId: l.id };
}
const deps = (m: Awaited<ReturnType<typeof mundo>>) => ({ asaas: m.asaas, ambiente: 'sandbox' as const, agora: AGORA });
const linha = async (id: string) => (await dono.select().from(cobrancas).where(eq(cobrancas.id, id)))[0];

describe('agendarNotaDaCobranca', () => {
  beforeEach(comConfig);

  it('agenda a nota uma vez, com a descrição, o valor, o ISS e a data de hoje em Brasília, e grava o id e o status', async () => {
    const m = await mundo();
    expect(await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m))).toBe('agendada');
    const [nota] = m.sim.notas();
    expect(nota).toMatchObject({ payment: m.asaasId, value: 89.9, effectiveDate: '2027-02-10', serviceDescription: 'Assinatura do NutriDeby, plano Consultório, 13/02/2027 a 13/03/2027' });
    const l = await linha(m.cobrancaId);
    expect(l.notaStatus).toBe('agendada');
    expect(l.notaAsaasId).toBe(nota.id);
    const posts = m.sim.chamadas.filter((c) => c.metodo === 'POST' && c.caminho === '/invoices');
    expect((posts[0].corpo as { taxes: { iss: number }; municipalServiceId: string }).taxes.iss).toBe(2.5);
    expect((posts[0].corpo as { municipalServiceId: string }).municipalServiceId).toBe('srv_1');
  });

  it('o job rodando duas vezes (em sequência e ao mesmo tempo) agenda uma só nota', async () => {
    const m = await mundo();
    const dados = { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId };
    expect(await agendarNotaDaCobranca(app.db, dados, deps(m))).toBe('agendada');
    expect(await agendarNotaDaCobranca(app.db, dados, deps(m))).toBe('ja_existe');
    expect(m.sim.notas()).toHaveLength(1);

    const m2 = await mundo();
    const dados2 = { tenantId: m2.T.tenantId, cobrancaId: m2.cobrancaId };
    const rs = await Promise.all([agendarNotaDaCobranca(app.db, dados2, deps(m2)), agendarNotaDaCobranca(app.db, dados2, deps(m2))]);
    expect(rs.filter((r) => r === 'agendada')).toHaveLength(1);
    expect(m2.sim.notas()).toHaveLength(1);
  });

  it('a nota que já existe no Asaas (a gravação local se perdeu) é adotada sem criar outra', async () => {
    const m = await mundo();
    const nota = await m.asaas.agendarNota({ pagamentoId: m.asaasId, valorCentavos: 8990, descricao: 'x', data: '2027-02-10', servico: { id: 's', codigo: null, nome: 'n' }, aliquotaIss: 2 });
    expect(await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m))).toBe('ja_existe');
    expect(m.sim.notas()).toHaveLength(1);
    expect((await linha(m.cobrancaId)).notaAsaasId).toBe(nota.id);
  });

  it('sem a configuração fiscal: sem_config, nada vai ao Asaas e a cobrança segue sem nota_status', async () => {
    await semConfig();
    const m = await mundo();
    expect(await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m))).toBe('sem_config');
    expect(m.sim.chamadas.filter((c) => c.caminho === '/invoices')).toHaveLength(0);
    expect((await linha(m.cobrancaId)).notaStatus).toBeNull();
  });

  it('config incompleta (sem o código do serviço, ou sem a alíquota) também é sem_config', async () => {
    await dono.execute(sql`update cobranca_config set nf_servico_id = null, nf_servico_codigo = null`);
    const m = await mundo();
    expect(await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m))).toBe('sem_config');
    await comConfig();
    await dono.execute(sql`update cobranca_config set nf_aliquota_iss = null`);
    expect(await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m))).toBe('sem_config');
  });

  it('sem nf_descricao, usa o texto padrão', async () => {
    await dono.execute(sql`update cobranca_config set nf_descricao = null`);
    const m = await mundo({ plano: 'essencial', ciclo: 'anual' });
    await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m));
    expect(m.sim.notas()[0].serviceDescription).toBe('Assinatura do NutriDeby, plano Essencial, 13/02/2027 a 13/02/2028');
  });

  it('cobrança que não está paga, ou paga em duplicidade, ou de outro consultório: nao_paga e nada no Asaas', async () => {
    const pendente = await mundo({ status: 'pendente' });
    expect(await agendarNotaDaCobranca(app.db, { tenantId: pendente.T.tenantId, cobrancaId: pendente.cobrancaId }, deps(pendente))).toBe('nao_paga');
    const dup = await mundo({ duplicidade: true });
    expect(await agendarNotaDaCobranca(app.db, { tenantId: dup.T.tenantId, cobrancaId: dup.cobrancaId }, deps(dup))).toBe('nao_paga');
    const m = await mundo();
    const outro = await novoTenant(app.db, 'Outro');
    expect(await agendarNotaDaCobranca(app.db, { tenantId: outro.tenantId, cobrancaId: m.cobrancaId }, deps(m))).toBe('nao_paga');
    for (const x of [pendente, dup, m]) expect(x.sim.chamadas.filter((c) => c.caminho === '/invoices')).toHaveLength(0);
  });

  it('o Asaas recusa a nota: nota_status vira erro (vai ao resumo) e o job não repete; indisponível: o erro sobe para o pg-boss tentar de novo', async () => {
    const m = await mundo();
    const recusa = { ...m.asaas, agendarNota: async () => Promise.reject(new ErroAsaas('agendarNota', 'recusado', 400, ['invalid_municipalService'])) };
    expect(await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, { ...deps(m), asaas: recusa })).toBe('erro');
    expect((await linha(m.cobrancaId)).notaStatus).toBe('erro');
    const m2 = await mundo();
    const fora = { ...m2.asaas, agendarNota: async () => Promise.reject(new ErroAsaas('agendarNota', 'indisponivel', 503)) };
    await expect(agendarNotaDaCobranca(app.db, { tenantId: m2.T.tenantId, cobrancaId: m2.cobrancaId }, { ...deps(m2), asaas: fora })).rejects.toThrow();
    expect((await linha(m2.cobrancaId)).notaStatus).toBeNull();
    // a nova tentativa (depois da falha) agenda
    expect(await agendarNotaDaCobranca(app.db, { tenantId: m2.T.tenantId, cobrancaId: m2.cobrancaId }, deps(m2))).toBe('agendada');
  });

  it('um claim abandonado (o worker caiu depois de reservar) é retomado depois de 5 minutos, nunca antes', async () => {
    const m = await mundo();
    await dono.update(cobrancas).set({ notaStatus: 'agendada', updatedAt: new Date(AGORA.getTime() - 60_000) }).where(eq(cobrancas.id, m.cobrancaId));
    expect(await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m))).toBe('ja_existe');
    expect(m.sim.notas()).toHaveLength(0);
    await dono.update(cobrancas).set({ updatedAt: new Date(AGORA.getTime() - 6 * 60_000) }).where(eq(cobrancas.id, m.cobrancaId));
    expect(await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m))).toBe('agendada');
    expect(m.sim.notas()).toHaveLength(1);
  });
});

const nota = (id: string, status: string, pdfUrl: string | null = null): NotaAsaas => ({ id, status, pdfUrl, pagamentoId: null, clienteId: null });
const aplicar = (tenantId: string, n: NotaAsaas) => withTenant({ tenantId, role: 'worker' }, (tx) => aplicarEventoDaNota(tx, n), app.db);

describe('aplicarEventoDaNota', () => {
  beforeEach(comConfig);

  it('AUTHORIZED grava o link e a situação; ERROR marca erro; CANCELED cancela e tira o link', async () => {
    const m = await mundo();
    await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m));
    const id = (await linha(m.cobrancaId)).notaAsaasId!;
    await aplicar(m.T.tenantId, nota(id, 'AUTHORIZED', 'https://asaas.simulador.test/n/1.pdf'));
    expect(await linha(m.cobrancaId)).toMatchObject({ notaStatus: 'autorizada', notaUrl: 'https://asaas.simulador.test/n/1.pdf' });
    await aplicar(m.T.tenantId, nota(id, 'CANCELED'));
    expect(await linha(m.cobrancaId)).toMatchObject({ notaStatus: 'cancelada', notaUrl: null });

    const e = await mundo();
    await agendarNotaDaCobranca(app.db, { tenantId: e.T.tenantId, cobrancaId: e.cobrancaId }, deps(e));
    await aplicar(e.T.tenantId, nota((await linha(e.cobrancaId)).notaAsaasId!, 'ERROR'));
    expect((await linha(e.cobrancaId)).notaStatus).toBe('erro');
  });

  it('fora de ordem: um ERROR ou SCHEDULED atrasado não derruba a nota já autorizada; status desconhecido não muda nada', async () => {
    const m = await mundo();
    await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m));
    const id = (await linha(m.cobrancaId)).notaAsaasId!;
    await aplicar(m.T.tenantId, nota(id, 'AUTHORIZED', 'https://asaas.simulador.test/n/2.pdf'));
    await aplicar(m.T.tenantId, nota(id, 'ERROR'));
    await aplicar(m.T.tenantId, nota(id, 'SCHEDULED'));
    await aplicar(m.T.tenantId, nota(id, 'CANCELLATION_DENIED'));
    expect(await linha(m.cobrancaId)).toMatchObject({ notaStatus: 'autorizada', notaUrl: 'https://asaas.simulador.test/n/2.pdf' });
  });

  it('a nota de outro consultório não toca a cobrança (RLS)', async () => {
    const m = await mundo();
    await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m));
    const id = (await linha(m.cobrancaId)).notaAsaasId!;
    const outro = await novoTenant(app.db, 'Outro');
    await aplicar(outro.tenantId, nota(id, 'AUTHORIZED', 'https://asaas.simulador.test/n/3.pdf'));
    expect((await linha(m.cobrancaId)).notaStatus).toBe('agendada');
  });
});

describe('o ramo INVOICE_* do job do evento', () => {
  beforeEach(comConfig);
  const evento = async (tipo: string, recursoId: string | null, clienteId: string | null) => {
    const id = `evt_${randomUUID()}`;
    await app.db.insert(asaasEventos).values({ id, evento: tipo, recursoId, clienteId });
    return id;
  };

  it('relê a nota no Asaas e aplica: INVOICE_AUTHORIZED grava o link; INVOICE_ERROR marca erro', async () => {
    const m = await mundo();
    await agendarNotaDaCobranca(app.db, { tenantId: m.T.tenantId, cobrancaId: m.cobrancaId }, deps(m));
    const id = (await linha(m.cobrancaId)).notaAsaasId!;
    // o Asaas "responde" a nota com o status que a prefeitura deu
    const lerComo = (status: string, pdfUrl: string | null) => ({ ...m.asaas, notasDoPagamento: async () => [nota(id, status, pdfUrl)] });
    const ev1 = await evento('INVOICE_AUTHORIZED', id, m.clienteId);
    const r1 = await processarEventoAsaas({ eventoId: ev1 }, { db: app.db, asaas: lerComo('AUTHORIZED', 'https://asaas.simulador.test/n/9.pdf'), ambiente: 'sandbox', agora: AGORA });
    expect(r1).toBe('aplicado');
    expect(await linha(m.cobrancaId)).toMatchObject({ notaStatus: 'autorizada', notaUrl: 'https://asaas.simulador.test/n/9.pdf' });
    // o mesmo evento outra vez não reaplica
    expect(await processarEventoAsaas({ eventoId: ev1 }, { db: app.db, asaas: lerComo('AUTHORIZED', null), ambiente: 'sandbox', agora: AGORA })).toBe('ja_processado');

    const e = await mundo();
    await agendarNotaDaCobranca(app.db, { tenantId: e.T.tenantId, cobrancaId: e.cobrancaId }, deps(e));
    const idE = (await linha(e.cobrancaId)).notaAsaasId!;
    const ev2 = await evento('INVOICE_ERROR', idE, e.clienteId);
    const asaasE = { ...e.asaas, notasDoPagamento: async () => [nota(idE, 'ERROR')] };
    expect(await processarEventoAsaas({ eventoId: ev2 }, { db: app.db, asaas: asaasE, ambiente: 'sandbox', agora: AGORA })).toBe('aplicado');
    expect((await linha(e.cobrancaId)).notaStatus).toBe('erro');
  });

  it('nota que não é de nenhuma cobrança nossa, cliente desconhecido ou evento sem recurso: ignorado / sem_consultorio, sem erro', async () => {
    const m = await mundo();
    expect(await processarEventoAsaas({ eventoId: await evento('INVOICE_AUTHORIZED', 'inv_desconhecida', m.clienteId) }, { db: app.db, asaas: m.asaas, ambiente: 'sandbox', agora: AGORA })).toBe('ignorado');
    expect(await processarEventoAsaas({ eventoId: await evento('INVOICE_AUTHORIZED', 'inv_x', 'cus_desconhecido') }, { db: app.db, asaas: m.asaas, ambiente: 'sandbox', agora: AGORA })).toBe('sem_consultorio');
    expect(await processarEventoAsaas({ eventoId: await evento('INVOICE_AUTHORIZED', null, null) }, { db: app.db, asaas: m.asaas, ambiente: 'sandbox', agora: AGORA })).toBe('ignorado');
  });
});
