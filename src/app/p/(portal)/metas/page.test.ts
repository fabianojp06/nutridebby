import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG_METAS } from '@/modules/metas/constantes';
import type { MinhasMetas } from '@/modules/metas/paciente';
import { chaveDoRegistro } from '@/modules/metas/constantes';
import { AtualizarAoVoltar } from '../inicio/atualizar-ao-voltar';
import { ListaDeMetas } from './lista-de-metas';
import { comAviso, enviarRegistro, SEM_AVISOS, valorDepois } from './registro-do-dia';

/**
 * Plano 27, Tarefa 8 (US-529, RN-548, §6.2): "Minhas metas" (estrutura, no padrão `renderToStaticMarkup`) e a tradução da
 * resposta da rota do registro no texto da tela (status, recusa da sessão, meta encerrada e falha de rede), com o botão
 * voltando ao estado anterior.
 */
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/paciente-session', () => ({ requirePaciente: async () => ({ ctx: {}, tenant: { fuso: 'America/Sao_Paulo' } }) }));
const estado = vi.hoisted(() => ({ minhas: { hoje: '2026-11-24', metas: [] } as MinhasMetas }));
vi.mock('@/modules/metas/paciente', () => ({ minhasMetas: async () => estado.minhas }));
const { default: MinhasMetasPagina, metadata } = await import('./page');

const M = MSG_METAS.portal;
const HOJE = '2026-11-24';
const pagina = async () => renderToStaticMarkup(await MinhasMetasPagina());
/** Os elementos de um tipo na árvore que a página devolve (sem renderizar: a `key` e as props ficam à vista). */
type No = { type: unknown; key: string | null; props: { children?: unknown; [k: string]: unknown } };
const achar = (n: unknown, tipo: unknown): No[] => {
  if (Array.isArray(n)) return n.flatMap((x) => achar(x, tipo));
  if (!n || typeof n !== 'object' || !('props' in n)) return [];
  const el = n as No;
  return [...(el.type === tipo ? [el] : []), ...achar(el.props.children, tipo)];
};
const umaMeta = (o: Partial<MinhasMetas['metas'][number]> = {}): MinhasMetas['metas'][number] => ({
  id: 'm1', titulo: 'Beber água', comoFazer: null, hoje: null, ontem: null, ontemAntesDoInicio: false, anteriores: [], ...o,
});

describe('/p/metas — Minhas metas (US-529, RN-548)', () => {
  beforeEach(() => {
    estado.minhas = { hoje: '2026-11-24', metas: [] };
  });

  it('sem meta ativa: "Nenhuma meta ativa no momento.", sem a dica; "Voltar para Hoje"; <title> fixo', async () => {
    const html = await pagina();
    expect(html).toMatch(/<h1[^>]*>Minhas metas<\/h1>/);
    expect(html).toContain(`>${M.vazio}</p>`);
    expect(html).toMatch(/<p class="[^"]*\bbg-cartao\b[^"]*">Nenhuma meta/);
    expect(html).not.toContain(M.dica);
    expect(html).toContain('<a aria-label="Voltar para Hoje" class="inline-flex size-11 shrink-0 items-center justify-center rounded-full" href="/p/inicio">');
    expect(metadata).toEqual({ title: 'Minhas metas' });
  });

  it('com metas: a dica, o título (h2) e o "Como fazer", hoje e ontem em grupos com o nome da meta e do dia, os 5 anteriores em leitura', async () => {
    estado.minhas = {
      hoje: '2026-11-24',
      metas: [
        {
          id: 'm1', titulo: 'Beber 2 L de água', comoFazer: 'Uma garrafa\nna mesa', hoje: null, ontem: false, ontemAntesDoInicio: false,
          anteriores: [
            { dia: '2026-11-18', estado: 'antes_do_inicio' }, { dia: '2026-11-19', estado: 'sem_registro' }, { dia: '2026-11-20', estado: 'cumpriu' },
            { dia: '2026-11-21', estado: 'nao_cumpriu' }, { dia: '2026-11-22', estado: 'cumpriu' },
          ],
        },
        { id: 'm2', titulo: 'Dormir cedo', comoFazer: null, hoje: true, ontem: null, ontemAntesDoInicio: true, anteriores: [] },
      ],
    };
    const html = await pagina();
    expect(html).toMatch(new RegExp(`<p class="[^"]*">${M.dica}</p>`));
    expect(html).toMatch(/<h2 id="meta-m1"[^>]*>Beber 2 L de água<\/h2>/);
    expect(html).toContain('Uma garrafa\nna mesa');
    expect(html).toContain('<div role="group" aria-labelledby="meta-m1 meta-m1-hoje"');
    expect(html).toContain('<div role="group" aria-labelledby="meta-m1 meta-m1-ontem"');
    expect(html).toMatch(/<p id="meta-m1-hoje"[^>]*>Hoje<\/p>/);
    expect(html).toMatch(/<p id="meta-m1-ontem"[^>]*>Ontem<\/p>/);
    // ontem marcado "Não cumpri"; a segunda meta: hoje "Cumpri" e ontem "Antes do início", sem botões
    const pressionados = [...html.matchAll(/aria-pressed="true"[^>]*>(?:<svg aria-hidden="true" data-icone="marcado"[\s\S]*?<\/svg>)?([^<]*)<\/button>/g)].map((m) => m[1]);
    expect(pressionados).toEqual(['Não cumpri', 'Cumpri']);
    expect(html).not.toContain('meta-m2-ontem');
    expect(html).toMatch(/<span class="font-medium">Ontem<\/span>: Antes do início/);
    const ol = /<ol aria-label="Dias anteriores"[\s\S]*?<\/ol>/.exec(html)![0];
    // o ícone de cada dia em SVG escondido (não em caractere: o axe deixa o símbolo em "incomplete" no contraste), o estado em texto
    expect([...ol.matchAll(/<li[^>]*><svg aria-hidden="true" data-icone="([^"]*)"[\s\S]*?<\/svg>([^<]*)<\/li>/g)].map((m) => [m[1], m[2]])).toEqual([
      ['antes_do_inicio', '18/11: Antes do início'], ['sem_registro', '19/11: Sem registro'], ['cumpriu', '20/11: Cumpriu'], ['nao_cumpriu', '21/11: Não cumpriu'], ['cumpriu', '22/11: Cumpriu'],
    ]);
    // as regiões de erro e de status de cada meta, no item dela, logo depois dos dois dias (perto do botão tocado, não no fim
    // da tela), montadas vazias até o toque (o outro status da página é o selo "sem internet" do cabeçalho)
    const main = html.split('<main')[1];
    expect(main.match(/role="status"/g)).toHaveLength(2);
    expect(main.match(/role="alert"/g)).toHaveLength(2);
    const avisos = /<div><p role="alert"[^>]*><\/p><p role="status"[^>]*><\/p><\/div>/;
    const itens = main.split('<li class="space-y-3').slice(1);
    expect(itens).toHaveLength(2);
    expect(itens[0]).toMatch(new RegExp(`aria-labelledby="meta-m1 meta-m1-ontem"[\\s\\S]*${avisos.source}<ol aria-label="Dias anteriores"`));
    expect(itens[1]).toMatch(new RegExp(`Antes do início</p>${avisos.source}<ol aria-label="Dias anteriores"`));
    expect(main).not.toMatch(/role="status"[^>]*><\/p>(?:<\/div>)?<\/main>/);
  });
});

describe('/p/metas — a tela na volta e na virada do dia (T8d, revisão final do PR 3)', () => {
  it('atualiza ao voltar ao primeiro plano (AtualizarAoVoltar, como Hoje) e passa à lista o dia que leu', async () => {
    estado.minhas = { hoje: HOJE, metas: [umaMeta()] };
    const arvore = await MinhasMetasPagina();
    expect(achar(arvore, AtualizarAoVoltar)).toHaveLength(1);
    const [lista] = achar(arvore, ListaDeMetas);
    expect(lista.props.hoje).toBe(HOJE);
    // sem meta também: a volta traz a meta que a nutricionista acabou de dar
    estado.minhas = { hoje: HOJE, metas: [] };
    expect(achar(await MinhasMetasPagina(), AtualizarAoVoltar)).toHaveLength(1);
  });

  it('a `key` da lista muda com o dia que o servidor leu e com os valores (o refresh da volta remonta a tela; o toque, não)', async () => {
    const chave = async (minhas: MinhasMetas) => {
      estado.minhas = minhas;
      const [lista] = achar(await MinhasMetasPagina(), ListaDeMetas);
      return lista.key;
    };
    const base = await chave({ hoje: HOJE, metas: [umaMeta({ hoje: true })] });
    expect(base).toBe(chaveDoRegistro(HOJE, [umaMeta({ hoje: true })]));
    // o dia virou com os mesmos valores lidos (a tela marcada localmente não remontaria só pelos valores): outra chave
    expect(await chave({ hoje: '2026-11-25', metas: [umaMeta({ hoje: true })] })).not.toBe(base);
    expect(await chave({ hoje: HOJE, metas: [umaMeta({ hoje: false })] })).not.toBe(base);
    expect(await chave({ hoje: HOJE, metas: [umaMeta({ hoje: true, ontem: true })] })).not.toBe(base);
    expect(await chave({ hoje: HOJE, metas: [umaMeta({ hoje: true })] })).toBe(base);
  });
});

describe('chaveDoRegistro (a chave das telas de registro do portal)', () => {
  it('o dia e cada meta com hoje e ontem; a do card de Hoje (sem ontem) também muda com o dia', () => {
    expect(chaveDoRegistro('2026-11-24', [{ id: 'm1', hoje: true, ontem: null }, { id: 'm2', hoje: null, ontem: false }])).toBe('2026-11-24|m1:true:null,m2:null:false');
    expect(chaveDoRegistro('2026-11-24', [{ id: 'm1', hoje: null }])).not.toBe(chaveDoRegistro('2026-11-25', [{ id: 'm1', hoje: null }]));
    expect(chaveDoRegistro('2026-11-24', [])).toBe('2026-11-24|');
  });
});

describe('enviarRegistro e valorDepois (§6.2: status, recusa e falha; o botão volta ao estado anterior)', () => {
  const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });
  const com = (r: Response | Error) => vi.fn(async () => (r instanceof Error ? Promise.reject(r) : r)) as unknown as typeof fetch;

  it('manda `quando`, `cumprida` e o `hoje` que a tela leu (só a guarda da virada: o dia gravado sai do banco), por POST, à rota da meta', async () => {
    const f = com(resposta(200, { ok: true }));
    await enviarRegistro({ metaId: 'm1', quando: 'ontem', cumprida: false, hoje: HOJE }, '/p/metas', f);
    expect(f).toHaveBeenCalledWith('/api/p/metas/m1', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"quando":"ontem","cumprida":false,"hoje":"2026-11-24"}' });
  });

  it('T8d: 409 com `motivo: "dia_virou"` → "O dia virou. Confira as metas de hoje." (não o da meta encerrada); o botão volta', async () => {
    const r = await enviarRegistro({ metaId: 'm1', quando: 'hoje', cumprida: true, hoje: HOJE }, '/p/metas', com(resposta(409, { erro: M.diaVirou, motivo: 'dia_virou' })));
    expect(r).toEqual({ ok: false, erro: 'O dia virou. Confira as metas de hoje.', link: null });
    expect(valorDepois(true, true, r)).toBe(true);
    expect(valorDepois(null, true, r)).toBeNull();
  });

  it('200 → "Registrado: cumpriu hoje." (e os outros três); o valor pedido fica', async () => {
    expect(await enviarRegistro({ metaId: 'm1', quando: 'hoje', cumprida: true, hoje: HOJE }, '/p/inicio', com(resposta(200, { ok: true })))).toEqual({ ok: true, status: 'Registrado: cumpriu hoje.' });
    expect(await enviarRegistro({ metaId: 'm1', quando: 'hoje', cumprida: false, hoje: HOJE }, '/p/inicio', com(resposta(200, { ok: true })))).toEqual({ ok: true, status: 'Registrado: não cumpriu hoje.' });
    expect(await enviarRegistro({ metaId: 'm1', quando: 'ontem', cumprida: true, hoje: HOJE }, '/p/metas', com(resposta(200, { ok: true })))).toEqual({ ok: true, status: 'Registrado: cumpriu ontem.' });
    expect(await enviarRegistro({ metaId: 'm1', quando: 'ontem', cumprida: false, hoje: HOJE }, '/p/metas', com(resposta(200, { ok: true })))).toEqual({ ok: true, status: 'Registrado: não cumpriu ontem.' });
    expect(valorDepois(null, true, { ok: true, status: 'x' })).toBe(true);
  });

  it('sem rede, 5xx ou 400 → "Não foi possível registrar. Confira a internet e tente de novo."; o botão volta ao estado anterior', async () => {
    for (const r of [new TypeError('Failed to fetch'), resposta(500, {}), resposta(400, { erro: M.falha }), new Response('<html>', { status: 502 })]) {
      const res = await enviarRegistro({ metaId: 'm1', quando: 'hoje', cumprida: true, hoje: HOJE }, '/p/inicio', com(r));
      expect(res).toEqual({ ok: false, erro: M.falha, link: null });
      expect(valorDepois(false, true, res)).toBe(false);
      expect(valorDepois(null, true, res)).toBeNull();
    }
  });

  it('sessão vencida (401) → a mensagem da sessão com "Entrar" voltando à tela; 403 de vínculo → "Escolher nutricionista"', async () => {
    const r = await enviarRegistro({ metaId: 'm1', quando: 'hoje', cumprida: true, hoje: HOJE }, '/p/inicio', com(resposta(401, { erro: 'Sessão expirada. Entre de novo.' })));
    expect(r).toEqual({ ok: false, erro: 'Sessão expirada. Entre de novo.', link: { href: '/entrar?volta=%2Fp%2Finicio', texto: 'Entrar' } });
    expect(valorDepois(null, true, r)).toBeNull();
    const e = await enviarRegistro({ metaId: 'm1', quando: 'hoje', cumprida: true, hoje: HOJE }, '/p/metas', com(resposta(403, { erro: 'Acesso negado', motivo: 'escolher' })));
    expect(e).toMatchObject({ ok: false, link: { texto: 'Escolher nutricionista' } });
    // a recusa de origem (`{ erros }`) não é de sessão: a falha
    expect(await enviarRegistro({ metaId: 'm1', quando: 'hoje', cumprida: true, hoje: HOJE }, '/p/metas', com(resposta(403, { erros: { geral: 'Acesso negado' } })))).toEqual({ ok: false, erro: M.falha, link: null });
  });

  it('meta encerrada (409) ou de outro (404) → "Esta meta não está mais ativa."; o botão volta', async () => {
    for (const s of [409, 404]) {
      const r = await enviarRegistro({ metaId: 'm1', quando: 'ontem', cumprida: false, hoje: HOJE }, '/p/metas', com(resposta(s, { erro: M.naoAtiva })));
      expect(r).toEqual({ ok: false, erro: 'Esta meta não está mais ativa.', link: null });
      expect(valorDepois(true, false, r)).toBe(true);
    }
  });
});

describe('comAviso (o aviso fica na meta tocada, perto do botão)', () => {
  it('grava o resultado só na meta tocada e como o último da tela; o toque novo volta a SEM_AVISOS', () => {
    const falha = { ok: false as const, erro: M.falha, link: null };
    const ok = { ok: true as const, status: M.registrado(true, 'hoje') };
    const a = comAviso(SEM_AVISOS, 'm2', falha);
    expect(a).toEqual({ porMeta: { m2: falha }, ultimo: falha });
    // duas respostas em voo (metas diferentes): cada uma no seu item; o último é o que chegou por último
    expect(comAviso(a, 'm1', ok)).toEqual({ porMeta: { m2: falha, m1: ok }, ultimo: ok });
    expect(SEM_AVISOS).toEqual({ porMeta: {}, ultimo: null });
  });
});
