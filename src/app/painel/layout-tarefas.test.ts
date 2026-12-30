import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Plano 29 (RN-600, RN-606): o layout do painel (sessão por `requireEquipe`, Plano 26) só conta as tarefas do dia com o DPA aceito e na sessão `nutri` — na
 * `recepcao` do Plano 26 (simulada aqui pelo papel) a função recusaria e quebraria o layout de toda tela. O número chega ao
 * cabeçalho pela prop `tarefas`; nos outros casos o layout renderiza sem chamar a função.
 */
const sessao = vi.hoisted(() => ({ atual: null as unknown }));
const cabecalho = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('server-only', () => ({}));
vi.mock('@/app/fontes-painel', () => ({ FONTES_DO_PAINEL: 'fontes' }));
vi.mock('@/lib/tenant-session', () => ({ requireEquipe: vi.fn(async () => sessao.atual) }));
vi.mock('@/components/vigia-sessao', () => ({ VigiaDeSessao: () => null }));
vi.mock('@/modules/plataforma/marca', () => ({ getTenantBrand: () => ({ nome: 'Consultório', cor: '#2f6f4e', corNoEscuro: '#7fc4a0', logoUrl: null }) }));
vi.mock('@/modules/plataforma/preferencias', () => ({ lerGuia: vi.fn(async () => null) }));
vi.mock('@/modules/pacientes/exames-enviados', () => ({ contarEnviosRecebidos: vi.fn(async () => 0) }));
vi.mock('@/modules/mensagens/caixa', () => ({ contadorDeMensagens: vi.fn(async () => 0) }));
vi.mock('@/modules/ia/nutri-paciente/duvidas', () => ({ contadorDeDuvidas: vi.fn(async () => 0) }));
vi.mock('@/modules/tarefas/tarefas', () => ({ contarTarefasDoDia: vi.fn(async () => 3) }));
vi.mock('./cabecalho', () => ({
  CabecalhoPainel: (props: Record<string, unknown>) => {
    cabecalho.props = props;
    return null;
  },
}));

const { default: PainelLayout } = await import('./layout');
const { DPA_VERSAO } = await import('@/modules/plataforma/dpa');
const { contarTarefasDoDia } = await import('@/modules/tarefas/tarefas');

const TENANT = '0b8f2a3c-1d2e-4f50-8a9b-0c1d2e3f4a5b';
function entrar(o: { role?: string; dpa?: string; estado?: string }) {
  sessao.atual = {
    data: { user: { id: 'u1', name: 'Debby Silva', email: 'debby@ex.com', tema: 'claro' } },
    tenant: { id: TENANT, dpaVersao: o.dpa ?? DPA_VERSAO, examesPacienteAtivadoEm: null, iaNutriAtivadaEm: null, assinaturaEstado: o.estado ?? 'isenta', assinaturaEstadoEm: new Date(), assinaturaPeriodoFim: '2027-01-01' },
    ctx: { tenantId: TENANT, role: o.role ?? 'nutri', actorUserId: 'u1', ip: '203.0.113.20' },
    papel: o.role ?? 'nutri',
    financeiro: false,
  };
}
const renderizar = async () => renderToStaticMarkup(await PainelLayout({ children: 'conteúdo da tela' } as never));

beforeEach(() => {
  vi.clearAllMocks();
  cabecalho.props = null;
});

describe('layout do painel: contador de Tarefas (RN-600, RN-606)', () => {
  it('nutri com o DPA aceito: conta as tarefas do dia e passa { mostrar: true, pendentes } ao cabeçalho', async () => {
    entrar({});
    expect(await renderizar()).toContain('conteúdo da tela');
    expect(contarTarefasDoDia).toHaveBeenCalledTimes(1);
    expect(vi.mocked(contarTarefasDoDia).mock.calls[0][0]).toMatchObject({ tenantId: TENANT, role: 'nutri' });
    expect(cabecalho.props?.tarefas).toEqual({ mostrar: true, pendentes: 3 });
  });
  it('sem o DPA aceito: não chama contarTarefasDoDia e renderiza', async () => {
    entrar({ dpa: '0.9' });
    expect(await renderizar()).toContain('conteúdo da tela');
    expect(contarTarefasDoDia).not.toHaveBeenCalled();
    expect(cabecalho.props?.completo).toBe(false);
    expect(cabecalho.props?.tarefas).toEqual({ mostrar: false, pendentes: 0 });
  });
  it('papel diferente de nutri (a recepção do Plano 26, simulada): não chama contarTarefasDoDia e renderiza', async () => {
    entrar({ role: 'recepcao' });
    expect(await renderizar()).toContain('conteúdo da tela');
    expect(contarTarefasDoDia).not.toHaveBeenCalled();
    expect(cabecalho.props?.tarefas).toEqual({ mostrar: false, pendentes: 0 });
  });
});

describe('layout do painel: faixa da assinatura (E2-03)', () => {
  it('em atraso: a nutricionista vê a faixa (role="status") e a recepção não', async () => {
    entrar({ estado: 'em_atraso' });
    const nutri = await renderizar();
    expect(nutri).toContain('role="status"');
    expect(nutri).toContain('O pagamento do NutriDeby está em atraso.');
    entrar({ estado: 'em_atraso', role: 'recepcao' });
    expect(await renderizar()).not.toContain('O pagamento do NutriDeby está em atraso.');
  });
  it('isenta: sem faixa', async () => {
    entrar({});
    expect(await renderizar()).not.toContain('role="status"');
  });
});
