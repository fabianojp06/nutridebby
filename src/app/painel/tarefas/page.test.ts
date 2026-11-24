import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../test/pacientes';

/**
 * Plano 29, T3 (US-600, US-601, RN-605, §4.1, §7, RNF-605): a lista de Tarefas com o banco de verdade — abas, filtros,
 * a linha da ordem, os vazios, o selo em texto, o nome acessível do "Concluir", a paginação, o filtro por paciente e a
 * região da mensagem que recebe o foco.
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));

const { default: Tarefas } = await import('./page');
const { closeDb } = await import('@/db/client');
const { withTenant } = await import('@/db/tenant');
const { MSG_TAREFAS: M, POR_PAGINA } = await import('@/modules/tarefas/constantes');
const { concluirTarefa, criarTarefa } = await import('@/modules/tarefas/tarefas');
const { formatarData, hojeNoFuso, somarDias } = await import('@/modules/pacientes/datas');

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
const html = async (sp: Record<string, string> = {}) => renderToStaticMarkup(await Tarefas({ searchParams: Promise.resolve(sp) } as never));
/** O texto visível, sem as tags. */
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/[ \t\n]+/g, ' ');
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A tag de abertura do link com este texto (os atributos saem em qualquer ordem). */
const link = (h: string, rotulo: string) => new RegExp(`<a ([^>]*)>${escapar(rotulo)}</a>`).exec(h)?.[1] ?? '';
const nav = (h: string, rotulo: string) => new RegExp(`<nav aria-label="${rotulo}"[^>]*>([\\s\\S]*?)</nav>`).exec(h)?.[1] ?? '';
const bloquear = (T: TenantDeTeste, p: string) =>
  withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => tx.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p}`), app.db);

describe('/painel/tarefas (US-600, RN-605)', () => {
  it('abas "Tarefas · Notas" com aria-current na atual; h1 "Tarefas"; "Nova tarefa"', async () => {
    await tenant();
    const h = await html();
    const abas = nav(h, M.abas.rotulo);
    expect([...abas.matchAll(/<a [^>]*>([^<]+)<\/a>/g)].map((m) => m[1])).toEqual(['Tarefas', 'Notas']);
    expect(link(abas, 'Tarefas')).toContain('aria-current="page"');
    expect(link(abas, 'Tarefas')).toContain('href="/painel/tarefas"');
    expect(link(abas, 'Notas')).toContain('href="/painel/tarefas/notas"');
    expect(link(abas, 'Notas')).not.toContain('aria-current');
    // o alvo do passo "Notas" do guia é o link "Notas", não as duas abas (T4, Minor)
    expect(link(abas, 'Notas')).toContain('data-guia="tarefas-notas"');
    expect(link(abas, 'Tarefas')).not.toContain('data-guia');
    expect(h).not.toMatch(/<nav[^>]*data-guia="tarefas-notas"/);
    expect(h).toMatch(/<h1 id="titulo-tarefas" tabindex="-1"[^>]*>Tarefas<\/h1>/);
    expect(link(h, M.nova)).toContain('href="/painel/tarefas/nova"');
  });

  it('filtros em pílulas-link com aria-current; "Abertas" é o padrão; filtro desconhecido cai em "Abertas"', async () => {
    await tenant();
    const rotulos = (h: string) => [...nav(h, 'Filtros de tarefas').matchAll(/<a [^>]*>([^<]+)<\/a>/g)].map((m) => m[1]);
    const atual = (h: string) => [...nav(h, 'Filtros de tarefas').matchAll(/<a ([^>]*)>([^<]+)<\/a>/g)].filter((m) => m[1].includes('aria-current="page"')).map((m) => m[2]);
    const h = await html();
    expect(rotulos(h)).toEqual(['Abertas', 'Para hoje', 'Atrasadas', 'Concluídas']);
    expect(atual(h)).toEqual(['Abertas']);
    expect(link(nav(h, 'Filtros de tarefas'), 'Para hoje')).toContain('href="/painel/tarefas?filtro=hoje"');
    expect(atual(await html({ filtro: 'hoje' }))).toEqual(['Para hoje']);
    expect(atual(await html({ filtro: 'concluidas' }))).toEqual(['Concluídas']);
    expect(atual(await html({ filtro: '<b>x</b>' }))).toEqual(['Abertas']);
  });

  it('a linha "As atrasadas e as de hoje aparecem primeiro." só em "Abertas"; o vazio de cada filtro', async () => {
    await tenant();
    expect(await html()).toContain(M.ordemAbertas);
    for (const f of ['hoje', 'atrasadas', 'concluidas'] as const) expect(await html({ filtro: f })).not.toContain(M.ordemAbertas);
    expect(texto(await html())).toContain(M.vazias.abertas);
    expect(texto(await html({ filtro: 'hoje' }))).toContain(M.vazias.hoje);
    expect(texto(await html({ filtro: 'atrasadas' }))).toContain(M.vazias.atrasadas);
    expect(texto(await html({ filtro: 'concluidas' }))).toContain(M.vazias.concluidas);
  });

  it('cada item: título (link, break-words), selo em texto, prazo, o paciente (link para a ficha) e "Concluir: {título}"', async () => {
    const T = await tenant();
    const hoje = hojeNoFuso(T.tenant.fuso);
    const ontem = somarDias(hoje, -1);
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Carla Souza' });
    const { id: atrasada } = await criarTarefa(T.ctx, { titulo: 'Renovar o alvará', prazo: ontem });
    await criarTarefa(T.ctx, { titulo: 'Ligar para a Carla', prazo: hoje, paciente: p.id });
    await criarTarefa(T.ctx, { titulo: 'Comprar balança' });
    const h = await html();
    const t = texto(h);
    expect(h).not.toContain(M.vazias.abertas);
    expect(link(h, 'Renovar o alvará')).toContain(`href="/painel/tarefas/${atrasada}"`);
    expect(link(h, 'Renovar o alvará')).toMatch(/class="[^"]*\bbreak-words\b/);
    expect(t).toContain(`Renovar o alvará ${M.selos.atrasada} ${M.prazo(formatarData(ontem))}`);
    expect(t).toContain(`Ligar para a Carla ${M.selos.hoje} ${M.prazo(formatarData(hoje))} Carla Souza`);
    expect(t).toContain(`Comprar balança ${M.selos.aberta} ${M.semPrazo}`);
    expect(link(h, 'Carla Souza')).toContain(`href="/painel/pacientes/${p.id}"`);
    // a ordem de "Abertas": atrasada, de hoje, sem prazo
    expect(t.indexOf('Renovar o alvará')).toBeLessThan(t.indexOf('Ligar para a Carla'));
    expect(t.indexOf('Ligar para a Carla')).toBeLessThan(t.indexOf('Comprar balança'));
    // o botão repetido tem o nome acessível "{ação}: {título}", começando pelo texto visível, e o alvo de 44 px
    const botao = /<button ([^>]*)>Concluir<\/button>/.exec(h)?.[1] ?? '';
    expect(botao).toContain('aria-label="Concluir: Renovar o alvará"');
    expect(botao).toMatch(/class="[^"]*\bmin-h-11\b/);
    expect(h.match(/>Concluir<\/button>/g)).toHaveLength(3);
    // o formulário do "Concluir" volta à lista no mesmo filtro e página
    expect(h).toMatch(/<input type="hidden" name="volta" value="\/painel\/tarefas"\/>/);
  });

  it('"Concluídas": "Concluída em {data}" e "Reabrir: {título}"; a lista volta com o filtro no "volta"', async () => {
    const T = await tenant();
    const { id } = await criarTarefa(T.ctx, { titulo: 'Enviar o recibo' });
    await concluirTarefa(T.ctx, id);
    const h = await html({ filtro: 'concluidas' });
    expect(texto(h)).toContain(`Enviar o recibo ${M.selos.concluida(formatarData(hojeNoFuso(T.tenant.fuso)))}`);
    expect(h).toContain('aria-label="Reabrir: Enviar o recibo"');
    expect(h).toContain('name="volta" value="/painel/tarefas?filtro=concluidas"');
    expect(texto(await html())).toContain(M.vazias.abertas);
  });

  it('paginação de 50: "Anterior"/"Próxima" ausentes nas pontas, "Página n de total" com aria-current; o volta leva a página', async () => {
    const T = await tenant();
    for (let i = 0; i < POR_PAGINA + 1; i++) await criarTarefa(T.ctx, { titulo: `Tarefa ${String(i).padStart(2, '0')}` });
    const p1 = await html();
    const pag1 = nav(p1, M.paginacao.rotulo);
    expect(p1.match(/>Concluir<\/button>/g)).toHaveLength(POR_PAGINA);
    expect(pag1).toMatch(/<span aria-current="page"[^>]*>Página 1 de 2<\/span>/);
    expect(link(pag1, M.paginacao.proxima)).toContain('href="/painel/tarefas?pagina=2"');
    expect(pag1).not.toContain(M.paginacao.anterior);
    const p2 = await html({ pagina: '2' });
    const pag2 = nav(p2, M.paginacao.rotulo);
    expect(p2.match(/>Concluir<\/button>/g)).toHaveLength(1);
    expect(pag2).toContain('Página 2 de 2');
    expect(link(pag2, M.paginacao.anterior)).toContain('href="/painel/tarefas"');
    expect(pag2).not.toContain(M.paginacao.proxima);
    expect(p2).toContain('name="volta" value="/painel/tarefas?pagina=2"');
    // uma página só: sem a navegação de páginas
    await tenant();
    expect(await html()).not.toContain(M.paginacao.rotulo);
  });

  it('"Paciente: {nome} · Limpar" só com paciente visível; os links mantêm o paciente; inválido, bloqueado ou de outro consultório é ignorado', async () => {
    const T = await tenant();
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Carla Souza' });
    await criarTarefa(T.ctx, { titulo: 'Ligar para a Carla', paciente: p.id });
    await criarTarefa(T.ctx, { titulo: 'Renovar o alvará' });
    const h = await html({ paciente: p.id });
    expect(texto(h)).toContain(`${M.filtroPaciente('Carla Souza')} · ${M.limparFiltro}`);
    expect(texto(h)).not.toContain('Renovar o alvará');
    expect(link(h, `${M.limparFiltro}<span class="sr-only"> o filtro do paciente</span>`)).toContain('href="/painel/tarefas"');
    expect(link(nav(h, 'Filtros de tarefas'), 'Para hoje')).toContain(`href="/painel/tarefas?filtro=hoje&amp;paciente=${p.id}"`);
    expect(link(h, M.nova)).toContain(`href="/painel/tarefas/nova?paciente=${p.id}"`);
    expect(h).toContain(`name="volta" value="/painel/tarefas?paciente=${p.id}"`);

    const outro = await novoTenant(app.db);
    const deFora = await novoPaciente(app.db, outro.ctx);
    const b = await novoPaciente(app.db, T.ctx);
    await bloquear(T, b.id);
    for (const paciente of ['nao-e-uuid', deFora.id, b.id]) {
      const sem = await html({ paciente });
      expect(texto(sem), paciente).not.toContain('Paciente:');
      expect(texto(sem), paciente).toContain('Renovar o alvará');
      expect(link(sem, M.nova)).toContain('href="/painel/tarefas/nova"');
    }
  });

  it('a região role="status" com tabIndex=-1 fica sempre montada; ?ok= mostra o texto; chave desconhecida, nada', async () => {
    await tenant();
    expect(await html()).toMatch(/<p role="status" tabindex="-1"[^>]*><\/p>/);
    for (const [ok, msg] of Object.entries(M.ok)) expect(await html({ ok })).toMatch(new RegExp(`<p role="status" tabindex="-1"[^>]*>${escapar(msg)}</p>`));
    expect(await html({ ok: '<b>x</b>' })).toMatch(/<p role="status" tabindex="-1"[^>]*><\/p>/);
  });
});
