import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../../test/pacientes';

/** Plano 27, Tarefa 7a (US-527, RN-545; spec §6.2 "Modelos de metas"): as telas da biblioteca de metas com o banco de verdade. */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('./actions', () => ({ salvarModeloMetaAction: vi.fn(), arquivarModeloMetaAction: vi.fn(), incluirSugestoesAction: vi.fn() }));
vi.mock('@/components/confirmar-botao', () => ({
  ConfirmarBotao: ({ mensagem, rotulo, children }: { mensagem: string; rotulo?: string; children: string }) => `[ConfirmarBotao ${mensagem} | ${rotulo} | ${children}]`,
}));

const { default: Lista } = await import('./page');
const { default: Novo } = await import('./novo/page');
const { default: Editar } = await import('./[modeloId]/page');
const { closeDb } = await import('@/db/client');
const { MSG_METAS } = await import('@/modules/metas/constantes');
const { arquivarModeloMeta, incluirSugestoes, listarModelosMeta, salvarModeloMeta } = await import('@/modules/metas/modelos');

const M = MSG_METAS.modelos;
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

async function tenant(): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
  return T;
}
const lista = async (sp: Record<string, string> = {}) => renderToStaticMarkup(await Lista({ searchParams: Promise.resolve(sp) } as never));
const editar = async (id: string) => renderToStaticMarkup(await Editar({ params: Promise.resolve({ modeloId: id }) } as never));
const linhas = (h: string) => [...h.matchAll(/<li[^>]*>(?:(?!<\/li>)[\s\S])*<\/li>/g)].map((m) => m[0]);
const tag = (h: string, id: string) => new RegExp(`<(?:input|select|textarea)[^>]*id="${id}"[^>]*>`).exec(h)?.[0] ?? '';
const BOTAO_INCLUIR = /<button[^>]*data-guia="metas-incluir-sugestoes"[^>]*>Incluir sugestões<\/button>/;

describe('/painel/metas (US-527, RN-545)', () => {
  it('os textos da §6.2 nas constantes', () => {
    expect(MSG_METAS.configuracoes).toEqual({ titulo: 'Modelos de metas', texto: 'Metas prontas para dar aos pacientes.' });
    expect(M.titulo).toBe('Modelos de metas');
    expect(M.novo).toBe('Novo modelo');
    expect(M.incluirSugestoes).toBe('Incluir sugestões');
    expect(M.dica).toBe('Sugestões gerais: ajuste cada meta ao paciente antes de atribuir.');
    expect(M.salvo).toBe('Modelo salvo.');
    expect(M.arquivado).toBe('Modelo arquivado.');
    expect(M.vazio).toBe('Nenhum modelo de meta. Toque em Novo modelo ou em Incluir sugestões.');
    expect(M.tituloRepetido).toBe('Já existe um modelo com este título.');
    expect([M.meta, M.comoFazer, M.categoria, M.sugerirLembrete]).toEqual(['Meta', 'Como fazer', 'Categoria', 'Sugerir lembrete']);
  });

  it('sem nenhum modelo: h1, a dica fixa, "Novo modelo" e "Incluir sugestões" com os alvos do guia, e o vazio da §6.2; nenhum aviso', async () => {
    await tenant();
    const h = await lista();
    expect(h).toContain('<h1 class="font-titulo text-2xl font-semibold">Modelos de metas</h1>');
    expect(h).toContain('<p class="text-suave">Sugestões gerais: ajuste cada meta ao paciente antes de atribuir.</p>');
    expect(h).toMatch(/<a[^>]*href="\/painel\/metas\/novo"[^>]*data-guia="metas-novo"[^>]*>Novo modelo<\/a>|<a[^>]*data-guia="metas-novo"[^>]*href="\/painel\/metas\/novo"[^>]*>Novo modelo<\/a>/);
    expect(h).toMatch(BOTAO_INCLUIR);
    expect(h).toContain('<p class="text-suave">Nenhum modelo de meta. Toque em Novo modelo ou em Incluir sugestões.</p>');
    expect(h).not.toContain('role="status"');
    expect(linhas(h)).toEqual([]);
  });

  it('depois de "Incluir sugestões": as 6 na lista com a categoria em texto, "Editar" e "Arquivar" (com confirmação); o botão e o vazio somem; a dica continua', async () => {
    const T = await tenant();
    await incluirSugestoes(T.ctx, app.db);
    const h = await lista();
    expect(h).not.toMatch(BOTAO_INCLUIR);
    expect(h).not.toContain('Incluir sugestões</button>');
    expect(h).not.toContain(M.vazio);
    expect(h).toContain(M.dica);
    const ls = linhas(h);
    expect(ls).toHaveLength(6);
    const { modelos } = await listarModelosMeta(T.ctx, app.db);
    const mov = modelos.find((m) => m.titulo === 'Movimentar-se pelo menos 30 minutos por dia')!;
    const linha = ls.find((l) => l.includes(mov.titulo))!;
    expect(linha).toContain('Atividade física');
    const editarLink = /<a [^>]*>Editar<\/a>/.exec(linha)?.[0] ?? '';
    expect(editarLink).toContain(`href="/painel/metas/${mov.id}"`);
    expect(editarLink).toContain(`aria-label="Editar o modelo ${mov.titulo}"`);
    expect(linha).toContain(`[ConfirmarBotao ${M.confirmarArquivar} | Arquivar o modelo ${mov.titulo} | Arquivar]`);
    expect(ls.find((l) => l.includes('Beber 2 L de água por dia'))).toContain('Água');
  });

  it('tudo arquivado: sem "Incluir sugestões" (o consultório já teve modelo) e o vazio sem citá-lo', async () => {
    const T = await tenant();
    const id = await salvarModeloMeta(T.ctx, null, { titulo: 'Caminhar', categoria: 'atividade' }, app.db);
    await arquivarModeloMeta(T.ctx, id, app.db);
    const h = await lista();
    expect(h).not.toMatch(BOTAO_INCLUIR);
    expect(h).toContain('<p class="text-suave">Nenhum modelo de meta. Toque em Novo modelo.</p>');
    expect(h).not.toContain(M.vazio);
  });

  it('?ok=salvo mostra "Modelo salvo."; ?ok=arquivado, "Modelo arquivado." — no topo; outro valor, nada', async () => {
    await tenant();
    const salvo = await lista({ ok: 'salvo' });
    expect(salvo).toMatch(/^<main[^>]*><p role="status"[^>]*>Modelo salvo\.<\/p>/);
    expect(await lista({ ok: 'arquivado' })).toMatch(/^<main[^>]*><p role="status"[^>]*>Modelo arquivado\.<\/p>/);
    expect(await lista({ ok: 'outro' })).not.toContain('role="status"');
  });
});

describe('editor do modelo de meta (US-527)', () => {
  it('novo: "Meta", "Como fazer", "Categoria" e "Sugerir lembrete" com as listas da US-527, e "Salvar modelo"', async () => {
    await tenant();
    const h = renderToStaticMarkup(await Novo());
    expect(h).toContain('>Novo modelo</h1>');
    expect(h).toContain('<label for="meta-titulo" class="block font-medium">Meta</label>');
    expect(tag(h, 'meta-titulo')).toMatch(/maxLength="80"/i);
    expect(tag(h, 'meta-titulo')).toContain('name="titulo"');
    expect(h).toContain('<label for="meta-como-fazer" class="block font-medium">Como fazer</label>');
    expect(tag(h, 'meta-como-fazer')).toMatch(/maxLength="300"/i);
    expect(h).toContain('<label for="meta-categoria" class="block font-medium">Categoria</label>');
    expect(h).toContain('<option value="" selected="">Escolha a categoria</option>');
    for (const [v, r] of [['agua', 'Água'], ['alimentacao', 'Alimentação'], ['atividade', 'Atividade física'], ['sono', 'Sono'], ['habitos', 'Hábitos'], ['outra', 'Outra']])
      expect(h).toContain(`<option value="${v}">${r}</option>`);
    expect(h).toContain('<label for="meta-lembrete" class="block font-medium">Sugerir lembrete</label>');
    const lembrete = /<select[^>]*id="meta-lembrete"[^>]*>([\s\S]*?)<\/select>/.exec(h)?.[1] ?? '';
    expect([...lembrete.matchAll(/<option[^>]*>([^<]+)<\/option>/g)].map((m) => m[1])).toEqual(['Nenhum', 'Água', 'Refeições', 'Suplemento', 'Lembrete livre']);
    expect(h).toMatch(/<button[^>]*>Salvar modelo<\/button>/);
    expect(h).not.toContain('role="alert"');
  });

  it('editar: abre o modelo com os valores; arquivado, de outro consultório ou id inválido → 404', async () => {
    const T = await tenant();
    const id = await salvarModeloMeta(T.ctx, null, { titulo: 'Dormir cedo', comoFazer: 'Desligue as telas às 22h.', categoria: 'sono', lembreteSugerido: 'livre' }, app.db);
    const h = await editar(id);
    expect(h).toContain('>Editar modelo</h1>');
    expect(h).toContain('As metas já dadas aos pacientes não mudam.');
    expect(tag(h, 'meta-titulo')).toContain('value="Dormir cedo"');
    expect(h).toMatch(/<textarea[^>]*id="meta-como-fazer"[^>]*>Desligue as telas às 22h\.<\/textarea>/);
    expect(h).toContain('<option value="sono" selected="">Sono</option>');
    expect(h).toContain('<option value="livre" selected="">Lembrete livre</option>');
    const U = await novoTenant(app.db);
    const deOutro = await salvarModeloMeta(U.ctx, null, { titulo: 'Caminhar', categoria: 'atividade' }, app.db);
    await arquivarModeloMeta(T.ctx, id, app.db);
    for (const x of [id, deOutro, 'abc']) await expect(editar(x), x).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404/);
  });
});
