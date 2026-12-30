import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../../../test/planos';

/** Plano 28 (US-564, US-567, US-568, §7.3): a tela das opiniões com o banco de verdade e a sessão `nutri` simulada. */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/painel/site/opinioes',
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));

const { default: OpinioesPage } = await import('./page');
const { closeDb } = await import('@/db/client');
const { tenants, user } = await import('@/db/schema');
const { MSG_OPINIOES } = await import('@/modules/site/constantes');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

async function consultorio(site: { ativas?: boolean; noSite?: boolean } | null = null): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  if (site) {
    await owner.db.execute(
      sql`insert into site_profissional (tenant_id, opinioes_ativas, opinioes_no_site, opinioes_aviso_lido_em) values (${T.tenantId}, ${site.ativas ?? false}, ${site.noSite ?? false}, ${site.noSite ? sql`now()` : sql`null`})`,
    );
  }
  const [row] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  sessao.atual = { ctx: T.ctx, tenant: row };
  return T;
}

type Semente = { nome?: string; nota?: number; comentario?: string | null; autorizada?: boolean; situacao?: 'nova' | 'publicada' | 'nao_publicada'; resposta?: string; nascimento?: string; mostrarComo?: 'anonimo' | 'iniciais'; semConta?: boolean };
async function opiniao(T: TenantDeTeste, s: Semente = {}) {
  const conta = randomUUID();
  if (!s.semConta) await app.db.insert(user).values({ id: conta, name: s.nome ?? 'Ana Souza', email: `pg-${conta.slice(0, 8)}@teste.dev`, appRole: 'paciente' });
  const p = await novoPaciente(app.db, T.ctx, { ...(s.semConta ? {} : { userId: conta }), nome: s.nome ?? 'Ana Souza' });
  if (s.nascimento) await owner.db.execute(sql`update patients set data_nascimento = ${s.nascimento} where id = ${p.id}`);
  const situacao = s.situacao ?? 'nova';
  const autorizada = s.autorizada ?? true;
  await owner.db.execute(
    sql`insert into opinioes (tenant_id, patient_id, nota, comentario, autorizou_publicar_em, autorizacao_versao, mostrar_como, nome_no_site, situacao, moderada_em, resposta, respondida_por, respondida_em)
        values (${T.tenantId}, ${p.id}, ${s.nota ?? 5}, ${s.comentario === undefined ? 'Atendimento atencioso.' : s.comentario}, ${autorizada ? sql`now()` : sql`null`},
                ${autorizada ? 'opiniao-publicar-1.0' : null}, ${s.mostrarComo ?? 'iniciais'}, ${s.mostrarComo === 'anonimo' ? 'Paciente' : 'Ana S.'}, ${situacao},
                ${situacao === 'nova' ? sql`null` : sql`now()`}, ${s.resposta ?? null}, ${s.resposta ? sql`gen_random_uuid()` : sql`null`}, ${s.resposta ? sql`now()` : sql`null`})`,
  );
  return p.id;
}

const html = async (sp: Record<string, string> = {}) => renderToStaticMarkup(await OpinioesPage({ searchParams: Promise.resolve(sp) } as never));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('/painel/site/opinioes (US-564, US-567, US-568)', () => {
  it('as chaves ficam no topo, antes das estatísticas e da lista; o aviso "Antes de ligar" aparece sempre (sem JS), com "Li o aviso" e "Salvar configuração"', async () => {
    await consultorio();
    const h = await html();
    expect(h).toMatch(/<h1[^>]*>Opiniões dos pacientes<\/h1>/);
    const t = texto(h);
    for (const x of [MSG_OPINIOES.config.pedir, MSG_OPINIOES.config.noSite, MSG_OPINIOES.config.aviso, MSG_OPINIOES.config.liAviso, MSG_OPINIOES.config.salvar]) expect(t).toContain(x);
    expect(h.indexOf('opinioes-config')).toBeLessThan(h.indexOf('opinioes-estatisticas'));
    expect(h.indexOf('opinioes-estatisticas')).toBeLessThan(h.indexOf('data-guia="opinioes-filtros"'));
    // as duas chaves começam desligadas
    expect(/<input[^>]*id="opinioes-pedir"[^>]*>/.exec(h)?.[0]).not.toContain('checked');
    expect(/<input[^>]*id="opinioes-no-site"[^>]*>/.exec(h)?.[0]).not.toContain('checked');
  });

  it('a região role="status" fica logo abaixo do h1; ?ok= mostra a mensagem; valor desconhecido, nada', async () => {
    await consultorio();
    expect(await html()).toMatch(/<\/h1><p role="status"><\/p>/);
    expect(await html({ ok: 'config', n: '1' })).toContain(`>${MSG_OPINIOES.config.salva}</p>`);
    expect(await html({ ok: 'publicada' })).toContain(MSG_OPINIOES.publicada);
    expect(texto(await html({ ok: 'publicada', fora: '1' }))).toContain(`${MSG_OPINIOES.publicada} ${MSG_OPINIOES.publicadaForaDoSite}`);
    expect(await html({ ok: 'nao-publicada' })).toContain(MSG_OPINIOES.naoPublicada);
    expect(await html({ ok: 'resposta-apagada' })).toContain(MSG_OPINIOES.respostaApagada);
    expect(await html({ ok: '<script>' })).toMatch(/<\/h1><p role="status"><\/p>/);
    expect(texto(await html({ erro: 'mudou' }))).toContain(`${MSG_OPINIOES.mudou} ${MSG_OPINIOES.atualizarLista}`);
    expect(texto(await html({ erro: 'aviso', noSite: '1' }))).toContain(MSG_OPINIOES.config.marqueLiAviso);
  });

  it('vazios: pedido desligado e nenhuma opinião; ligado e nenhuma; "Novas" esvaziou com outras opiniões', async () => {
    await consultorio();
    expect(texto(await html())).toContain(MSG_OPINIOES.vazioDesligado);
    await consultorio({ ativas: true });
    expect(texto(await html())).toContain(MSG_OPINIOES.vazio);
    expect(texto(await html())).not.toContain(MSG_OPINIOES.vazioDesligado);
    const T = await consultorio({ ativas: true });
    await opiniao(T, { situacao: 'publicada' });
    const h = texto(await html());
    expect(h).toContain(MSG_OPINIOES.vazioNovas);
    expect(texto(await html({ situacao: 'publicada' }))).not.toContain(MSG_OPINIOES.vazioNovas);
  });

  it('a opinião: "{n} de 5", nome, "Aparece como", autorização, selo e os botões; o filtro "Novas" é o padrão e "Abrir ficha" leva ao paciente', async () => {
    const T = await consultorio({ ativas: true });
    const p = await opiniao(T, { nota: 4, comentario: 'Explica tudo com calma.' });
    await opiniao(T, { nome: 'Bia Lima', situacao: 'nao_publicada', autorizada: false });
    const h = await html();
    const t = texto(h);
    expect(t).toContain('4 de 5');
    expect(t).toContain('Ana Souza');
    expect(t).toContain('Aparece como: Ana S.');
    expect(t).toContain(MSG_OPINIOES.autorizou);
    expect(t).toContain('Explica tudo com calma.');
    expect(t).toContain(MSG_OPINIOES.selos.nova);
    expect(t).not.toContain('Bia Lima'); // "Não publicadas" não está no filtro padrão
    expect(h).toContain(`href="/painel/pacientes/${p}"`);
    for (const b of [MSG_OPINIOES.publicar, MSG_OPINIOES.naoPublicar, MSG_OPINIOES.responder]) expect(t).toContain(b);
    // a nutricionista não edita nem apaga a opinião
    expect(t).not.toMatch(/Editar opinião|Apagar opinião/);
    const todas = texto(await html({ situacao: 'todas' }));
    expect(todas).toContain('Bia Lima');
    expect(todas).toContain(MSG_OPINIOES.semAutorizacao);
    expect(todas).toContain(MSG_OPINIOES.selos.nao_publicada);
  });

  it('bloqueios: sem autorização não há "Publicar no site"; com sinal de resultado também não, com a frase da regra', async () => {
    const T = await consultorio({ ativas: true });
    await opiniao(T, { autorizada: false, comentario: 'Boa.' });
    let h = texto(await html());
    expect(h).toContain(MSG_OPINIOES.semAutorizacao);
    expect(h).not.toContain(MSG_OPINIOES.publicar);
    const T2 = await consultorio({ ativas: true });
    await opiniao(T2, { comentario: 'Perdi 8 kg em dois meses.' });
    h = texto(await html());
    expect(h).toContain(MSG_OPINIOES.sinalDeResultado);
    expect(h).not.toContain(MSG_OPINIOES.publicar);
  });

  it('titular menor de 18 anos ou sem data: opinião publicada e autorizada com o selo "Fora do site", e sem o selo "No site" enganoso; a média não muda', async () => {
    const T = await consultorio({ ativas: true, noSite: true });
    await opiniao(T, { situacao: 'publicada', nascimento: new Date(Date.now() - 10 * 365 * 86400000).toISOString().slice(0, 10) });
    await opiniao(T, { situacao: 'publicada', nome: 'Carla Dias' });
    const t = texto(await html({ situacao: 'publicada' }));
    expect(t).toContain(MSG_OPINIOES.foraDoSiteMenor);
    expect(t.match(/Fora do site/g)).toHaveLength(1);
    expect(t).toContain(MSG_OPINIOES.media('5,0', 2));
  });

  it('estatísticas: média, total e a distribuição em texto (barras aria-hidden); sem opinião, "Média: —"', async () => {
    const T = await consultorio({ ativas: true });
    let t = texto(await html());
    expect(t).toContain(MSG_OPINIOES.semMedia);
    expect(t).toContain(MSG_OPINIOES.total(0));
    expect(t).toContain(MSG_OPINIOES.noSite);
    for (const n of [5, 5, 4, 3]) await opiniao(T, { nota: n });
    const h = await html();
    t = texto(h);
    expect(t).toContain('Média: 4,3 de 5 · 4 opiniões nos últimos 24 meses');
    expect(t).toContain('Total desde o início: 4');
    expect(t).toContain('5 de 5: 2 opiniões');
    expect(t).toContain('3 de 5: 1 opinião');
    expect(t).toContain('2 de 5: 0 opiniões');
    expect(h).toMatch(/<span aria-hidden="true" class="[^"]*"/);
  });

  it('a resposta aparece na opinião, com "Editar resposta" e "Apagar resposta"; a ajuda do campo está ligada ao texto', async () => {
    const T = await consultorio({ ativas: true });
    await opiniao(T, { situacao: 'publicada', resposta: 'Obrigada pela confiança!' });
    const h = await html({ situacao: 'publicada' });
    const t = texto(h);
    expect(t).toContain('Obrigada pela confiança!');
    expect(t).toContain(MSG_OPINIOES.editarResposta);
    expect(t).toContain(MSG_OPINIOES.apagarResposta);
    expect(t).toContain(MSG_OPINIOES.ajudaDaResposta);
    expect(h).toMatch(/<textarea[^>]*aria-describedby="resposta-ajuda-/);
  });

  it('titular sem acesso ao portal (sem conta): "Apagar a pedido do paciente" com o canal de lista fechada; com acesso, o botão não existe', async () => {
    const T = await consultorio({ ativas: true });
    await opiniao(T, { semConta: true, nome: 'Davi Sem Conta' });
    let h = await html({ situacao: 'todas' });
    expect(texto(h)).toContain(MSG_OPINIOES.apagarAPedido.botao);
    expect(texto(h)).toContain(MSG_OPINIOES.apagarAPedido.canal);
    for (const c of ['WhatsApp', 'E-mail', 'Telefone', 'Presencialmente', 'Outro canal']) expect(texto(h)).toContain(c);
    const T2 = await consultorio({ ativas: true });
    await opiniao(T2);
    h = await html();
    expect(texto(h)).not.toContain(MSG_OPINIOES.apagarAPedido.botao);
  });

  it('só a sessão nutri: a página e as ações usam requireNutri e nenhuma leitura chama auditRead (RN-598)', () => {
    for (const f of ['page.tsx', 'actions.ts']) expect(readFileSync(`src/app/painel/site/opinioes/${f}`, 'utf8'), f).toMatch(/requireNutri\(/);
    const fonte = readFileSync('src/modules/site/opinioes.ts', 'utf8');
    const nutri = fonte.slice(fonte.indexOf('A parte da NUTRICIONISTA'));
    expect(nutri).not.toMatch(/auditRead\(/);
    for (const f of ['page.tsx', 'lista.tsx', 'config-form.tsx']) expect(readFileSync(`src/app/painel/site/opinioes/${f}`, 'utf8'), f).not.toMatch(/auditRead\(/);
  });
});

describe('/painel/site/opinioes — conferência do plano (E1-03, E1-05)', () => {
  it('ativa/essencial: o convite do plano Consultório; isenta mostra a tela', async () => {
    const T = await consultorio();
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'essencial');
    const [row] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    sessao.atual = { ctx: T.ctx, tenant: row };
    expect(texto(await html())).toContain('Este recurso faz parte do plano Consultório');
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'isenta', null);
    const [r] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    sessao.atual = { ctx: T.ctx, tenant: r };
    expect(await html()).toMatch(/<h1[^>]*>Opiniões dos pacientes<\/h1>/);
  });
});
