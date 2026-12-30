import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** E2-06: a página "Exportação completa do consultório", fora do layout do painel (Decisão 10). */
vi.mock('server-only', () => ({}));
const requireNutri = vi.hoisted(() => vi.fn());
vi.mock('@/lib/tenant-session', () => ({ requireNutri }));
const ultima = vi.hoisted(() => vi.fn());
vi.mock('@/modules/assinatura/exportacao-completa', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/assinatura/exportacao-completa')>()),
  ultimaExportacaoCompleta: ultima,
}));
vi.mock('./actions', () => ({ gerarExportacaoCompletaAction: async () => undefined }));
// E3-03: o Asaas do app (padrão: não configurado, como no CI)
const doApp = vi.hoisted(() => ({ atual: null as null | { cfg: unknown; asaas: null; emProducao: boolean } }));
vi.mock('@/modules/cobranca/pagamento', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/cobranca/pagamento')>();
  return { ...real, asaasDoApp: () => doApp.atual ?? { cfg: null, asaas: null, emProducao: false } };
});

const { default: ExportacaoCompletaPage } = await import('./page');
const { EXPORTACAO_COMPLETA_PATH } = await import('@/modules/assinatura/acesso');

const ID = '0b6f3f8e-1d1c-4f57-9a43-6d1f1c2a7e10';
const PACIENTE = '5f2a3b1c-1111-4c2d-8e9f-222233334444';

function sessao(assinaturaEstado: string, assinaturaEstadoEm = new Date('2026-12-30T11:00:00Z')) {
  requireNutri.mockResolvedValue({
    ctx: { tenantId: 't', role: 'nutri', actorUserId: 'u' },
    tenant: { id: 't', status: 'ativa', assinaturaEstado, assinaturaEstadoEm, dadosEliminadosEm: null, fuso: 'America/Sao_Paulo' },
    data: { user: { id: 'u', tema: 'claro' } },
  });
}
const html = async (busca: Record<string, string> = {}) =>
  renderToStaticMarkup(await ExportacaoCompletaPage({ searchParams: Promise.resolve(busca), params: Promise.resolve({}) } as never));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/[ \t\n]+/g, ' ');

beforeEach(() => {
  ultima.mockResolvedValue(null);
  doApp.atual = null;
});

describe('/conta/exportacao-completa (E2-06)', () => {
  it('abre com o DPA pendente (permitirDpaPendente), na rota da exportação', async () => {
    sessao('so_exportar');
    await html();
    expect(requireNutri).toHaveBeenLastCalledWith(EXPORTACAO_COMPLETA_PATH, { permitirDpaPendente: true });
  });

  it('em "só exportar": o aviso com o dia 29 do estado (a conta é encerrada no dia 30, E2-09) antes do texto, o botão e nenhum "Voltar ao painel"', async () => {
    sessao('so_exportar');
    const h = await html();
    const t = texto(h);
    expect(h).toMatch(/<h1[^>]*>Exportação completa do consultório<\/h1>/);
    const aviso = 'O acesso ao NutriDeby está limitado à exportação dos dados até 28/01/2027.';
    const normal = 'Baixe de uma vez os dados de todos os pacientes, a agenda e o financeiro. Os arquivos ficam disponíveis por 7 dias.';
    expect(t).toContain(aviso);
    expect(t.indexOf(aviso)).toBeLessThan(t.indexOf(normal));
    expect(t).toContain('Gerar a exportação completa');
    expect(t).not.toContain('Voltar ao painel');
  });

  it('com o acesso aberto: sem o aviso e com o "Voltar ao painel"', async () => {
    sessao('ativa');
    const h = await html();
    expect(texto(h)).not.toContain('limitado à exportação');
    expect(h).toMatch(/<a[^>]*href="\/painel"[^>]*>Voltar ao painel<\/a>/);
  });

  it('pendente: "Gerando a exportação. Avisamos por e-mail quando terminar."', async () => {
    sessao('so_exportar');
    ultima.mockResolvedValue({ id: ID, status: 'pendente', arquivos: null, expiraEm: null });
    expect(texto(await html())).toContain('Gerando a exportação. Avisamos por e-mail quando terminar.');
  });

  it('pronta: um link por arquivo, com o tamanho, para a rota do download', async () => {
    sessao('so_exportar');
    ultima.mockResolvedValue({
      id: ID,
      status: 'pronta',
      expiraEm: new Date('2027-01-06T15:00:00Z'),
      arquivos: [
        { nome: 'agenda.csv', bytes: 2048 },
        { nome: `paciente-${PACIENTE}.zip`, bytes: 3 * 1024 * 1024, patientId: PACIENTE },
      ],
    });
    const h = await html();
    expect(h).toContain(`href="/api/painel/exportacao-completa/${ID}/agenda.csv"`);
    expect(h).toContain(`href="/api/painel/exportacao-completa/${ID}/paciente-${PACIENTE}.zip"`);
    const t = texto(h);
    expect(t).toContain('2 KB');
    expect(t).toContain('3 MB');
    expect(t).toContain('06/01/2027');
  });

  it('(E2-09) em "só exportar", o "Disponíveis até" não passa do último dia do estado', async () => {
    sessao('so_exportar', new Date('2026-12-05T15:00:00Z')); // último dia: 03/01/2027
    ultima.mockResolvedValue({ id: ID, status: 'pronta', expiraEm: new Date('2027-01-06T15:00:00Z'), arquivos: [{ nome: 'agenda.csv', bytes: 2048 }] });
    const t = texto(await html());
    expect(t).toContain('Disponíveis até 03/01/2027.');
    expect(t).not.toContain('06/01/2027');
    sessao('ativa');
    expect(texto(await html())).toContain('Disponíveis até 06/01/2027.');
  });

  it('E3-03: em "só exportar" com o pagamento liberado, o link "Pagar para reabrir o acesso"; sem o Asaas ou com o acesso aberto, não', async () => {
    sessao('so_exportar');
    expect(await html()).not.toContain('Pagar para reabrir');
    doApp.atual = { cfg: { ambiente: 'sandbox', apiKey: 'x', baseUrl: 'http://127.0.0.1:1' }, asaas: null, emProducao: false };
    expect(await html()).toMatch(/<a[^>]*href="\/conta\/pagamento"[^>]*>Pagar para reabrir o acesso<\/a>/);
    sessao('ativa');
    expect(await html()).not.toContain('Pagar para reabrir');
  });
});
