import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../../test/planos';

/** Plano 28 (US-560 a US-562, RN-565, §4.1, §7.1): o editor do site com o banco de verdade e a sessão `nutri` simulada. */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/painel/site',
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));

const { default: SitePage } = await import('./page');
const { closeDb } = await import('@/db/client');
const { tenants, opinioes } = await import('@/db/schema');
const { salvarSite } = await import('@/modules/site/site');
const { MSG_SITE } = await import('@/modules/site/constantes');
const { itemAtual } = await import('../navegacao');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

async function tenant(perfil: Partial<typeof tenants.$inferInsert> = {}): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  if (Object.keys(perfil).length) await app.db.update(tenants).set(perfil).where(eq(tenants.id, T.tenantId));
  const [row] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  sessao.atual = { ctx: T.ctx, tenant: row };
  return T;
}
const html = async (sp: Record<string, string> = {}) => renderToStaticMarkup(await SitePage({ searchParams: Promise.resolve(sp) } as never));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
/** A tag de abertura do <input> com este id. */
const campo = (h: string, id: string) => new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(h)?.[0] ?? '';
const entrada = { chamada: '', apresentacao: '', areas: [], formacao: [], links: { linkInstagram: '', linkFacebook: '', linkTiktok: '', linkYoutube: '', linkLinkedin: '', linkSite: '' }, estilo: 'claro', indexavel: true, mostrarEmail: false, mostrarTelefone: false, mostrarWhatsapp: false, mostrarLocais: true };

describe('/painel/site (US-560 a US-562)', () => {
  it('primeiro acesso: h1, "Não publicado" e o texto do endereço com o agendamento ligado ou desligado; nenhuma linha criada', async () => {
    const T = await tenant({ agendamentoPublicoAtivo: true });
    const h = await html();
    expect(h).toMatch(/<h1[^>]*>Site profissional<\/h1>/);
    expect(texto(h)).toContain(MSG_SITE.naoPublicado);
    const [t] = await app.db.select({ slug: tenants.slug }).from(tenants).where(eq(tenants.id, T.tenantId));
    expect(texto(h)).toContain(MSG_SITE.naoPublicadoComAgendamento(t.slug));
    expect(texto(h)).toContain(`${MSG_SITE.endereco} http://localhost:3000/n/${t.slug}`);
    await tenant({ agendamentoPublicoAtivo: false });
    expect(texto(await html())).toMatch(/mostra que o agendamento pela internet está desligado\./);
    // a abertura não cria a linha (RN-561)
    const linhas = await owner.db.execute(sql`select 1 from site_profissional where tenant_id = ${T.tenantId}`);
    expect(linhas.rows).toHaveLength(0);
  });

  it('a região role="status" fica sempre montada logo abaixo do h1; ?ok= mostra a mensagem certa; valor desconhecido, nada', async () => {
    await tenant();
    const vazio = await html();
    expect(vazio).toMatch(/<\/h1><p role="status"><\/p>/);
    expect(await html({ ok: 'salvo', envio: '1' })).toContain(`<p role="status" class="rounded-2xl border border-ok bg-ok-fundo p-3 text-ok">${MSG_SITE.salvo}</p>`);
    expect(await html({ ok: 'publicado' })).toContain(MSG_SITE.publicado);
    expect(await html({ ok: 'retirado' })).toContain(MSG_SITE.retirado);
    expect(await html({ ok: '<script>' })).toMatch(/<\/h1><p role="status"><\/p>/);
  });

  it('publicado: "Publicado em dd/mm/aaaa", "Tirar do ar" com confirmação, "Site salvo. As mudanças já aparecem no site."; sem CRN, o aviso de que saiu do ar', async () => {
    const T = await tenant({ crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva' });
    await salvarSite(T.ctx, entrada as never, { db: app.db });
    await owner.db.execute(sql`update site_profissional set publicado_em = '2026-11-20T12:00:00Z' where tenant_id = ${T.tenantId}`);
    const h = await html({ ok: 'salvo' });
    expect(texto(h)).toContain('Publicado em 20/11/2026');
    expect(h).toContain(MSG_SITE.salvoNoAr);
    expect(texto(h)).toContain(MSG_SITE.tirarDoAr);
    expect(texto(h)).not.toContain(MSG_SITE.perfilIncompleto);
    const comPerfil = async (perfil: Partial<typeof tenants.$inferInsert>) => {
      await app.db.update(tenants).set(perfil).where(eq(tenants.id, T.tenantId));
      const [row] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
      sessao.atual = { ctx: T.ctx, tenant: row };
    };
    await comPerfil({ crn: null });
    expect(texto(await html())).toContain(MSG_SITE.perfilIncompleto);
    // M6 (normas): o nome profissional apagado também tira o site do ar
    await comPerfil({ crn: 'CRN-3 12345', nomeProfissional: null });
    expect(texto(await html())).toContain(MSG_SITE.perfilIncompleto);
  });

  it('"Ver prévia" abre em nova aba, com o nome acessível e "A prévia mostra o que está salvo."; "Publicar site" é botão do formulário do editor', async () => {
    await tenant();
    const h = await html();
    expect(h).toMatch(/<a href="\/painel\/site\/previa" target="_blank" rel="noopener" aria-label="Ver prévia \(abre em nova aba\)" aria-describedby="previa-ajuda"/);
    expect(h).toContain(`<p id="previa-ajuda" class="w-full text-sm text-suave">${MSG_SITE.previaMostraSalvo}</p>`);
    const publicar = /<button([^>]*)>Publicar site<\/button>/.exec(h)?.[1] ?? '';
    for (const a of ['type="submit"', 'form="site-editor"', 'name="intencao"', 'value="publicar"']) expect(publicar).toContain(a);
    expect(h).toMatch(/<form id="site-editor"/);
    // a foto fica FORA do <form> do editor (RN-568)
    const editor = h.slice(h.indexOf('<form id="site-editor"'));
    expect(editor).not.toContain('id="site-foto"');
    expect(h).toContain('id="site-foto"');
    for (const alvo of ['site-situacao', 'site-foto', 'site-editor', 'site-publicar', 'site-abas']) expect(h).toContain(`data-guia="${alvo}"`);
    // as duas regiões de publicação têm nomes distintos: a do topo é "Situação do site"; o h2 do editor, "Publicação"
    expect(h).toMatch(/<section aria-label="Situação do site" data-guia="site-situacao"/);
    expect(h).not.toContain('aria-label="Publicação"');
  });

  it('I1: Enter num campo salva — o primeiro botão de envio do editor em ordem de documento (contando os de fora com form=) é "salvar", oculto e fora do Tab', async () => {
    await tenant();
    const h = await html();
    const inicio = h.indexOf('<form id="site-editor"');
    const fim = h.indexOf('</form>', inicio);
    const doEditor = [...h.matchAll(/<button([^>]*)>/g)]
      .filter((m) => /form="site-editor"/.test(m[1]) || (m.index > inicio && m.index < fim))
      .map((m) => m[1])
      .filter((a) => !/type="(button|reset)"/.test(a)); // sem `type`, o botão é de envio
    expect(doEditor.length).toBeGreaterThanOrEqual(3);
    expect(doEditor[0]).toMatch(/value="salvar"/);
    for (const a of ['type="submit"', 'form="site-editor"', 'name="intencao"', 'hidden=""', 'tabindex="-1"', 'aria-hidden="true"']) expect(doEditor[0]).toContain(a);
    expect(doEditor[1]).toMatch(/value="publicar"/);
    // a ordem de documento: o padrão vem antes de "Publicar site"
    expect(h.indexOf('value="salvar"')).toBeLessThan(h.indexOf('value="publicar"'));
  });

  it('resumo de erros: o link leva ao campo (sem JS, à caixa de texto da lista) e começa pelo campo ("Áreas de atuação, item 2: …")', async () => {
    const { alvoDoErro, textoDoErro } = await import('./editor-form');
    expect(alvoDoErro('areas.1', true)).toBe('areas-1');
    expect(alvoDoErro('areas', true)).toBe('areas-titulo');
    expect(alvoDoErro('areas.1', false)).toBe('areas-texto');
    expect(alvoDoErro('formacao', false)).toBe('formacao-texto');
    expect(alvoDoErro('chamada', false)).toBe('chamada');
    expect(alvoDoErro('publicar', true)).toBeNull();
    expect(textoDoErro('chamada', 'Use no máximo 80 caracteres.')).toBe('Chamada: Use no máximo 80 caracteres.');
    expect(textoDoErro('areas.1', MSG_SITE.itemRepetido)).toBe('Áreas de atuação, item 2: Este item já está na lista.');
    expect(textoDoErro('formacao', MSG_SITE.maximoItens)).toBe('Formação: No máximo 8 itens.');
    expect(textoDoErro('linkInstagram', MSG_SITE.linkHttps)).toBe('Instagram: Informe um link que comece com https://');
  });

  it('abas: "Site profissional" atual (aria-current) e "Opiniões" — com novas, "Opiniões (n)"', async () => {
    const T = await tenant();
    const nav = (h: string) => /<nav aria-label="Seções do site profissional"[^>]*>([\s\S]*?)<\/nav>/.exec(h)?.[1] ?? '';
    const sem = nav(await html());
    expect([...sem.matchAll(/<a[^>]*>([^<]+)<\/a>/g)].map((m) => m[1])).toEqual(['Site profissional', 'Opiniões']);
    expect(sem).toMatch(/<a aria-current="page"[^>]*href="\/painel\/site"|<a[^>]*href="\/painel\/site"[^>]*aria-current="page"/);
    expect(sem.match(/aria-current/g)).toHaveLength(1);
    const p = await novoPaciente(app.db, T.ctx);
    await owner.db.insert(opinioes).values({ tenantId: T.tenantId, patientId: p.id, nota: 5, nomeNoSite: 'Paciente' });
    expect(nav(await html())).toContain('>Opiniões (1)</a>');
  });

  it('cartão do hub e DO_HUB: "Site profissional" no fim de CARTOES; /painel/site marca "Configurações"', () => {
    const fonte = readFileSync('src/app/painel/configuracoes/page.tsx', 'utf8');
    const cartoes = fonte.slice(fonte.indexOf('const CARTOES'), fonte.indexOf('];', fonte.indexOf('const CARTOES')));
    const hrefs = [...cartoes.matchAll(/href: '([^']+)'/g)].map((m) => m[1]);
    expect(hrefs.at(-5)).toBe('/painel/site'); // Plano 29 (PR 2): "Formulários" vem depois do site; depois "Google Agenda"; Planos e Cobrança (E1-06): "Plano e cobrança"; E2-06: "Exportação completa" fecha a lista
    expect(cartoes).toContain(`titulo: '${MSG_SITE.cartaoHub.titulo}', texto: '${MSG_SITE.cartaoHub.texto}'`);
    expect(itemAtual('/painel/site')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/site/opinioes')).toBe('/painel/configuracoes');
    expect(itemAtual('/painel/site/previa')).toBe('/painel/configuracoes');
  });

  it('RN-565: sem telefone no Perfil, "Mostrar o telefone" e "Mostrar o botão do WhatsApp" desabilitados com "Informe o telefone em Perfil e marca."; sem e-mail, "Mostrar o e-mail" desabilitado', async () => {
    await tenant({ contatoEmail: null, contatoTelefoneE164: null });
    const sem = await html();
    for (const id of ['mostrarEmail', 'mostrarTelefone', 'mostrarWhatsapp']) expect(campo(sem, id)).toMatch(/disabled=""/);
    expect(campo(sem, 'mostrarTelefone')).toContain('aria-describedby="sem-telefone"');
    expect(sem.replace(/<[^>]+>/g, '')).toContain('Informe o telefone em Perfil e marca.');
    expect(sem).toMatch(/<p id="sem-telefone"[^>]*>Informe o telefone em <a [^>]*href="\/painel\/configuracoes\/perfil"[^>]*>Perfil e marca<\/a>\.<\/p>/);
    await tenant({ contatoEmail: 'contato@exemplo.com', contatoTelefoneE164: '+5511912345678' });
    const com = await html();
    for (const id of ['mostrarEmail', 'mostrarTelefone', 'mostrarWhatsapp']) {
      expect(campo(com, id)).not.toMatch(/disabled=""/);
      expect(campo(com, id)).not.toMatch(/checked=""/); // padrão desligadas
    }
    expect(com.replace(/<[^>]+>/g, '')).not.toContain('Informe o telefone em Perfil e marca.');
    expect(com.replace(/<[^>]+>/g, '')).toContain('O e-mail e o telefone vêm de Perfil e marca.');
  });

  it('T10a, RN-572: seção "Onde atendo" com a chave "Mostrar onde atendo" marcada por padrão e a ajuda ligada por aria-describedby', async () => {
    await tenant();
    const h = await html();
    expect(h).toMatch(/<h2[^>]*>Onde atendo<\/h2>/);
    expect(campo(h, 'mostrarLocais')).toMatch(/checked=""/);
    expect(campo(h, 'mostrarLocais')).toContain('aria-describedby="onde-ajuda"');
    expect(h.replace(/<[^>]+>/g, '')).toContain('Mostra os locais que aceitam agendamento pelo paciente.');
  });

  it('o editor: seções e rótulos da §6.2, estilo com "Claro" marcado e "Deixar o Google encontrar este site" marcado por padrão; sem JS, as listas são caixas de texto', async () => {
    await tenant();
    const h = await html();
    for (const t of ['Apresentação', 'Áreas de atuação', 'Formação', 'Contatos e redes', 'Aparência', 'Publicação']) expect(h).toMatch(new RegExp(`<h2[^>]*>${t}</h2>`));
    for (const r of ['Instagram', 'Facebook', 'TikTok', 'YouTube', 'LinkedIn', 'Outro site']) expect(h).toContain(`>${r}</label>`);
    expect(h).toContain(`<legend class="font-medium">${MSG_SITE.estilo}</legend>`);
    expect(campo(h, 'estilo-claro')).toContain('checked=""');
    expect(campo(h, 'indexavel')).toContain('checked=""');
    expect(h).toContain(MSG_SITE.areasAjuda);
    expect(h).toContain(MSG_SITE.chamadaAjuda);
    expect(h).toContain(MSG_SITE.formacaoAjuda);
    expect(h).toContain('name="areas_texto"');
    expect(h).toContain('name="formacao_texto"');
    const salvar = /<button([^>]*)>Salvar<\/button>/.exec(h)?.[1] ?? '';
    for (const a of ['name="intencao"', 'value="salvar"']) expect(salvar).toContain(a);
    // "Salvar" está DENTRO do formulário do editor
    expect(h.slice(h.indexOf('<form id="site-editor"'))).toContain('>Salvar</button>');
  });
});

describe('/painel/site — conferência do plano (E1-03, E1-05)', () => {
  it('ativa/essencial: o convite do plano Consultório no lugar do editor, sem ler o site; ativa/consultorio e isenta mostram o editor', async () => {
    const T = await tenant();
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'essencial');
    const [row] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    sessao.atual = { ctx: T.ctx, tenant: row };
    const h = await html();
    expect(texto(h)).toContain('Este recurso faz parte do plano Consultório');
    expect(texto(h)).toContain('O plano do seu consultório é o Essencial');
    expect(h).toMatch(/<h1[^>]*>Site profissional<\/h1>/); // a tela bloqueada tem o título de nível 1
    expect(h).not.toContain('id="site-editor"');
    for (const [estado, plano] of [['ativa', 'consultorio'], ['isenta', null]] as const) {
      await definirAssinaturaDeTeste(app.db, T.tenantId, estado, plano);
      const [r] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
      sessao.atual = { ctx: T.ctx, tenant: r };
      expect(await html()).toContain('<form id="site-editor"');
    }
  });
});
