import { renderToStaticMarkup } from 'react-dom/server';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../test/pacientes';

/** E3-05 (Task 7): a seção "Trocar de plano" da tela /conta/pagamento, com o banco de verdade. */
vi.mock('server-only', () => ({}));
vi.mock('./troca-actions', () => ({
  subirDePlanoAction: async () => ({}),
  agendarNaRenovacaoAction: async () => ({}),
  desfazerAgendamentoAction: async () => undefined,
}));

const { SecaoTroca } = await import('./secao-troca');
const { closeDb } = await import('@/db/client');
const { cobrancas, tenants } = await import('@/db/schema');
const { withTenant } = await import('@/db/tenant');
const { cobrancaAberta } = await import('@/modules/cobranca/pagamento');

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

type Campos = Partial<typeof tenants.$inferInsert>;
const ATIVA: Campos = {
  assinaturaEstado: 'ativa',
  assinaturaEstadoEm: new Date('2027-01-31T15:00:00Z'),
  assinaturaCicloRef: '2027-01-31',
  assinaturaPeriodoInicio: '2027-01-31',
  assinaturaPeriodoFim: '2027-02-28',
  assinaturaCiclo: 'mensal',
  assinaturaForma: 'pix',
};

async function conta(campos: Campos, ativos = 0): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db, `Consultório ${randomUUID().slice(0, 6)}`);
  await app.db.update(tenants).set(campos).where(eq(tenants.id, T.tenantId));
  for (let i = 0; i < ativos; i++) await novoPaciente(app.db, T.ctx);
  return T;
}

async function html(T: TenantDeTeste, o: { hoje?: string; liberado?: boolean } = {}) {
  const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  const aberta = await cobrancaAberta(T.ctx, { db: app.db, ambiente: 'sandbox' });
  const no = await SecaoTroca({ ctx: T.ctx, tenant, ambiente: 'sandbox', liberado: o.liberado ?? true, aberta, hoje: o.hoje ?? '2027-02-14' });
  return no === null ? '' : renderToStaticMarkup(<>{no}</>);
}
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/[ \t\n]+/g, ' ');

describe('SecaoTroca (E3-05)', () => {
  it('subir: a diferença pelos dias que faltam e "Pagar a diferença"; descer: a data da renovação e "Agendar para a renovação"', async () => {
    const T = await conta({ ...ATIVA, plano: 'consultorio' });
    const h = await html(T);
    const t = texto(h);
    expect(h).toMatch(/<h2[^>]*>Trocar de plano<\/h2>/);
    // Consultório → Completo: 5000 × 14/28 = 2500
    expect(t).toContain('Diferença de R$ 25 pelos 14 dias que faltam. O plano novo vale assim que ela for paga.');
    expect(t).toContain('Pagar a diferença');
    expect(t).toContain('O plano Essencial começa na renovação, em 28/02/2027.');
    expect(t).toContain('Agendar para a renovação');
    expect(t).toContain('Mudar o ciclo ou a forma na renovação');
    expect(h).toMatch(/name="plano"[^>]*value="completo"|value="completo"[^>]*name="plano"/);
  });

  it('descer sem caber: a lista do que ajustar (arquivar e desativar a recepção)', async () => {
    const T = await conta({ ...ATIVA, plano: 'consultorio' }, 31);
    const t = texto(await html(T));
    expect(t).toContain('Para o plano Essencial, arquive 1 paciente(s) ativo(s).');
  });

  it('o agendamento atual com "Desfazer"', async () => {
    const T = await conta({ ...ATIVA, plano: 'consultorio', assinaturaPlanoProximo: 'essencial', assinaturaFormaProxima: 'boleto' });
    const t = texto(await html(T));
    expect(t).toContain('Na renovação, em 28/02/2027: plano Essencial, Boleto.');
    expect(t).toContain('Desfazer');
  });

  it('com a cobrança aberta: a frase da Decisão 11, sem botão de troca', async () => {
    const T = await conta({ ...ATIVA, plano: 'consultorio' });
    await withTenant(
      { tenantId: T.tenantId, role: 'worker' },
      (tx) =>
        tx.insert(cobrancas).values({ tenantId: T.tenantId, ambiente: 'sandbox', tipo: 'periodo', plano: 'consultorio', ciclo: 'mensal', forma: 'pix', valorCentavos: 8990, vencimento: '2027-02-28', status: 'pendente', asaasId: `pay_${randomUUID().slice(0, 8)}` }),
      app.db,
    );
    const t = texto(await html(T, { hoje: '2027-02-20' }));
    expect(t).toContain('Há uma cobrança em aberto de R$ 89,90, com vencimento em 28/02/2027. A troca de plano fica disponível depois que ela for paga.');
    expect(t).not.toContain('Pagar a diferença');
    expect(t).not.toContain('Agendar para a renovação');
  });

  it('a diferença pequena: sem cobrança', async () => {
    const T = await conta({ ...ATIVA, plano: 'essencial', assinaturaPeriodoInicio: '2027-04-10', assinaturaPeriodoFim: '2027-05-10' });
    const t = texto(await html(T, { hoje: '2027-05-09' }));
    expect(t).toContain('A diferença é pequena e não é cobrada. O plano novo vale agora.');
  });

  it('só em `ativa` com período e com o pagamento liberado', async () => {
    expect(await html(await conta({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date() }))).toBe('');
    expect(await html(await conta({ ...ATIVA, assinaturaEstado: 'em_atraso', plano: 'consultorio' }))).toBe('');
    expect(await html(await conta({ ...ATIVA, plano: 'consultorio' }), { liberado: false })).toBe('');
  });
});
