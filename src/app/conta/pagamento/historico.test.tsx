import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../test/db';
import { novoTenant } from '../../../../test/pacientes';
import { closeDb } from '@/db/client';
import { cobrancas, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { LinhaDoHistorico } from '@/modules/cobranca/historico';
import { Historico, TabelaDoHistorico } from './historico';
import type { PropsDaSecao } from './secao';

vi.mock('server-only', () => ({}));
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

const linha = (o: Partial<LinhaDoHistorico> = {}): LinhaDoHistorico => ({
  id: randomUUID(), criadaEm: new Date('2027-02-10T15:00:00Z'), descricao: 'Mensalidade Essencial', forma: 'pix', parcelas: 1, valorCentavos: 4990, status: 'paga',
  linkFatura: 'https://asaas.simulador.test/i/1', notaUrl: null, notaStatus: null, ...o,
});
const html = (linhas: LinhaDoHistorico[]) => renderToStaticMarkup(<TabelaDoHistorico linhas={linhas} />);

describe('TabelaDoHistorico', () => {
  it('tem caption, cabeçalhos com scope="col" e as seis colunas', () => {
    const h = html([linha()]);
    expect(h).toContain('<caption');
    expect(h).toContain('Histórico de cobranças');
    for (const c of ['Data', 'Descrição', 'Forma', 'Valor', 'Situação', 'Nota fiscal']) expect(h).toContain(`scope="col">${c}</th>`);
    expect(h.match(/<th scope="col"/g)).toHaveLength(6);
  });

  it('mostra a data de Brasília, a descrição, a forma, o valor e a situação', () => {
    const h = html([linha({ criadaEm: new Date('2027-02-11T01:30:00Z') })]); // 22:30 de 10/02 em Brasília
    expect(h).toContain('10/02/2027');
    expect(h).toContain('Mensalidade Essencial');
    expect(h).toContain('PIX');
    expect(h).toContain('R$ 49,90');
    expect(h).toContain('Paga');
  });

  it('cartão parcelado mostra as parcelas', () => {
    expect(html([linha({ forma: 'cartao', parcelas: 3, valorCentavos: 49900 })])).toContain('Cartão de crédito, 3x');
  });

  it('as situações na tela', () => {
    const rotulos: [LinhaDoHistorico['status'], string][] = [
      ['pendente', 'Aguardando pagamento'], ['agendada', 'Aguardando pagamento'], ['vencida', 'Vencida'], ['paga', 'Paga'],
      ['cancelada', 'Cancelada'], ['estornada', 'Estornada'], ['falhou', 'Não gerada'], ['criando', 'Gerando'],
    ];
    for (const [status, texto] of rotulos) expect(html([linha({ status })])).toContain(`>${texto}<`);
  });

  it('"Ver nota" só com a nota autorizada e com o link; "Pagar" só na pendente', () => {
    const autorizada = html([linha({ notaStatus: 'autorizada', notaUrl: 'https://asaas.simulador.test/n/1.pdf' })]);
    expect(autorizada).toContain('href="https://asaas.simulador.test/n/1.pdf"');
    expect(autorizada).toContain('Ver nota');
    expect(autorizada).not.toContain('>Pagar<');
    expect(html([linha({ notaStatus: 'agendada' })])).not.toContain('Ver nota');
    expect(html([linha({ notaStatus: 'erro' })])).not.toContain('Ver nota');
    expect(html([linha({ notaStatus: 'autorizada', notaUrl: null })])).not.toContain('Ver nota');
    const pendente = html([linha({ status: 'pendente' })]);
    expect(pendente).toContain('>Pagar<');
    expect(pendente).toContain('href="https://asaas.simulador.test/i/1"');
    for (const status of ['paga', 'vencida', 'cancelada', 'estornada', 'falhou', 'criando', 'agendada'] as const) expect(html([linha({ status })])).not.toContain('>Pagar<');
    expect(html([linha({ status: 'pendente', linkFatura: null })])).not.toContain('>Pagar<');
  });

  it('o link da fatura abre em outra aba com rel seguro, e a coluna "Pagar" não quebra a tabela', () => {
    const h = html([linha({ status: 'pendente' })]);
    expect(h).toContain('target="_blank"');
    expect(h).toContain('rel="noopener noreferrer"');
  });

  it('sem cobrança: "Nenhuma cobrança ainda." e sem tabela', () => {
    const h = html([]);
    expect(h).toContain('Nenhuma cobrança ainda.');
    expect(h).not.toContain('<table');
  });
});

describe('Historico (a seção da página)', () => {
  async function props(o: Partial<PropsDaSecao> = {}): Promise<PropsDaSecao & { tenantId: string }> {
    const T = await novoTenant(app.db);
    const [tenant] = await app.db.select().from(tenants).where((await import('drizzle-orm')).eq(tenants.id, T.tenantId));
    return { ctx: T.ctx, tenant, ambiente: 'sandbox', liberado: true, aberta: null, hoje: '2027-02-10', tenantId: T.tenantId, ...o };
  }

  it('lê as cobranças do consultório no ambiente do app e as mostra', async () => {
    const p = await props();
    await withTenant(
      { tenantId: p.tenantId, role: 'worker' },
      (tx) =>
        tx.insert(cobrancas).values({
          tenantId: p.tenantId, ambiente: 'sandbox', tipo: 'periodo', plano: 'essencial', ciclo: 'mensal', forma: 'pix', valorCentavos: 4990, vencimento: '2027-02-13', status: 'pendente',
          asaasId: `pay_${randomUUID()}`, linkFatura: 'https://asaas.simulador.test/i/9',
        }),
      app.db,
    );
    const h = renderToStaticMarkup(<>{await Historico(p)}</>);
    expect(h).toContain('Mensalidade Essencial');
    expect(h).toContain('>Pagar<');
  });

  it('consultório sem cobrança: a mensagem de vazio', async () => {
    expect(renderToStaticMarkup(<>{await Historico(await props())}</>)).toContain('Nenhuma cobrança ainda.');
  });

  it('sem o Asaas no app, ou pagamento não liberado: a seção não aparece', async () => {
    expect(renderToStaticMarkup(<>{await Historico(await props({ ambiente: null }))}</>)).toBe('');
    expect(renderToStaticMarkup(<>{await Historico(await props({ liberado: false }))}</>)).toBe('');
  });
});
