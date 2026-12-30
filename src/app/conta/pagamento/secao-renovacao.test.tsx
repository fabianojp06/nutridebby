import { renderToStaticMarkup } from 'react-dom/server';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../test/db';
import { novoTenant } from '../../../../test/pacientes';
import { cobrancas, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { PropsDaSecao } from './secao';

/** E3-06 (Task 8): a seção "Renovação" de /conta/pagamento, com o banco de verdade; as actions só são referenciadas. */
vi.mock('server-only', () => ({}));
vi.mock('./renovacao-actions', () => ({ cancelarRenovacaoAction: async () => undefined, desfazerCancelamentoAction: async () => undefined }));
const { SecaoRenovacao } = await import('./secao-renovacao');

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
});

type Campos = Partial<typeof tenants.$inferInsert>;
async function props(campos: Campos, o: { liberado?: boolean; hoje?: string; ambiente?: 'sandbox' | null } = {}): Promise<PropsDaSecao & { tenantId: string }> {
  const T = await novoTenant(app.db);
  await app.db.update(tenants).set(campos).where(eq(tenants.id, T.tenantId));
  const [tenant] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  return { ctx: T.ctx, tenant, ambiente: o.ambiente === undefined ? 'sandbox' : o.ambiente, liberado: o.liberado ?? true, aberta: null, hoje: o.hoje ?? '2027-03-01', tenantId: T.tenantId };
}
const html = async (p: PropsDaSecao) => renderToStaticMarkup((await SecaoRenovacao(p)) ?? null);
function mensagensDeConfirmacao(no: unknown): string[] {
  if (!no || typeof no !== 'object') return [];
  if (Array.isArray(no)) return no.flatMap(mensagensDeConfirmacao);
  const el = no as { props?: { mensagem?: unknown; children?: unknown } };
  const aqui = typeof el.props?.mensagem === 'string' ? [el.props.mensagem] : [];
  return [...aqui, ...mensagensDeConfirmacao(el.props?.children)];
}
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/[ \t\n]+/g, ' ');
const ATIVA = { assinaturaEstado: 'ativa', plano: 'consultorio', assinaturaCiclo: 'mensal', assinaturaForma: 'pix', assinaturaPeriodoFim: '2027-03-10' } as const;

async function periodoPaga(p: { ctx: PropsDaSecao['ctx']; tenantId: string }, c: { pagoEm: string; status: 'paga' | 'estornada'; duplicidade?: boolean }) {
  await withTenant(
    { tenantId: p.tenantId, role: 'worker' },
    (tx) =>
      tx.insert(cobrancas).values({
        tenantId: p.tenantId,
        ambiente: 'sandbox',
        tipo: 'periodo',
        plano: 'consultorio',
        ciclo: 'mensal',
        forma: 'pix',
        valorCentavos: 8990,
        vencimento: c.pagoEm.slice(0, 10),
        status: c.status,
        pagoEm: new Date(c.pagoEm),
        estornadoEm: c.status === 'estornada' ? new Date(c.pagoEm) : null,
        duplicidade: c.duplicidade ?? false,
      }),
    app.db,
  );
}

describe('SecaoRenovacao (E3-06)', () => {
  it('ativa com ciclo: "Seu plano renova em {data}." e o botão "Cancelar a renovação" com a mensagem de confirmação', async () => {
    const h = await html(await props({ ...ATIVA }));
    const t = texto(h);
    expect(t).toContain('Seu plano renova em 10/03/2027.');
    expect(t).toContain('Cancelar a renovação');
    expect(t).not.toContain('Desfazer o cancelamento');
    // a mensagem do window.confirm vai no onClick do botão, não no HTML: lê-se na árvore de elementos
    expect(mensagensDeConfirmacao(await SecaoRenovacao(await props({ ...ATIVA })))).toEqual([
      'O plano continua até 10/03/2027. Depois disso, o acesso fica limitado à exportação dos dados por 30 dias. O reembolso integral vale nos 7 primeiros dias depois do primeiro pagamento: peça ao suporte do NutriDeby.',
    ]);
  });

  it('cancelada: "A renovação foi cancelada. O plano vale até {data}." e "Desfazer o cancelamento" até o fim; depois, sem o botão', async () => {
    const campos = { ...ATIVA, assinaturaRenovacaoCanceladaEm: new Date('2027-02-20T15:00:00Z') };
    const antes = texto(await html(await props(campos, { hoje: '2027-03-10' })));
    expect(antes).toContain('A renovação foi cancelada. O plano vale até 10/03/2027.');
    expect(antes).toContain('Desfazer o cancelamento');
    expect(antes).not.toContain('Cancelar a renovação');
    const depois = texto(await html(await props(campos, { hoje: '2027-03-11' })));
    expect(depois).toContain('A renovação foi cancelada.');
    expect(depois).not.toContain('Desfazer o cancelamento');
  });

  it('estorno registrado: "O pagamento de {data} foi estornado."; um período pago depois dele apaga o aviso; duplicidade não conta', async () => {
    const p = await props({ assinaturaEstado: 'ativa', plano: 'consultorio', assinaturaCiclo: 'mensal', assinaturaForma: 'pix', assinaturaPeriodoFim: '2027-02-12', assinaturaRenovacaoCanceladaEm: new Date('2027-02-12T15:00:00Z') });
    await periodoPaga(p, { pagoEm: '2027-02-10T15:00:00Z', status: 'estornada' });
    expect(texto(await html(p))).toContain('O pagamento de 10/02/2027 foi estornado.');
    const dup = await props({ ...ATIVA });
    await periodoPaga(dup, { pagoEm: '2027-02-10T15:00:00Z', status: 'estornada', duplicidade: true });
    expect(texto(await html(dup))).not.toContain('estornado');
    const novo = await props({ ...ATIVA });
    await periodoPaga(novo, { pagoEm: '2027-01-10T15:00:00Z', status: 'estornada' });
    await periodoPaga(novo, { pagoEm: '2027-02-10T15:00:00Z', status: 'paga' });
    expect(texto(await html(novo))).not.toContain('estornado');
  });

  it('sem ciclo (parceria), em teste ou sem período: nada; sem o pagamento liberado, a situação sem os botões', async () => {
    expect(await html(await props({ assinaturaEstado: 'ativa', plano: 'consultorio', assinaturaCiclo: null, assinaturaPeriodoFim: '2027-03-10' }))).toBe('');
    expect(await html(await props({ assinaturaEstado: 'teste' }))).toBe('');
    const semBotao = texto(await html(await props({ ...ATIVA }, { liberado: false })));
    expect(semBotao).toContain('Seu plano renova em 10/03/2027.');
    expect(semBotao).not.toContain('Cancelar a renovação');
  });
});

describe('recusa do cancelar ou do desfazer (integração)', () => {
  it('a frase da recusa aparece na seção, como alerta', async () => {
    const p = await props(ATIVA);
    const h = await html({ ...p, recusa: 'Só é possível cancelar a renovação de um plano pago e em dia.' });
    expect(h).toContain('role="alert"');
    expect(texto(h)).toContain('Só é possível cancelar a renovação de um plano pago e em dia.');
    expect(await html(p)).not.toContain('role="alert"');
  });
  it('a conta que já não está ativa (a recusa "só na ativa") ainda vê a frase', async () => {
    const p = await props({ ...ATIVA, assinaturaEstado: 'em_atraso' });
    expect(await html(p)).toBe('');
    expect(texto(await html({ ...p, recusa: 'Só é possível cancelar a renovação de um plano pago e em dia.' }))).toContain('Só é possível cancelar a renovação');
  });
});
