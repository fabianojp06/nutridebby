import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { aprovadoComCodigo, carregarBiblioteca, esvaziarBiblioteca, planoFicticioA, planoFicticioB } from '../../../../../test/biblioteca';
import { bancoProprioParaDdl } from '../../../../../test/ddl';
import { closeDb, getDb } from '@/db/client';
import { mealPlans } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { carregarPlano } from '@/modules/plano-alimentar/carregar';
import { recepcaoComLogin } from '../../../../../test/equipe';
import { nutriComDpa } from '../../../../../test/nutri';
import { criarEEntrar } from '../../../../../test/sessao';
import { previaDaBiblioteca } from '@/modules/biblioteca/consulta';
import { kcalTexto } from '@/modules/plano-alimentar/calculo';

// As telas e a action pelo caminho real (requireNutri → Postgres), num banco próprio: a biblioteca é da plataforma inteira.
const req = vi.hoisted(() => ({ headers: new Headers() }));
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => req.headers }));
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));

vi.mock('@/app/painel/planos/editor/editor-plano', () => ({ EditorPlano: (p: { origem?: unknown }) => p.origem ?? null }));

const owner = bancoProprioParaDdl();
beforeAll(() => esvaziarBiblioteca(owner.pool));
beforeAll(() => {
  process.env.DATABASE_URL = owner.appUrl; // antes do primeiro getDb()
});
afterAll(async () => {
  await stopBoss();
  await closeDb();
});

const { default: Biblioteca } = await import('./page');
const { default: Previa } = await import('./[codigo]/page');
const { default: Modelos } = await import('../modelos/page');
const { copiarParaModelosAction } = await import('./actions');
const { default: Modelo } = await import('../modelos/[id]/page');

const modelo = async (id: string) => renderToStaticMarkup(await Modelo({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) } as never));

const lista = async (sp: Record<string, string | string[]> = {}) => renderToStaticMarkup(await Biblioteca({ searchParams: Promise.resolve(sp) } as never));
const previa = async (codigo: string, sp: Record<string, string> = {}) =>
  renderToStaticMarkup(await Previa({ params: Promise.resolve({ codigo }), searchParams: Promise.resolve(sp) } as never));
const voltar = (h: string) => /<a [^>]*>Voltar à biblioteca<\/a>/.exec(h)![0].match(/href="([^"]*)"/)![1].replaceAll('&amp;', '&');
const modelos = async () => renderToStaticMarkup(await Modelos());
const titulos = (h: string) => [...h.matchAll(/<a [^>]*>Ver prévia<\/a>/g)].map((m) => /href="\/painel\/planos\/biblioteca\/([a-z0-9-]+)[?"]/.exec(m[0])![1]);
const abas = (h: string) => /<nav aria-label="Seções dos modelos de plano"[\s\S]*?<\/nav>/.exec(h)?.[0] ?? '';

let N: Awaited<ReturnType<typeof nutriComDpa>>;
beforeAll(async () => {
  N = await nutriComDpa(getDb(), getAuth());
});
beforeEach(() => {
  req.headers = new Headers({ cookie: N.cookie });
  revalidatePath.mockClear();
});

describe('sem plano no ar', () => {
  it('"Modelos de plano" fica como sempre, sem abas; a biblioteca e a prévia não existem', async () => {
    const h = await modelos();
    expect(h).toContain('>Modelos de plano</h1>');
    expect(abas(h)).toBe('');
    expect(h).not.toContain('Biblioteca NutriDeby');
    await expect(lista()).rejects.toThrow('notFound');
    await expect(previa('has-1800')).rejects.toThrow('notFound');
  });
});

describe('com a biblioteca aberta', () => {
  beforeAll(async () => {
    await carregarBiblioteca(owner.pool, [
      aprovadoComCodigo({ ...planoFicticioA(), titulo: 'Hipertensão 1800', condicao: 'hipertensao', energiaKcal: 1800 }, 'has-1800'),
      aprovadoComCodigo({ ...planoFicticioB(), titulo: 'Vegano 1400', energiaKcal: 1400 }, 'veg-1400'),
      aprovadoComCodigo(planoFicticioA(), 'sai'),
    ]);
  });

  it('abas "Biblioteca NutriDeby" e "Meus modelos" nas duas telas, com aria-current na atual', async () => {
    const atual = (h: string) => [...abas(h).matchAll(/<a ([^>]*)>([^<]+)<\/a>/g)].map((m) => [m[2], m[1].includes('aria-current="page"')]);
    expect(atual(await modelos())).toEqual([['Biblioteca NutriDeby', false], ['Meus modelos', true]]);
    expect(atual(await lista())).toEqual([['Biblioteca NutriDeby', true], ['Meus modelos', false]]);
  });

  it('lista com os planos e os filtros por GET; as energias oferecidas são as que existem', async () => {
    const h = await lista();
    expect(titulos(h).sort()).toEqual(['has-1800', 'sai', 'veg-1400']);
    expect(h).toMatch(/<form [^>]*method="get"/);
    for (const nome of ['texto', 'objetivo', 'condicao', 'padrao', 'energia']) expect(h).toContain(`name="${nome}"`);
    expect([...(/<select[^>]*name="energia"[\s\S]*?<\/select>/.exec(h)![0]).matchAll(/value="(\d+)"/g)].map((m) => m[1])).toEqual(['1320', '1400', '1800']);
    expect(titulos(await lista({ texto: 'hipertensao' }))).toEqual(['has-1800']);
    expect(titulos(await lista({ padrao: 'vegano', energia: '1400' }))).toEqual(['veg-1400']);
  });

  it('valor inválido na URL é ignorado', async () => {
    const h = await lista({ objetivo: 'x', condicao: ['hipertensao', 'x'], padrao: "'; drop", energia: '999999999999999999999', texto: ['a', 'b'] });
    expect(titulos(h)).toHaveLength(3);
    expect(titulos(await lista({ energia: '1234' }))).toHaveLength(3);
  });

  it('a quantidade de resultados está sempre numa região de status, uma só', async () => {
    for (const [sp, texto] of [[{}, '3 planos'], [{ condicao: 'hipertensao' }, '1 plano'], [{ texto: 'inexistente' }, 'Nenhum plano encontrado com esses filtros.']] as const) {
      const h = await lista(sp);
      expect([...h.matchAll(/<p role="status"[^>]*>([^<]*)<\/p>/g)].map((m) => m[1])).toEqual([texto]);
    }
  });

  it('sem resultado: a mensagem e "Limpar filtros"', async () => {
    const h = await lista({ texto: 'inexistente' });
    expect(h).toContain('Nenhum plano encontrado com esses filtros.');
    expect(h).toMatch(/<a[^>]*href="\/painel\/planos\/biblioteca"[^>]*>Limpar filtros<\/a>/);
  });

  it('prévia: totais, "Contém", fontes, citações, o texto da revisão e "Copiar para meus modelos"; sem quem revisou; não grava plano', async () => {
    const antes = (await owner.pool.query('select count(*)::int as n from meal_plans')).rows[0].n;
    const h = await previa('has-1800');
    expect(h).toContain('>Hipertensão 1800</h1>');
    expect(h).toContain('Contém: Leite, Glúten, Ovo, Peixe');
    const { totais } = (await previaDaBiblioteca('has-1800'))!;
    expect(h).toContain(`<strong>Total do dia:</strong> ${kcalTexto(totais.kcal)} kcal · `);
    expect(h).toContain('Fonte fictícia de teste');
    expect(h).toContain('Fonte: TACO 4ª ed. — NEPA/UNICAMP.');
    expect(h).toContain('Fonte: U.S. Department of Agriculture');
    expect(h).toContain('Preparado com apoio de IA e revisado por nutricionista em 01/01/2000');
    expect(h).toContain('>Copiar para meus modelos</button>');
    expect(h).not.toMatch(/Pessoa Fictícia|CRN-0/);
    expect((await owner.pool.query('select count(*)::int as n from meal_plans')).rows[0].n).toBe(antes);
    await expect(previa('nao-existe')).rejects.toThrow('notFound');
  });

  it('os filtros validados vão no link da prévia e voltam no "Voltar à biblioteca"; o resto não passa', async () => {
    expect(await lista({ padrao: 'vegano', energia: '1400', volta: 'https://exemplo.invalido' })).toContain('href="/painel/planos/biblioteca/veg-1400?padrao=vegano&amp;energia=1400"');
    expect(voltar(await previa('veg-1400'))).toBe('/painel/planos/biblioteca');
    expect(voltar(await previa('veg-1400', { padrao: 'vegano', energia: '1400' }))).toBe('/painel/planos/biblioteca?padrao=vegano&energia=1400');
    expect(voltar(await previa('veg-1400', { objetivo: 'https://exemplo.invalido', energia: '9', volta: '//exemplo.invalido' }))).toBe('/painel/planos/biblioteca');
  });

  it('"Copiar para meus modelos" cria o modelo e vai para ele', async () => {
    const erro = await copiarParaModelosAction('has-1800').then(() => null, (e: Error) => e);
    const id = /^redirect \/painel\/planos\/modelos\/([0-9a-f-]{36})$/.exec(erro!.message)![1];
    const m = await carregarPlano(N.ctx, id);
    expect(m).toMatchObject({ isTemplate: true, metaKcal: null, biblioteca: { codigo: 'has-1800' } });
    expect(revalidatePath).toHaveBeenCalledWith('/painel/planos/modelos');
    expect(await modelo(id)).toContain('Criado a partir da Biblioteca NutriDeby (versão 1)');
  });

  it('modelo feito pela nutricionista: o editor não mostra origem', async () => {
    const [m] = await withTenant(N.ctx, (tx) => tx.insert(mealPlans).values({ tenantId: N.tenantId, isTemplate: true, titulo: 'Modelo meu' }).returning({ id: mealPlans.id }), getDb());
    const h = await modelo(m.id);
    expect(h).toContain('Modelo: Modelo meu');
    expect(h).not.toContain('Criado a partir da Biblioteca');
  });

  it('plano retirado entre a prévia e o clique: a mensagem volta para a tela', async () => {
    await owner.pool.query(`update biblioteca_planos set retirado_em = now() where codigo = 'sai'`);
    expect(await copiarParaModelosAction('sai')).toEqual({ erro: 'Este plano saiu da biblioteca. Escolha outro.' });
  });

  it('recepção e paciente conectados não veem as telas nem copiam', async () => {
    const antes = (await owner.pool.query('select count(*)::int as n from meal_plans')).rows[0].n;
    const recepcao = await recepcaoComLogin(getDb(), getAuth(), N.tenantId);
    const paciente = await criarEEntrar(getDb(), getAuth(), { appRole: 'paciente' });
    for (const [quem, destino] of [[recepcao, /redirect \/painel\/sem-permissao/], [paciente, /redirect \/conta\/outro-papel/]] as const) {
      req.headers = new Headers({ cookie: quem.cookie });
      await expect(lista()).rejects.toThrow(destino);
      await expect(previa('has-1800')).rejects.toThrow(destino);
      await expect(copiarParaModelosAction('has-1800')).rejects.toThrow(destino);
    }
    expect((await owner.pool.query('select count(*)::int as n from meal_plans')).rows[0].n).toBe(antes);
  });

  it('sem sessão da nutricionista, as telas e a action não consultam nada', async () => {
    req.headers = new Headers();
    await expect(lista()).rejects.toThrow('redirect');
    await expect(previa('has-1800')).rejects.toThrow('redirect');
    await expect(copiarParaModelosAction('has-1800')).rejects.toThrow('redirect /entrar');
  });
});
