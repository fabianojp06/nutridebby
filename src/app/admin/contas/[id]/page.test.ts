import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// Revisão final do Plano 15 (RNF-108, DP-11): na página da conta, a linha da IA Nutri mostra o gasto do mês em US$ (como a
// da nutricionista), para a conferência mensal somar as duas linhas contra a fatura. Conta e métricas simuladas.
const TENANT = '00000000-0000-4000-8000-000000000001';
// E2-07: cada teste pode trocar a assinatura da conta simulada (a seção do inventário só aparece em `encerrada`)
const extra: { atual: Record<string, unknown> } = { atual: {} };
vi.mock('server-only', () => ({}));
vi.mock('@/lib/session', () => ({ requireUser: async () => ({}) }));
vi.mock('@/modules/plataforma/contas', () => ({
  MSG: {},
  contaPorId: async () => ({
    tenantId: TENANT, nomeExibicao: 'Consultório Teste', slug: 'teste', email: 'a@a.test', crn: null, status: 'ativa', convite: 'aceito',
    documentosLiberados: false, iaLiberada: true, iaAtivada: true, iaCotaMensalUsd: 30, iaNutriCotaMensalUsd: 7, waCotaMensal: 100,
    taxaFaltasBase: null, goLiveEm: null, plano: null, assinaturaEstado: 'isenta', assinaturaEstadoEm: new Date('2026-12-29T15:00:00Z'),
    eliminacaoInventario: null, eliminacaoAvisadaEm: null, assinaturaPausaDe: null, assinaturaPausaDias: null, ...extra.atual,
  }),
}));
vi.mock('@/modules/plataforma/metricas', () => ({
  metricasPorTenant: async () => new Map(),
  metricasDeSucessoPorTenant: async () => new Map(),
  metricasDeExamesEnviadosPorTenant: async () => new Map(),
  metricasDeIaPorEscopo: async () =>
    new Map([[TENANT, { nutri: { custoMesMicroUsd: 2_500_000, tarefasMes: 4 }, paciente: { custoMesMicroUsd: 1_750_000, perguntasMes: 12 } }]]),
}));
vi.mock('../../actions', () => ({
  ajustarCotaAction: vi.fn(),
  ajustarCotaIaAction: vi.fn(),
  ajustarCotaIaNutriAction: vi.fn(),
  salvarMetricasAction: vi.fn(),
  definirAssinaturaAction: vi.fn(), definirDocumentosAction: vi.fn(), definirIaAction: vi.fn(), reativarAction: vi.fn(), reenviarConviteAction: vi.fn(), suspenderAction: vi.fn(),
  retomarCicloAction: vi.fn() }));
vi.mock('@/modules/plataforma/assinatura', async (orig) => ({
  ...(await orig<typeof import('@/modules/plataforma/assinatura')>()),
  pacientesAtivosDoConsultorio: async () => 31,
}));
vi.mock('../../convite', () => ({ Convite: () => 'aceito' }));
vi.mock('../../cota-form', () => ({ CotaForm: () => '[CotaForm]' }));
vi.mock('../../ia-cota-form', () => ({ IaCotaForm: () => '[IaCotaForm]' }));
vi.mock('../../ia-nutri-cota-form', () => ({ IaNutriCotaForm: () => '[IaNutriCotaForm]' }));
vi.mock('../../metricas-form', () => ({ MetricasForm: () => '[MetricasForm]' }));
vi.mock('@/components/confirmar-botao', () => ({ ConfirmarBotao: ({ children }: { children: ReactElement }) => children }));
const { default: ContaPage } = await import('./page');

describe('/admin/contas/[id] — Uso no mês (RNF-108, DP-11)', () => {
  it('a linha da IA Nutri traz o gasto do mês em US$ contra o limite dela, as perguntas e a porcentagem; a da nutricionista continua', async () => {
    const el = (await ContaPage({ params: Promise.resolve({ id: TENANT }), searchParams: Promise.resolve({}) } as never)) as ReactElement;
    const h = renderToStaticMarkup(el);
    expect(h).toContain('Uso de IA da nutricionista no mês</dt><dd class="text-right font-medium">US$ 2,50 de US$ 30,00</dd>');
    expect(h).toContain('Uso da IA Nutri (pacientes) no mês</dt><dd class="text-right font-medium">US$ 1,75 de US$ 7,00 · 12 perguntas · 25% do limite</dd>');
  });

  it('E1-07: a seção "Plano e assinatura" mostra a situação isenta, os planos e "Desde" no fuso de Brasília', async () => {
    const el = (await ContaPage({ params: Promise.resolve({ id: TENANT }), searchParams: Promise.resolve({}) } as never)) as ReactElement;
    const h = renderToStaticMarkup(el);
    expect(h).toContain('Plano e assinatura');
    expect(h).toContain('Atual: Isenta');
    expect(h).toContain('<option value="isenta" selected="">Isenta</option>');
    expect(h).toContain('<option value="completo">Consultório Completo</option>');
    expect(h).toContain('Desde 29/12/2026');
    expect(h).toContain('Salvar plano e assinatura');
  });
});

describe('/admin/contas/[id] — conta encerrada (E2-07)', () => {
  const render = async () =>
    renderToStaticMarkup((await ContaPage({ params: Promise.resolve({ id: TENANT }), searchParams: Promise.resolve({}) } as never)) as ReactElement);

  it('em `encerrada`, mostra o inventário (só contagens), a data e o texto da entrega própria, sem botão de eliminar', async () => {
    extra.atual = {
      assinaturaEstado: 'encerrada',
      assinaturaEstadoEm: new Date('2027-03-10T02:30:00Z'), // 23:30 de 09/03 em Brasília
      eliminacaoAvisadaEm: new Date('2027-03-10T02:30:00Z'),
      eliminacaoInventario: { pacientes: 12, consultas: 40, arquivos: 7, bytes: 2_097_152, lancamentos: 30 },
    };
    const h = await render();
    expect(h).toContain('12 pacientes, 40 consultas, 7 arquivos (2 MB), 30 lançamentos');
    expect(h).toContain('Encerrada em 09/03/2027.');
    expect(h).toContain('A eliminação dos dados entra numa entrega própria, antes da primeira conta encerrada de verdade.');
    expect(h).not.toMatch(/Eliminar/);
    extra.atual = {};
  });

  it('fora de `encerrada`, a seção não aparece', async () => {
    for (const estado of ['isenta', 'so_exportar', 'ativa', 'pausada']) {
      extra.atual = { assinaturaEstado: estado, eliminacaoInventario: { pacientes: 1, consultas: 1, arquivos: 1, bytes: 1, lancamentos: 1 } };
      const h = await render();
      expect(h).not.toContain('entrega própria');
      expect(h).not.toContain('Encerrada em');
    }
    extra.atual = {};
  });
});

describe('/admin/contas/[id] — pausa e Essencial (E2-08)', () => {
  const render = async (aviso?: string) =>
    renderToStaticMarkup(
      (await ContaPage({ params: Promise.resolve({ id: TENANT }), searchParams: Promise.resolve(aviso ? { aviso } : {}) } as never)) as ReactElement,
    );

  it('a linha "Pacientes ativos" no formulário da assinatura', async () => {
    expect(await render()).toContain('Pacientes ativos: 31');
  });

  it('pausada com o ciclo guardado: o botão "Retomar o ciclo (Teste, dia 12)"; sem o ciclo, nenhum', async () => {
    extra.atual = { assinaturaEstado: 'pausada', assinaturaPausaDe: 'teste', assinaturaPausaDias: 12 };
    expect(await render()).toContain('Retomar o ciclo (Teste, dia 12)');
    extra.atual = { assinaturaEstado: 'pausada' };
    expect(await render()).not.toContain('Retomar o ciclo');
    extra.atual = {};
  });

  it('o aviso da recusa do Essencial traz a contagem atual e quantos arquivar', async () => {
    expect(await render('assinatura_essencial')).toContain(
      'O consultório tem 31 pacientes ativos, e o plano Essencial permite 30. A nutricionista precisa arquivar 1 antes da troca.',
    );
  });
});

describe('/admin/contas/[id] — ciclo, forma e reembolso (E3-09a)', () => {
  const render = async () =>
    renderToStaticMarkup((await ContaPage({ params: Promise.resolve({ id: TENANT }), searchParams: Promise.resolve({}) } as never)) as ReactElement);

  it('mostra o ciclo, a forma e o período pago; o primeiro pagamento com o prazo do reembolso (7 dias)', async () => {
    extra.atual = {
      assinaturaEstado: 'ativa', plano: 'consultorio', assinaturaCiclo: 'anual', assinaturaForma: 'cartao', assinaturaPeriodoFim: '2028-03-09',
      assinaturaPrimeiroPagamentoEm: new Date('2027-03-10T02:30:00Z'), // 23:30 de 09/03 em Brasília
    };
    const h = await render();
    expect(h).toContain('Ciclo: Anual · Forma: Cartão de crédito · Período pago até 09/03/2028');
    expect(h).toContain('Primeiro pagamento em 09/03/2027; reembolso integral até 16/03/2027');
    expect(h).not.toContain('Renovação cancelada');
    extra.atual = {};
  });

  it('a renovação cancelada aparece com a data; a conta sem ciclo não mostra nenhuma das linhas', async () => {
    extra.atual = { assinaturaEstado: 'ativa', plano: 'essencial', assinaturaCiclo: 'mensal', assinaturaForma: 'pix', assinaturaPeriodoFim: '2027-04-09', assinaturaRenovacaoCanceladaEm: new Date('2027-03-20T15:00:00Z') };
    const h = await render();
    expect(h).toContain('Ciclo: Mensal · Forma: PIX · Período pago até 09/04/2027');
    expect(h).toContain('Renovação cancelada em 20/03/2027');
    extra.atual = {};
    const vazio = await render();
    expect(vazio).not.toContain('Ciclo:');
    expect(vazio).not.toContain('Primeiro pagamento');
  });
});
