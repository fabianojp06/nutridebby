import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoTenant } from '../../../test/pacientes';
import { closeDb } from '@/db/client';
import { cobrancas } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { historicoDeCobrancas } from './historico';

// Planos e Cobrança, Entrega 3 (Task 9): o histórico de cobranças da tela de pagamento. Banco compartilhado: cada teste usa
// o próprio consultório.
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

type Nova = Partial<typeof cobrancas.$inferInsert>;
async function grava(tenantId: string, n: Nova = {}) {
  const [l] = await withTenant(
    { tenantId, role: 'worker' },
    (tx) =>
      tx
        .insert(cobrancas)
        .values({
          tenantId, ambiente: 'sandbox', tipo: 'periodo', plano: 'consultorio', ciclo: 'mensal', forma: 'pix', valorCentavos: 8990, vencimento: '2027-02-13', status: 'paga',
          asaasId: `pay_${randomUUID()}`, ...n,
        })
        .returning({ id: cobrancas.id }),
    app.db,
  );
  return l.id;
}

describe('historicoDeCobrancas', () => {
  it('traz a descrição por tipo e ciclo, a forma, as parcelas, o valor, a situação, o link da fatura e o da nota', async () => {
    const T = await novoTenant(app.db);
    await grava(T.tenantId, { createdAt: new Date('2027-01-01T12:00:00Z'), ciclo: 'mensal', plano: 'essencial' });
    await grava(T.tenantId, { createdAt: new Date('2027-01-02T12:00:00Z'), ciclo: 'anual', plano: 'completo', forma: 'cartao', parcelas: 3, valorCentavos: 139900, status: 'pendente', linkFatura: 'https://asaas.simulador.test/i/x' });
    await grava(T.tenantId, { createdAt: new Date('2027-01-03T12:00:00Z'), tipo: 'diferenca', plano: 'completo', valorCentavos: 2000, notaStatus: 'autorizada', notaUrl: 'https://asaas.simulador.test/n/1.pdf' });
    const h = await historicoDeCobrancas(T.ctx, 'sandbox');
    expect(h.map((x) => x.descricao)).toEqual(['Diferença para o Consultório Completo', 'Anuidade Consultório Completo', 'Mensalidade Essencial']);
    expect(h[0]).toMatchObject({ forma: 'pix', parcelas: 1, valorCentavos: 2000, status: 'paga', linkFatura: null, notaUrl: 'https://asaas.simulador.test/n/1.pdf', notaStatus: 'autorizada' });
    expect(h[1]).toMatchObject({ forma: 'cartao', parcelas: 3, valorCentavos: 139900, status: 'pendente', linkFatura: 'https://asaas.simulador.test/i/x', notaUrl: null });
    expect(h[2].criadaEm).toEqual(new Date('2027-01-01T12:00:00Z'));
  });

  it('não mostra cobrança de outro ambiente nem de outro consultório', async () => {
    const T = await novoTenant(app.db);
    const outro = await novoTenant(app.db);
    const minha = await grava(T.tenantId);
    await grava(T.tenantId, { ambiente: 'producao' });
    await grava(outro.tenantId);
    expect((await historicoDeCobrancas(T.ctx, 'sandbox')).map((x) => x.id)).toEqual([minha]);
    expect(await historicoDeCobrancas(T.ctx, 'producao')).toHaveLength(1);
  });

  it('as 24 mais novas, da mais nova para a mais antiga', async () => {
    const T = await novoTenant(app.db);
    for (let i = 0; i < 26; i++) {
      await grava(T.tenantId, { status: 'cancelada', createdAt: new Date(Date.UTC(2027, 0, 1 + i, 12)) });
    }
    const h = await historicoDeCobrancas(T.ctx, 'sandbox');
    expect(h).toHaveLength(24);
    expect(h[0].criadaEm).toEqual(new Date(Date.UTC(2027, 0, 26, 12)));
    expect(h[23].criadaEm).toEqual(new Date(Date.UTC(2027, 0, 3, 12)));
  });

  it('consultório sem cobrança: lista vazia', async () => {
    const T = await novoTenant(app.db);
    expect(await historicoDeCobrancas(T.ctx, 'sandbox')).toEqual([]);
  });
});
