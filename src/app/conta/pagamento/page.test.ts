import { renderToStaticMarkup } from 'react-dom/server';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { criarSimuladorAsaas } from '../../../../test/asaas-simulador';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../test/pacientes';

/** E3-03 (Task 5): a tela "Plano e cobrança" (/conta/pagamento), com o banco de verdade e o simulador do Asaas. */
vi.mock('server-only', () => ({}));
const requireNutri = vi.hoisted(() => vi.fn());
vi.mock('@/lib/tenant-session', () => ({ requireNutri }));
const doApp = vi.hoisted(() => ({ atual: null as null | { cfg: unknown; asaas: unknown; emProducao: boolean } }));
vi.mock('@/modules/cobranca/pagamento', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/cobranca/pagamento')>();
  return { ...real, asaasDoApp: () => doApp.atual ?? { cfg: null, asaas: null, emProducao: false } };
});
vi.mock('./actions', () => ({ pagarAction: async () => ({}) }));
vi.mock('./arquivar-actions', () => ({ arquivarPacienteAction: async () => undefined }));

const { default: PagamentoPage } = await import('./page');
const { closeDb } = await import('@/db/client');
const { tenants } = await import('@/db/schema');
const { criarClienteAsaas } = await import('@/modules/cobranca/asaas/cliente');
const { iniciarPagamento } = await import('@/modules/cobranca/pagamento');
const { PAGAMENTO_PATH } = await import('@/modules/assinatura/acesso');

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

const calado = { info: () => undefined, warn: () => undefined, error: () => undefined };
function comAsaas(o: { emProducao?: boolean } = {}) {
  const sim = criarSimuladorAsaas();
  const asaas = criarClienteAsaas(sim.config, { fetchImpl: sim.fetch, logger: calado });
  doApp.atual = { cfg: sim.config, asaas, emProducao: o.emProducao ?? false };
  return { sim, asaas };
}

type Campos = Partial<typeof tenants.$inferInsert>;
async function sessao(campos: Campos, ativos = 0): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  await app.db.update(tenants).set(campos).where(eq(tenants.id, T.tenantId));
  for (let i = 0; i < ativos; i++) await novoPaciente(app.db, T.ctx, { nome: `Paciente ${String(i).padStart(2, '0')}` });
  const [t] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  requireNutri.mockResolvedValue({ ctx: T.ctx, tenant: t, data: { user: { id: T.nutriId, tema: 'claro' } } });
  return T;
}
const html = async () => renderToStaticMarkup(await PagamentoPage({ searchParams: Promise.resolve({}) }));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/[ \t\n]+/g, ' ');

beforeEach(() => {
  doApp.atual = null;
  requireNutri.mockReset();
});

describe('/conta/pagamento (E3-03)', () => {
  it('abre com o DPA pendente, na rota da tela; o título e o "Voltar ao painel" com o acesso aberto', async () => {
    comAsaas();
    await sessao({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date() });
    const h = await html();
    expect(requireNutri).toHaveBeenLastCalledWith(PAGAMENTO_PATH, { permitirDpaPendente: true });
    expect(h).toMatch(/<h1[^>]*>Plano e cobrança<\/h1>/);
    expect(h).toMatch(/<a[^>]*href="\/painel"[^>]*>Voltar ao painel<\/a>/);
  });

  it('o sandbox mostra o aviso; no teste, o formulário com os três planos, o aviso do teste e o documento', async () => {
    comAsaas();
    const estadoEm = new Date('2027-03-01T15:00:00Z');
    await sessao({ assinaturaEstado: 'teste', assinaturaEstadoEm: estadoEm });
    const h = await html();
    const t = texto(h);
    expect(t).toContain('Ambiente de testes do Asaas: nada é cobrado de verdade.');
    expect(t).toContain('Gerar a cobrança');
    for (const nome of ['Essencial: R$ 49,90', 'Consultório: R$ 89,90', 'Consultório Completo: R$ 139,90']) expect(t).toContain(nome);
    expect(t).toContain('Anual: paga 10 meses');
    expect(t).toContain('Cartão de crédito');
    expect(t).toContain('Ao pagar agora, o plano começa hoje. Seu teste termina em 31/03/2027.');
    expect(t).toContain('CPF ou CNPJ de quem paga');
    expect(t).toContain('Nome ou razão social para a nota fiscal');
    expect(h).not.toMatch(/name="parcelas"/);
  });

  it('sem o Asaas configurado: "indisponível" e nenhum formulário (e sem o aviso do sandbox)', async () => {
    await sessao({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date() });
    const t = texto(await html());
    expect(t).toContain('O pagamento pelo NutriDeby está indisponível no momento.');
    expect(t).not.toContain('Gerar a cobrança');
    expect(t).not.toContain('Ambiente de testes');
  });

  it('(rev. 10) sandbox em produção, fora da lista de teste: "indisponível", o aviso do sandbox e nenhum formulário', async () => {
    comAsaas({ emProducao: true });
    await sessao({ assinaturaEstado: 'so_exportar', assinaturaEstadoEm: new Date() });
    const h = await html();
    const t = texto(h);
    expect(t).toContain('O pagamento pelo NutriDeby está indisponível no momento.');
    expect(t).toContain('Ambiente de testes do Asaas');
    expect(t).not.toContain('Gerar a cobrança');
    expect(h).not.toContain('<select'); // o único <form> é o do Sair
    // só exportar: sem o "Voltar ao painel"
    expect(t).not.toContain('Voltar ao painel');
  });

  it('isenta: a frase, nenhum formulário nem "R$"; pausada: a frase do suporte', async () => {
    comAsaas();
    await sessao({ assinaturaEstado: 'isenta' });
    let t = texto(await html());
    expect(t).toContain('Seu consultório não paga pelo NutriDeby.');
    expect(t).not.toContain('Gerar a cobrança');
    expect(t).not.toContain('R$');
    await sessao({ assinaturaEstado: 'pausada' });
    t = texto(await html());
    expect(t).toContain('A assinatura está pausada. Fale com o suporte do NutriDeby.');
    expect(t).not.toContain('Gerar a cobrança');
  });

  it('a cobrança PIX aberta: valor, vencimento e forma, a imagem, o copia e cola e a instrução; sem formulário', async () => {
    const { sim, asaas } = comAsaas();
    const T = await sessao({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date() });
    const agora = new Date('2027-03-10T15:00:00Z');
    expect(await iniciarPagamento(T.ctx, { plano: 'consultorio', ciclo: 'mensal', forma: 'pix', parcelas: 1, documento: '52998224725' }, { asaas, ambiente: 'sandbox', agora, emProducao: false })).toMatchObject({ ok: true });
    const [t0] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    requireNutri.mockResolvedValue({ ctx: T.ctx, tenant: t0, data: { user: { id: T.nutriId, tema: 'claro' } } });
    const h = await html();
    const t = texto(h);
    expect(t).toContain('Cobrança de R$ 89,90, com vencimento em 13/03/2027, por PIX.');
    const pix = sim.cobrancas()[0];
    expect(h).toMatch(/<img[^>]*src="data:image\/png;base64,[A-Za-z0-9+/=]+"[^>]*alt="QR Code do PIX"/);
    expect(h).toMatch(new RegExp(`<input[^>]*readOnly=""[^>]*value="00020101021226SIMULADOR${pix.id}"`));
    expect(t).toContain('Assim que o pagamento for confirmado, o acesso é liberado. Atualize esta página.');
    expect(t).not.toContain('Gerar a cobrança');
    expect(t).not.toContain('Trocar a forma de pagamento'); // no teste não há renovação
  });

  it('o boleto aberto: o link da fatura em outra aba, sem redirecionar', async () => {
    const { asaas } = comAsaas();
    const T = await sessao({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date() });
    await iniciarPagamento(T.ctx, { plano: 'essencial', ciclo: 'mensal', forma: 'boleto', parcelas: 1, documento: '52998224725' }, { asaas, ambiente: 'sandbox', emProducao: false });
    const [t0] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    requireNutri.mockResolvedValue({ ctx: T.ctx, tenant: t0, data: { user: { id: T.nutriId, tema: 'claro' } } });
    const h = await html();
    expect(h).toMatch(/<a[^>]*href="https:\/\/asaas\.simulador\.test\/i\/[^"]+"[^>]*target="_blank"[^>]*rel="noopener noreferrer"[^>]*>Abrir a fatura no Asaas<\/a>/);
  });

  it('o anual mostra "3x sem acréscimo" (com o valor de cada parcela) só com o cartão', async () => {
    comAsaas();
    await sessao({ assinaturaEstado: 'so_exportar', assinaturaEstadoEm: new Date(), plano: null, assinaturaCiclo: 'anual', assinaturaForma: 'cartao' });
    const t = texto(await html());
    expect(t).toContain('3x sem acréscimo');
    expect(t).toContain('2x sem acréscimo');
    expect(t).toContain('3x de R$ 299,66');
    await sessao({ assinaturaEstado: 'so_exportar', assinaturaEstadoEm: new Date(), assinaturaCiclo: 'anual', assinaturaForma: 'pix' });
    expect(texto(await html())).not.toContain('sem acréscimo');
    await sessao({ assinaturaEstado: 'so_exportar', assinaturaEstadoEm: new Date(), assinaturaCiclo: 'mensal', assinaturaForma: 'cartao' });
    expect(texto(await html())).not.toContain('sem acréscimo');
  });

  it('o Essencial com 31 ativos: a mensagem, a lista com "Arquivar" por paciente e a opção desabilitada', async () => {
    comAsaas();
    await sessao({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date() }, 31);
    const h = await html();
    const t = texto(h);
    expect(t).toContain('O plano Essencial permite 30 pacientes ativos. Arquive 1 para escolher este plano.');
    expect(t).toContain('Paciente 00');
    expect(t).toContain('Paciente 30');
    expect(h.match(/>Arquivar<\/button>/g)).toHaveLength(31);
    expect(h).toMatch(/<option value="essencial" disabled="">/);
    expect(h).not.toMatch(/<option value="consultorio" disabled/);
  });

  it('com 30 ativos, o Essencial fica disponível e não há lista', async () => {
    comAsaas();
    await sessao({ assinaturaEstado: 'teste', assinaturaEstadoEm: new Date() }, 30);
    const h = await html();
    expect(h).not.toContain('Arquivar');
    expect(h).toMatch(/<option value="essencial">/);
  });

  it('com o cliente do Asaas no ambiente, o documento não é pedido', async () => {
    const { asaas } = comAsaas();
    const T = await novoTenant(app.db);
    const c = await asaas.criarCliente({ nome: 'x', cpfCnpj: '52998224725', email: 'x@nutridebby.test', referencia: T.tenantId });
    await app.db.update(tenants).set({ assinaturaEstado: 'so_exportar', asaasAmbiente: 'sandbox', asaasClienteId: c.id }).where(eq(tenants.id, T.tenantId));
    const [t0] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    requireNutri.mockResolvedValue({ ctx: T.ctx, tenant: t0, data: { user: { id: T.nutriId, tema: 'claro' } } });
    const t = texto(await html());
    expect(t).toContain('Gerar a cobrança');
    expect(t).not.toContain('CPF ou CNPJ');
  });

  it('em atraso sem cobrança aberta: só a troca da forma (sem o plano e o ciclo)', async () => {
    comAsaas();
    await sessao({ assinaturaEstado: 'em_atraso', plano: 'consultorio', assinaturaCiclo: 'mensal', assinaturaForma: 'pix', assinaturaPeriodoFim: '2027-03-05', assinaturaCicloRef: '2027-03-05' });
    const h = await html();
    expect(texto(h)).toContain('Trocar a forma de pagamento');
    expect(h).not.toMatch(/<select[^>]*name="plano"/);
    expect(h).toMatch(/<input type="hidden" name="plano" value="consultorio"/);
  });

  it('a recepção não abre: o requireNutri recusa e a página propaga', async () => {
    requireNutri.mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(PagamentoPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT');
  });
});
