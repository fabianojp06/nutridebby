import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { novoTenant } from '../../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { contents } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { MODELOS_DE_LAMINA, modeloPorId, MSG_LAMINA, RESSALVA_LAMINA, valoresPadrao } from '@/modules/conteudo/lamina-modelos';

// PD-136: a action "Gerar lâmina em PDF" (sessão, consultório, validação, rascunho e fila) e as telas (galeria e formulário,
// por renderToStaticMarkup). A fila é um pg-boss de mentira; o resto é o banco de verdade.
const h = vi.hoisted(() => ({ sessao: null as unknown, enviados: [] as { name: string; data: unknown }[], caminhos: [] as string[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({
  requireNutri: vi.fn(async (caminho: string) => {
    h.caminhos.push(caminho);
    if (!h.sessao) throw new Error('redirect /entrar'); // a recepção e quem não é nutricionista nunca passam do requireNutri
    return h.sessao;
  }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }), notFound: () => { throw new Error('notFound'); } }));
vi.mock('@/jobs/boss', () => ({
  getBoss: async () => ({
    findJobs: async () => [],
    send: async (name: string, data: unknown) => {
      h.enviados.push({ name, data });
      return randomUUID();
    },
  }),
}));
const { gerarLaminaAction } = await import('./actions');
const { Galeria } = await import('./galeria');
const { LaminaForm } = await import('./[modelo]/lamina-form');
const { FaixaDaMarca } = await import('./faixa-da-marca');
const { AvisoDaLamina } = await import('./aviso-da-lamina');

const db = getDb();
afterAll(() => closeDb());

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
async function sessao() {
  const T = await novoTenant(db);
  h.sessao = { ctx: T.ctx, tenant: { nomeExibicao: 'Debby' } };
  h.enviados.length = 0;
  return T;
}

describe('gerarLaminaAction', () => {
  it('cria a orientação em rascunho do consultório da SESSÃO e enfileira; o modelo vem do bind, não do formulário', async () => {
    const T = await sessao();
    const m = modeloPorId('hidratacao')!;
    const r = await gerarLaminaAction('hidratacao', {}, form({ lamina: JSON.stringify({ blocos: valoresPadrao(m) }), modelo: 'trocas', tenantId: randomUUID() }));
    expect(r).toEqual({ gerando: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(h.caminhos.at(-1)).toBe('/painel/conteudos/laminas/hidratacao');
    const [c] = await withTenant(T.ctx, (tx) => tx.select().from(contents).where(eq(contents.id, r.gerando!)), db);
    expect(c).toMatchObject({ tenantId: T.tenantId, tipo: 'orientacao', status: 'rascunho', titulo: 'Beba água ao longo do dia' });
    expect(h.enviados).toEqual([{ name: 'lamina-pdf', data: expect.objectContaining({ tenantId: T.tenantId, contentId: c.id, lamina: expect.objectContaining({ modelo: 'hidratacao' }) }) }]);
  });

  it('validação no servidor: erros por campo; JSON quebrado, grande demais ou ausente → "Formulário inválido."; nada enfileirado', async () => {
    const T = await sessao();
    const m = modeloPorId('trocas')!;
    const v = valoresPadrao(m) as Record<string, { texto: string }>;
    v.titulo.texto = '';
    expect(await gerarLaminaAction('trocas', {}, form({ lamina: JSON.stringify({ blocos: v }) }))).toEqual({ erros: { titulo: MSG_LAMINA.tituloObrigatorio } });
    expect(await gerarLaminaAction('trocas', {}, form({ lamina: '{quebrado' }))).toEqual({ erros: { geral: MSG_LAMINA.formulario } });
    expect(await gerarLaminaAction('trocas', {}, form({ lamina: JSON.stringify({ x: 'a'.repeat(70_000) }) }))).toEqual({ erros: { geral: MSG_LAMINA.formulario } });
    expect(await gerarLaminaAction('trocas', {}, form({}))).toEqual({ erros: { geral: MSG_LAMINA.formulario } });
    expect(await gerarLaminaAction('nao-existe', {}, form({ lamina: '{}' }))).toEqual({ erros: { geral: MSG_LAMINA.naoEncontrado } });
    expect(h.enviados).toEqual([]);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(contents), db)).toHaveLength(0);
  });

  it('sem a sessão de nutricionista (recepção, paciente, sem login): o requireNutri barra antes de tudo', async () => {
    h.sessao = null;
    h.enviados.length = 0;
    await expect(gerarLaminaAction('trocas', {}, form({ lamina: JSON.stringify({ blocos: valoresPadrao(modeloPorId('trocas')!) }) }))).rejects.toThrow('redirect');
    expect(h.enviados).toEqual([]);
  });
});

/** Todo `id` de campo tem um <label for>; nenhum `outline-none`; todo botão e link de ação com o alvo de 44 px. */
function conferirAcessibilidade(html: string) {
  expect(html).not.toContain('outline-none');
  const ids = [...html.matchAll(/<(?:input|textarea)(?![^>]*type="hidden")[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  expect(ids.length).toBeGreaterThan(0);
  for (const id of ids) expect(html, `rótulo de ${id}`).toContain(`for="${id}"`);
  for (const b of html.match(/<button[^>]*>/g) ?? []) expect(b, b).toMatch(/min-h-11/);
}

describe('telas', () => {
  it('galeria: os 7 modelos como links para a edição, com o ícone escondido do leitor de tela e o texto de ajuda', () => {
    const html = renderToStaticMarkup(createElement(Galeria));
    expect(html).toContain(`<h1 class="font-titulo text-2xl font-semibold">${MSG_LAMINA.galeria}</h1>`);
    for (const m of MODELOS_DE_LAMINA) {
      expect(html).toContain(`href="/painel/conteudos/laminas/${m.id}"`);
      expect(html).toContain(m.nome);
    }
    expect((html.match(/aria-hidden="true"/g) ?? []).length).toBe(7);
    expect(html).toContain('Configurações &gt; Perfil e marca');
    expect(html).toContain(RESSALVA_LAMINA);
    expect((html.match(/min-h-11/g) ?? []).length).toBe(7);
    expect(html).not.toContain('outline-none');
  });

  it('formulário de cada modelo: um editor por bloco com os textos padrão, rótulos, dicas de limite, botões de 44 px e o JSON oculto', () => {
    for (const m of MODELOS_DE_LAMINA) {
      const html = renderToStaticMarkup(createElement(LaminaForm, { modeloId: m.id, acao: async () => ({}) }));
      conferirAcessibilidade(html);
      expect(html, m.id).toContain('name="lamina"');
      expect(html, m.id).toContain(MSG_LAMINA.gerar);
      expect(html, m.id).toContain(MSG_LAMINA.restaurar);
      expect(html, m.id).toContain('role="status"');
      expect(html, m.id).toContain('role="alert"');
      expect(html, m.id).toContain((m.blocos[0].padrao as { texto: string }).texto);
      for (const b of m.blocos) if (['lista', 'destaque', 'tabela', 'grade', 'quadro', 'anotacoes'].includes(b.tipo)) expect(html, `${m.id}/${b.id}`).toContain(`<legend class="px-1 font-semibold">${b.rotulo}</legend>`);
    }
    const lista = renderToStaticMarkup(createElement(LaminaForm, { modeloId: 'orientacao-geral', acao: async () => ({}) }));
    expect(lista).toContain('aria-label="Subir o item 1"');
    expect(lista).toContain('aria-label="Remover o item 2"');
    expect(lista).toContain(MSG_LAMINA.adicionarItem);
    expect(lista).toContain('Até 160 caracteres.');
    const marcadores = renderToStaticMarkup(createElement(LaminaForm, { modeloId: 'hidratacao', acao: async () => ({}) }));
    expect(marcadores).toContain(MSG_LAMINA.marcadores(1));
    const grade = renderToStaticMarkup(createElement(LaminaForm, { modeloId: 'rotina-da-semana', acao: async () => ({}) }));
    expect(grade).toContain('Seg (Café da manhã)');
    expect(grade).toContain(MSG_LAMINA.adicionarLinha);
  });

  it('prévia da faixa: a cor do consultório com o texto pela luminância; sem cor, a do produto', () => {
    const clara = renderToStaticMarkup(createElement(FaixaDaMarca, { nome: 'Debby', nutricionista: 'Débora', crn: 'CRN-4 1', cor: '#f6d55c', temLogo: false }));
    expect(clara).toContain('background-color:#f6d55c;color:#1b2420');
    expect(clara).toContain('Débora · CRN-4 1');
    expect(clara).toContain('Sem logo');
    const padrao = renderToStaticMarkup(createElement(FaixaDaMarca, { nome: 'Debby', nutricionista: null, crn: null, cor: null, temLogo: true }));
    expect(padrao).toContain('background-color:#1d6b5a;color:#ffffff');
  });

  it('a lista de Conteúdos tem o botão "Criar lâmina com a marca"; a página do conteúdo mostra o "Gerando…" e o aviso de pronta', () => {
    const lista = readFileSync('src/app/painel/conteudos/page.tsx', 'utf8');
    expect(lista).toContain('href="/painel/conteudos/laminas"');
    expect(lista).toContain('MSG_LAMINA.criar');
    expect(MSG_LAMINA.criar).toBe('Criar lâmina com a marca');
    const pagina = readFileSync('src/app/painel/conteudos/[id]/page.tsx', 'utf8');
    expect(pagina).toContain('<AvisoDaLamina contentId={c.id} estado={lamina.estado} modelo={lamina.modelo}');
  });

  it('aviso na página do conteúdo: gerando (status), não coube/cota/falhou (alerta + volta ao modelo), pronta só vindo da tela da lâmina', () => {
    const id = randomUUID();
    const html = (estado: Parameters<typeof AvisoDaLamina>[0]['estado'], modelo: 'trocas' | null = 'trocas', pronta = false) =>
      renderToStaticMarkup(createElement(AvisoDaLamina, { contentId: id, estado, modelo, pronta }));
    expect(html('gerando')).toContain(`role="status"`);
    expect(html('gerando')).toContain(MSG_LAMINA.gerando);
    for (const [estado, msg] of [['nao_coube', MSG_LAMINA.naoCoube], ['cota', MSG_LAMINA.cota], ['falhou', MSG_LAMINA.falhou]] as const) {
      const h = html(estado);
      expect(h, estado).toContain(`<p role="alert" class="text-erro">${MSG_LAMINA.rascunhoSemPdf} ${msg}</p>`);
      expect(h, estado).toContain('href="/painel/conteudos/laminas/trocas"');
      expect(h, estado).toContain(MSG_LAMINA.voltarAoModelo);
      expect(h, estado).toMatch(/min-h-11/);
    }
    expect(html('falhou', null)).not.toContain('href=');
    expect(html('pronto', 'trocas', true)).toContain(MSG_LAMINA.pronta);
    expect(html('pronto')).toBe('');
    expect(html('nenhum')).toBe('');
  });

  it('quadro e anotações: só os títulos se editam, com a explicação das linhas em branco', () => {
    const sup = renderToStaticMarkup(createElement(LaminaForm, { modeloId: 'suplementos', acao: async () => ({}) }));
    expect(sup).toContain(MSG_LAMINA.emBranco(4));
    expect(sup).toContain('Título da coluna 1');
    expect(sup).not.toContain('(linha 1)');
    const depois = renderToStaticMarkup(createElement(LaminaForm, { modeloId: 'depois-da-consulta', acao: async () => ({}) }));
    expect(depois).toContain(MSG_LAMINA.emBranco(7));
    expect(depois).toContain('Título das anotações');
  });
});
