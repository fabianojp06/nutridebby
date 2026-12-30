import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { novoTenant } from '../../../../../test/pacientes';
import { definirAssinaturaDeTeste } from '../../../../../test/planos';

/**
 * Plano 28 (US-562, RN-570, RN-571): a prévia do site, dentro do painel (segue o tema da usuária), só para a sessão
 * `nutri`. Mostra o que está salvo, publicado ou não, com a faixa "Prévia: só você vê esta página." e "Voltar ao
 * editor"; no lugar do formulário de agendamento, um texto (nada de pedido nem e-mail com código vindo da prévia); sempre
 * `noindex`.
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
const requireNutri = vi.hoisted(() => vi.fn(async () => sessao.atual));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri }));

const { default: PreviaPage, metadata } = await import('./page');
const { closeDb } = await import('@/db/client');
const { tenants } = await import('@/db/schema');
const { salvarSite } = await import('@/modules/site/site');
const { MSG_SITE, MSG_SITE_PUBLICO } = await import('@/modules/site/constantes');

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

async function consultorio(perfil: Partial<typeof tenants.$inferInsert>) {
  const T = await novoTenant(app.db);
  await app.db.update(tenants).set(perfil).where(eq(tenants.id, T.tenantId));
  const [row] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  sessao.atual = { ctx: T.ctx, tenant: row };
  return T;
}
const entrada = { chamada: 'Chamada da prévia', apresentacao: '', areas: [], formacao: [], links: { linkInstagram: '', linkFacebook: '', linkTiktok: '', linkYoutube: '', linkLinkedin: '', linkSite: '' }, estilo: 'areia', indexavel: true, mostrarEmail: false, mostrarTelefone: false, mostrarWhatsapp: false, mostrarLocais: true };
const html = async () => renderToStaticMarkup(await PreviaPage());
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('/painel/site/previa (US-562)', () => {
  it('só a sessão nutri (requireNutri com a rota da prévia)', async () => {
    await consultorio({ crn: 'CRN-3 1', nomeProfissional: 'Débora Silva', agendamentoPublicoAtivo: true });
    await html();
    expect(requireNutri).toHaveBeenLastCalledWith('/painel/site/previa');
  });

  it('o site salvo e não publicado, com a faixa, "Voltar ao editor" e o texto no lugar do formulário', async () => {
    const T = await consultorio({ crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva', agendamentoPublicoAtivo: true });
    await salvarSite(T.ctx, entrada, { db: app.db });
    const h = await html();
    expect(texto(h)).toContain('Prévia: só você vê esta página.');
    expect(h).toMatch(/<a [^>]*href="\/painel\/site"[^>]*>Voltar ao editor<\/a>/);
    expect(h).toMatch(/<h1[^>]*>Débora Silva<\/h1>/);
    expect(texto(h)).toContain('Chamada da prévia');
    expect(h).toContain('data-estilo-site="areia"');
    // dentro do layout do painel, o wrapper da prévia não ocupa a tela inteira (o min-h-dvh é só da página pública)
    expect(/<div [^>]*data-estilo-site="areia"[^>]*>/.exec(h)?.[0]).not.toMatch(/\bmin-h-dvh\b/);
    // segue o tema do painel: nada de data-tema próprio
    expect(h).not.toContain('data-tema');
    expect(/<section [^>]*id="agendar"[^>]*>/.exec(h)?.[0]).toMatch(/tabindex="-1"/i);
    expect(texto(h)).toContain(MSG_SITE_PUBLICO.previaFormulario);
    expect(h).not.toMatch(/<form[\s>]/);
    expect(texto(h)).not.toContain('Seus dados');
  });

  it('com o agendamento desligado, sem a seção "Agendar consulta" (como o site mostraria)', async () => {
    const T = await consultorio({ crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva', agendamentoPublicoAtivo: false });
    await salvarSite(T.ctx, entrada, { db: app.db });
    const h = await html();
    expect(h).not.toContain('id="agendar"');
    expect(texto(h)).not.toContain(MSG_SITE_PUBLICO.previaFormulario);
  });

  it('sem CRN ou nome profissional: o aviso de publicar sem Perfil (o site não iria ao ar assim)', async () => {
    await consultorio({ crn: null, nomeProfissional: null, agendamentoPublicoAtivo: true });
    expect(texto(await html())).toContain(MSG_SITE.publicarSemPerfil);
  });

  it('sempre noindex; a página não importa o formulário de agendamento', () => {
    expect(metadata.robots).toEqual({ index: false });
    expect(readFileSync('src/app/painel/site/previa/page.tsx', 'utf8')).not.toMatch(/agendar-form|AgendarForm/);
  });
});

describe('/painel/site/previa — conferência do plano (E1-03, E1-05)', () => {
  it('ativa/essencial: o convite do plano Consultório; isenta mostra a prévia', async () => {
    const T = await consultorio({ crn: 'CRN-3 12345', nomeProfissional: 'Débora Silva' });
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'ativa', 'essencial');
    const [row] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    sessao.atual = { ctx: T.ctx, tenant: row };
    expect(texto(await html())).toContain('Este recurso faz parte do plano Consultório');
    await definirAssinaturaDeTeste(app.db, T.tenantId, 'isenta', null);
    const [r] = await app.db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    sessao.atual = { ctx: T.ctx, tenant: r };
    expect(texto(await html())).toContain(MSG_SITE_PUBLICO.previaFaixa);
  });
});
