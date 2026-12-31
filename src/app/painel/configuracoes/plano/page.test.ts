import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../../../test/planos';

/**
 * Planos e Cobrança, E1-06 (spec §2 e §4): a tela "Plano e cobrança", só leitura, com o banco de verdade — o estado, o plano,
 * o que ele inclui, o uso (pacientes ativos) e o preço (nunca para conta isenta).
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown }, recusa: false }));
vi.mock('server-only', () => ({}));
const requireNutri = vi.hoisted(() => vi.fn());
vi.mock('@/lib/tenant-session', () => ({ requireNutri }));
// E3-03: o Asaas do app (padrão: não configurado, como no CI); o teste do link troca por um sandbox inventado
const doApp = vi.hoisted(() => ({ atual: null as null | { cfg: unknown; asaas: null; emProducao: boolean } }));
vi.mock('@/modules/cobranca/pagamento', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/cobranca/pagamento')>();
  return { ...real, asaasDoApp: () => doApp.atual ?? { cfg: null, asaas: null, emProducao: false } };
});

// BB-12: com ou sem plano no ar na Biblioteca NutriDeby (o banco é partilhado entre os arquivos, por isso o mock)
const biblioteca = vi.hoisted(() => ({ aberta: true }));
vi.mock('@/modules/biblioteca/consulta', () => ({ bibliotecaAberta: async () => biblioteca.aberta }));

const { default: PlanoPage } = await import('./page');
const { closeDb } = await import('@/db/client');
const { CATALOGO } = await import('@/modules/planos/catalogo');
const { FUSO_DA_COBRANCA } = await import('@/modules/assinatura/maquina');
const { formatarData, hojeNoFuso, somarDias } = await import('@/modules/pacientes/datas');

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

requireNutri.mockImplementation(async () => {
  if (sessao.recusa) throw new Error('NEXT_REDIRECT');
  return sessao.atual;
});

type Estado = Parameters<typeof definirAssinaturaDeTeste>[2];
type PlanoId = Parameters<typeof definirAssinaturaDeTeste>[3];

async function tenant(estado: Estado, plano: PlanoId, ativos = 0, estadoEm?: Date): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  await definirAssinaturaDeTeste(app.db, T.tenantId, estado, plano);
  for (let i = 0; i < ativos; i++) await novoPaciente(app.db, T.ctx);
  sessao.recusa = false;
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant, plano, assinaturaEstado: estado, ...(estadoEm ? { assinaturaEstadoEm: estadoEm } : {}) } };
  return T;
}
const html = async () => renderToStaticMarkup(await PlanoPage());
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/[ \t\n]+/g, ' ');

describe('/painel/configuracoes/plano (E1-06)', () => {
  it('isenta: "Isento de cobrança", a lista do Consultório Completo, o uso e nenhum preço', async () => {
    await tenant('isenta', null, 2);
    const h = await html();
    const t = texto(h);
    expect(h).toMatch(/<h1[^>]*>Plano e cobrança<\/h1>/);
    expect(t).toContain('Isento de cobrança');
    expect(t).toContain('Seu consultório não paga pelo NutriDeby.');
    expect(t).toContain('Consultório Completo');
    for (const item of CATALOGO.completo.inclui) expect(t).toContain(item);
    expect(t).toContain('2 pacientes ativos');
    expect(t).not.toContain('R$');
    expect(t).not.toMatch(/por mês|por ano/);
  });

  it('ativa/essencial com 22 ativos: o uso "22 de 30", a lista do Essencial e os dois preços', async () => {
    await tenant('ativa', 'essencial', 22);
    const t = texto(await html());
    expect(t).toContain('Essencial');
    expect(t).toContain('22 de 30 pacientes ativos');
    for (const item of CATALOGO.essencial.inclui) expect(t).toContain(item);
    expect(t).toContain('R$ 49,90 por mês ou R$ 499 por ano');
    expect(t).not.toContain('Seu consultório não paga');
    expect(t).toContain('Para mudar de plano, fale com o suporte do NutriDeby.'); // o convite das telas bloqueadas chega a um caminho
  });

  it.each([[true], [false]])('BB-12: biblioteca aberta = %s decide se o Essencial anuncia a biblioteca; o resto da lista fica', async (aberta) => {
    biblioteca.aberta = aberta;
    try {
      await tenant('ativa', 'essencial');
      const itens = [...(await html()).matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]);
      expect(itens).toEqual(CATALOGO.essencial.inclui.filter((i) => aberta || i !== 'Biblioteca de planos alimentares'));
      expect(itens.includes('Biblioteca de planos alimentares')).toBe(aberta);
    } finally {
      biblioteca.aberta = true;
    }
  });

  it('ativa/consultorio: sem teto de pacientes, a lista do Consultório e o preço dele', async () => {
    await tenant('ativa', 'consultorio', 1);
    const t = texto(await html());
    expect(t).toContain('1 paciente ativo');
    expect(t).not.toContain(' de 30');
    expect(t).toContain('Rascunho de plano com IA');
    expect(t).toContain('R$ 89,90 por mês ou R$ 899 por ano');
  });

  it('pausada sem plano: "Pausado", a lista do Completo e nenhum preço', async () => {
    await tenant('pausada', null);
    const t = texto(await html());
    expect(t).toContain('Pausado');
    for (const item of CATALOGO.completo.inclui) expect(t).toContain(item);
    expect(t).not.toContain('R$');
  });

  it('só_exportar: nada incluído e nenhum preço', async () => {
    await tenant('so_exportar', null);
    const t = texto(await html());
    expect(t).toContain('Somente exportar');
    expect(t).not.toContain('Agenda');
    expect(t).not.toContain('R$');
  });

  it('teste no dia 18: "Teste até {dia 30}. Faltam 12 dias."', async () => {
    const hoje = hojeNoFuso(FUSO_DA_COBRANCA);
    const inicio = new Date(`${somarDias(hoje, -18)}T15:00:00Z`);
    await tenant('teste', null, 0, inicio);
    expect(texto(await html())).toContain(`Teste até ${formatarData(somarDias(hoje, 12))}. Faltam 12 dias.`);
  });

  // E2-09 (revisão, rev1 nº3): o singular, o último dia e o fim do teste, como a faixa do painel
  it.each([
    [0, (hoje: string) => `Teste até ${formatarData(somarDias(hoje, 30))}. Faltam 30 dias.`],
    [29, (hoje: string) => `Teste até ${formatarData(somarDias(hoje, 1))}. Falta 1 dia.`],
    [30, () => 'Hoje é o último dia do teste.'],
    [31, (hoje: string) => `O teste terminou em ${formatarData(somarDias(hoje, -1))}.`],
  ])('teste no dia %i', async (dia, esperado) => {
    const hoje = hojeNoFuso(FUSO_DA_COBRANCA);
    await tenant('teste', null, 0, new Date(`${somarDias(hoje, -dia)}T15:00:00Z`));
    const t = texto(await html());
    expect(t).toContain(esperado(hoje));
    expect(t).not.toMatch(/Faltam [01] dias/);
  });

  it('E3-03: com o pagamento liberado, o link "Pagar ou trocar de plano" no lugar do suporte; isenta e sandbox em produção fora da lista, não', async () => {
    const sandbox = { ambiente: 'sandbox', apiKey: 'x', baseUrl: 'http://127.0.0.1:1' };
    doApp.atual = { cfg: sandbox, asaas: null, emProducao: false };
    try {
      await tenant('ativa', 'essencial', 1);
      let h = await html();
      expect(h).toMatch(/<a[^>]*href="\/conta\/pagamento"[^>]*>Pagar ou trocar de plano<\/a>/);
      expect(texto(h)).not.toContain('fale com o suporte');
      await tenant('isenta', null);
      expect(await html()).not.toContain('Pagar ou trocar de plano');
      doApp.atual = { cfg: sandbox, asaas: null, emProducao: true };
      await tenant('ativa', 'essencial', 1);
      h = await html();
      expect(h).not.toContain('Pagar ou trocar de plano');
      expect(texto(h)).toContain('Para mudar de plano, fale com o suporte do NutriDeby.');
    } finally {
      doApp.atual = null;
    }
  });

  it('a recepção não abre: o requireNutri recusa e a página propaga', async () => {
    sessao.recusa = true;
    await expect(PlanoPage()).rejects.toThrow('NEXT_REDIRECT');
    expect(requireNutri).toHaveBeenLastCalledWith('/painel/configuracoes/plano');
  });

  it('conta de outro consultório não entra na contagem', async () => {
    await tenant('ativa', 'essencial', 3);
    await tenant('ativa', 'essencial', 1);
    expect(texto(await html())).toContain('1 de 30 pacientes ativos');
  });
});
