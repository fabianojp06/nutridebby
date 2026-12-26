import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TenantContext } from '@/db/tenant';
import { AREAS_MODELOS_IA, MSG_MODELOS_IA } from '@/modules/ia/constantes';
import type { SituacaoDaArea, SituacaoDasAreas } from '@/modules/ia/modelos-sugeridos';

// US-123 "Gerar" (revisão da T5, Important): a seção dos modelos é a última de Configurações; depois do redirect
// (?modelos=pedido#modelos-ia) a âncora leva a tela até ela e a confirmação "Gerando os modelos de {área}…" recebe o foco.
// 24/12/2026: um cartão por área; a falha aparece só na área dela e o selo vem do que está gravado, não de um aviso geral.
vi.mock('server-only', () => ({}));
const situacao = vi.fn<() => Promise<SituacaoDasAreas>>();
vi.mock('@/modules/ia/modelos-sugeridos', () => ({ situacaoDasAreas: () => situacao() }));
vi.mock('@/app/painel/ia/estado-tarefa', () => ({ EstadoTarefa: () => null }));
vi.mock('./modelos-ia-form', () => ({
  GerarAreaForm: (p: { area: string; rotulo: string; nome: string; desligado: string | null }) => `[Gerar ${p.area}|${p.rotulo}|${p.nome}|${p.desligado ?? ''}]`,
}));

const { ModelosIa, cartaoDaArea } = await import('./modelos-ia');

const ctx = { tenantId: '00000000-0000-4000-8000-000000000001', role: 'nutri' } as TenantContext;
const area = (extra: Partial<SituacaoDaArea> = {}): SituacaoDaArea => ({ geradoEm: null, emAndamento: null, falhou: null, falhouEm: null, pacote: null, ...extra });
const vazia = () => Object.fromEntries(AREAS_MODELOS_IA.map((a) => [a, area()])) as SituacaoDasAreas;
const pacote = (pa: number, pt: number, aa: number, at: number) => ({ geracaoId: '00000000-0000-4000-8000-0000000000aa', planos: { total: pt, aprovados: pa }, anamneses: { total: at, aprovadas: aa } });
const html = async (pedido?: boolean) => renderToStaticMarkup(await ModelosIa({ ctx, fuso: 'America/Sao_Paulo', pedido }));
/** O cartão de uma área (do <article> ao fim dele). */
const cartao = (h: string, a: string) => new RegExp(`<article aria-labelledby="modelos-ia-area-${a}".*?</article>`, 's').exec(h)?.[0] ?? '';

describe('Configurações > Modelos sugeridos pela IA: confirmação do "Gerar modelos"', () => {
  it('a seção tem a âncora do redirect, com margem para o cabeçalho', async () => {
    situacao.mockResolvedValue(vazia());
    expect(await html()).toMatch(/<section id="modelos-ia"[^>]*class="scroll-mt-24 /);
  });

  it('com o pacote em andamento, a confirmação é uma região de status que pode receber foco', async () => {
    const s = vazia();
    s.diabetes.emAndamento = { id: '00000000-0000-4000-8000-000000000009' };
    situacao.mockResolvedValue(s);
    for (const pedido of [true, false]) {
      const h = await html(pedido);
      expect(h).toMatch(/<p tabindex="-1" role="status"><svg aria-hidden="true"[\s\S]*?<\/svg> /);
      expect(h).toContain(`</svg> ${MSG_MODELOS_IA.gerando('Diabetes')}`);
    }
  });

  it('sem pacote em andamento, não há região de status (nada para focar) e os botões estão ligados', async () => {
    situacao.mockResolvedValue(vazia());
    const h = await html(true);
    expect(h).not.toContain('role="status"');
    expect(h).toContain('[Gerar emagrecimento|Gerar modelos|Gerar modelos de Emagrecimento|]');
  });

  it('com um pacote em andamento, os botões ficam desligados e dizem de qual área esperar', async () => {
    const s = vazia();
    s.gestacao.emAndamento = { id: '00000000-0000-4000-8000-000000000009' };
    situacao.mockResolvedValue(s);
    const h = await html();
    expect(h).toContain(`[Gerar diabetes|Gerar modelos|Gerar modelos de Diabetes|${MSG_MODELOS_IA.aguarde('Gestação')}]`);
    expect(h).toContain(`[Gerar gestacao|Gerar modelos|Gerar modelos de Gestação|${MSG_MODELOS_IA.aguarde('Gestação')}]`);
  });
});

describe('cartaoDaArea: a situação vem do que está gravado', () => {
  const antes = new Date('2026-12-22T15:00:00Z');
  const depois = new Date('2026-12-24T14:00:00Z');
  it('nunca gerada', () => expect(cartaoDaArea(area()).situacao).toBe('nunca'));
  it('pronta com modelos sem aprovar → para revisar, com a contagem por tipo', () => {
    expect(cartaoDaArea(area({ geradoEm: antes, pacote: pacote(1, 2, 0, 1) }))).toEqual({ situacao: 'para_revisar', pendentes: 2, planosPendentes: 1, anamnesesPendentes: 1 });
  });
  it('tudo aprovado', () => expect(cartaoDaArea(area({ geradoEm: antes, pacote: pacote(2, 2, 1, 1) })).situacao).toBe('tudo_aprovado'));
  it('falha mais nova que o último pacote pronto → não gerou', () => {
    expect(cartaoDaArea(area({ geradoEm: antes, pacote: pacote(2, 2, 1, 1), falhou: 'resposta_invalida', falhouEm: depois })).situacao).toBe('nao_gerou');
  });
  it('falha sem nunca ter ficado pronta → não gerou', () => expect(cartaoDaArea(area({ falhou: 'credencial_invalida', falhouEm: antes })).situacao).toBe('nao_gerou'));
  it('uma falha ANTIGA não vale mais depois de um pacote pronto mais novo', () => {
    expect(cartaoDaArea(area({ geradoEm: depois, pacote: pacote(0, 2, 0, 1), falhou: 'resposta_invalida', falhouEm: antes })).situacao).toBe('para_revisar');
  });
});

describe('os cartões: cada área mostra só a sua situação', () => {
  it('a falha de uma área não aparece nas outras (o aviso geral acabou)', async () => {
    const s = vazia();
    s.hipertensao = area({ falhou: 'credencial_invalida', falhouEm: new Date('2026-12-22T18:37:00Z') });
    s.diabetes = area({ geradoEm: new Date('2026-12-24T14:05:00Z'), pacote: pacote(0, 2, 0, 1) });
    situacao.mockResolvedValue(s);
    const h = await html();
    expect(cartao(h, 'hipertensao')).toContain('Não gerou');
    expect(cartao(h, 'hipertensao')).toContain('A última tentativa, em 22/12/2026, 15:37, não funcionou.');
    expect(cartao(h, 'hipertensao')).toContain('[Gerar hipertensao|Tentar de novo|Tentar de novo os modelos de Hipertensão|]');
    expect(cartao(h, 'diabetes')).not.toContain('não funcionou');
    expect(cartao(h, 'diabetes')).toContain('Para revisar');
    expect(h).not.toContain('Não foi possível gerar os modelos agora');
  });

  it('para revisar: diz quantos esperam e leva às telas dos modelos (planos e anamnese, só o que falta)', async () => {
    const s = vazia();
    s.gestacao = area({ geradoEm: new Date('2026-12-24T14:03:00Z'), pacote: pacote(1, 2, 1, 1) });
    situacao.mockResolvedValue(s);
    const c = cartao(await html(), 'gestacao');
    expect(c).toContain('1 modelo espera a sua revisão: 1 plano.');
    expect(c).toContain('2 de 3 aprovados.');
    expect(c).toContain('href="/painel/planos/modelos"');
    expect(c).not.toContain('href="/painel/anamnese/modelos"'); // a anamnese já está aprovada
    expect(c).toContain('[Gerar gestacao|Gerar de novo|Gerar de novo os modelos de Gestação|]');
  });

  it('achado da revisão: pacote pronto sem nenhum modelo (apagados/arquivados) não é "Tudo aprovado"', async () => {
    expect(cartaoDaArea(area({ geradoEm: new Date('2026-12-22T15:00:00Z'), pacote: pacote(0, 0, 0, 0) })).situacao).toBe('sem_modelos');
    const s = vazia();
    s.esportiva = area({ geradoEm: new Date('2026-10-16T14:00:00Z'), pacote: pacote(0, 0, 0, 0) });
    situacao.mockResolvedValue(s);
    const c = cartao(await html(), 'esportiva');
    expect(c).toContain('Sem modelos');
    expect(c).toContain(MSG_MODELOS_IA.semModelos);
    expect(c).not.toContain('Tudo aprovado');
    expect(c).not.toContain('href="/painel/');
    expect(c).toContain('[Gerar esportiva|Gerar de novo|Gerar de novo os modelos de Nutrição esportiva|]');
  });

  it('achado da revisão: depois de uma falha, os modelos do pacote anterior que esperam revisão continuam com contagem e atalho', async () => {
    const s = vazia();
    s.diabetes = area({ geradoEm: new Date('2026-12-22T15:00:00Z'), pacote: pacote(0, 2, 1, 1), falhou: 'resposta_invalida', falhouEm: new Date('2026-12-24T14:00:00Z') });
    situacao.mockResolvedValue(s);
    const c = cartao(await html(), 'diabetes');
    expect(c).toContain('Não gerou');
    expect(c).toContain('2 modelos esperam a sua revisão: 2 planos.');
    expect(c).toContain('href="/painel/planos/modelos"');
    expect(c).not.toContain('href="/painel/anamnese/modelos"');
    expect(c).toContain('[Gerar diabetes|Tentar de novo|');
  });

  it('achado da revisão: "Tudo aprovado" só leva ao que existe (só anamnese → só o atalho da anamnese)', async () => {
    const s = vazia();
    s.idosos = area({ geradoEm: new Date('2026-12-22T15:00:00Z'), pacote: pacote(0, 0, 1, 1) });
    s.vegetariana = area({ geradoEm: new Date('2026-12-22T15:00:00Z'), pacote: pacote(2, 2, 0, 0) });
    situacao.mockResolvedValue(s);
    const h = await html();
    expect(cartao(h, 'idosos')).toContain('href="/painel/anamnese/modelos"');
    expect(cartao(h, 'idosos')).not.toContain('href="/painel/planos/modelos"');
    expect(cartao(h, 'vegetariana')).toContain('href="/painel/planos/modelos"');
    expect(cartao(h, 'vegetariana')).not.toContain('href="/painel/anamnese/modelos"');
  });

  it('esperamRevisao: singular e plural', () => {
    expect(MSG_MODELOS_IA.esperamRevisao(3, 2, 1)).toBe('3 modelos esperam a sua revisão: 2 planos e 1 anamnese.');
    expect(MSG_MODELOS_IA.esperamRevisao(1, 0, 1)).toBe('1 modelo espera a sua revisão: 1 anamnese.');
  });
});
