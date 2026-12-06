import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { makeDb } from '../../../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../../../test/pacientes';

/**
 * Plano 29, T8b (US-606 a US-611, §7): a tela do Google Agenda com o banco de verdade — os quatro estados, "Indisponível",
 * os textos exatos, o `<a>` do "Conectar", o formulário do nome sem JavaScript (as duas caixas visíveis) e o aviso de falha
 * só depois de 6 h (TN-D80).
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown }, credenciais: true }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }), redirect: vi.fn() }));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('@/modules/google-agenda/ambiente', async (orig) => {
  const m = await orig<typeof import('@/modules/google-agenda/ambiente')>();
  return { ...m, credenciaisDoGoogle: () => (sessao.credenciais ? ({} as never) : null) };
});

const { default: Pagina } = await import('./page');
const { closeDb } = await import('@/db/client');
const { gravarConexaoComToken } = await import('@/modules/google-agenda/token');
const { withTenant } = await import('@/db/tenant');
const { MSG_GOOGLE: M } = await import('@/modules/google-agenda/constantes');

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

async function tenant(credenciais = true): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db, 'Debby Silva');
  sessao.credenciais = credenciais;
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
  return T;
}
const conectar = (T: TenantDeTeste) => withTenant(T.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: T.tenantId, userId: T.nutriId, email: 'debby@gmail.com', refreshToken: 'r', calendarioId: 'cal-1' }), app.db);
const como = (T: TenantDeTeste, set: ReturnType<typeof sql>) => withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => tx.execute(set), app.db);
const html = async (sp: Record<string, string> = {}) => renderToStaticMarkup(await Pagina({ searchParams: Promise.resolve(sp) } as never));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/[ \t\n]+/g, ' ');

describe('/painel/configuracoes/google-agenda', () => {
  it('h1, "Como funciona" com os três textos; sem credenciais mostra "Indisponível" e nenhum botão de conectar', async () => {
    await tenant(false);
    const h = await html();
    expect(h).toMatch(/<h1[^>]*>Google Agenda<\/h1>/);
    for (const t of [M.comoFunciona, M.semNome, M.local, M.indisponivel]) expect(texto(h)).toContain(texto(t).trim());
    expect(h).not.toContain('/api/painel/google-agenda/conectar');
    expect(h).not.toContain(M.conectar);
  });

  it('não conectado: "Conectar com o Google" é um <a> para a rota (C-611), não um botão', async () => {
    await tenant();
    const h = await html();
    expect(h).toMatch(new RegExp(`<a href="/api/painel/google-agenda/conectar" class="[^"]*">${M.conectar}</a>`));
    expect(h).not.toContain(M.enviarAgora);
  });

  it('ativa: e-mail e data, quem conectou, a agenda, "ainda não houve", Enviar agora, o nome com as duas caixas sem JS e o Desconectar com o aviso', async () => {
    const T = await tenant();
    await conectar(T);
    const h = await html();
    const t = texto(h);
    expect(t).toMatch(/Conectado como debby@gmail\.com desde \d{2}\/\d{2}\/\d{4}/);
    expect(t).toContain('Conectado por Debby Silva');
    expect(t).toContain(M.agendaNoGoogle);
    expect(t).toContain(M.ultimoEnvioNunca);
    expect(h).toContain(`>${M.enviarAgora}<`);
    expect(h).toContain('name="nome"');
    expect(h).toContain('name="confirmar"'); // sem JavaScript, as duas visíveis; o servidor confere (RNF-607)
    for (const p of M.avisoNome) expect(t).toContain(texto(p).trim());
    expect(h).toContain('aria-describedby="google-nome-aviso"');
    expect(t).toContain(M.avisoOutroConsultorio);
    expect(h).toContain(`>${M.desconectar}<`);
    expect(h).not.toContain(M.conectarDeNovo);
  });

  it('último envio com data e hora no fuso do consultório', async () => {
    const T = await tenant();
    await conectar(T);
    await como(T, sql`update google_agenda_conexoes set ultimo_envio_em = '2026-12-05T17:30:00Z' where tenant_id = ${T.tenantId}`);
    expect(texto(await html())).toContain('Último envio: 05/12/2026 às 14:30');
  });

  it('falhando há mais de 6 h avisa "Não conseguimos enviar ao Google desde…"; com menos, não (TN-D80)', async () => {
    const T = await tenant();
    await conectar(T);
    await como(T, sql`update google_agenda_conexoes set falhando_desde = now() - interval '5 hours' where tenant_id = ${T.tenantId}`);
    expect(texto(await html())).not.toContain('Não conseguimos enviar ao Google desde');
    await como(T, sql`update google_agenda_conexoes set falhando_desde = now() - interval '7 hours' where tenant_id = ${T.tenantId}`);
    expect(texto(await html())).toMatch(/Não conseguimos enviar ao Google desde \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2}\./);
  });

  it('nome ligado: o aviso fica visível sem confirmação (a transição já passou)', async () => {
    const T = await tenant();
    await conectar(T);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set enviar_nome = true where tenant_id = ${T.tenantId}`), app.db);
    const h = await html();
    expect(h).toMatch(/<input id="google-nome"[^>]*checked/);
    for (const p of M.avisoNome) expect(texto(h)).toContain(texto(p).trim());
  });

  it('reconectar: selo, motivo, "Conectar de novo" (<a>), Desconectar; a agenda antiga na conta de quem conectou, se foi outra usuária', async () => {
    const T = await tenant();
    await conectar(T);
    await como(T, sql`update google_agenda_conexoes set estado = 'reconectar', motivo = 'token_revogado' where tenant_id = ${T.tenantId}`);
    let h = await html();
    expect(texto(h)).toContain(M.reconectar.selo);
    expect(texto(h)).toContain(M.reconectar.token_revogado);
    expect(h).toMatch(new RegExp(`<a href="/api/painel/google-agenda/conectar" class="[^"]*">${M.conectarDeNovo}</a>`));
    expect(h).toContain(`>${M.desconectar}<`);
    expect(h).not.toContain(M.enviarAgora);
    expect(texto(h)).not.toContain('A agenda antiga continua na conta Google de');
    await como(T, sql`update google_agenda_conexoes set motivo = 'agenda_apagada' where tenant_id = ${T.tenantId}`);
    expect(texto(await html())).toContain(M.reconectar.agenda_apagada);
    // outra usuária da sessão
    sessao.atual = { ctx: { ...(sessao.atual!.ctx as object), actorUserId: '99999999-9999-4999-8999-999999999999' }, tenant: sessao.atual!.tenant };
    h = await html();
    expect(texto(h)).toContain('A agenda antiga continua na conta Google de Debby Silva. Apague-a por lá se não for mais usar.');
  });

  it('desconectando: o texto de progresso (com "apague pelo Google") e nenhum botão', async () => {
    const T = await tenant();
    await conectar(T);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'desconectando' where tenant_id = ${T.tenantId}`), app.db);
    const h = await html();
    expect(texto(h)).toContain(M.ok.desconectando);
    expect(h).not.toContain('<button');
    expect(h).not.toContain('/api/painel/google-agenda/conectar');
  });

  it('?ok= e ?erro= só de listas fechadas; ?outra=1 mostra a mensagem da reconexão com outra conta', async () => {
    const T = await tenant();
    await conectar(T);
    expect(texto(await html({ ok: 'conectado' }))).toContain(M.ok.conectado);
    expect(texto(await html({ erro: 'ocupado' }))).toContain(M.erros.ocupado);
    expect(texto(await html({ ok: '<script>alert(1)</script>', erro: 'qualquer' }))).not.toContain('alert(1)');
    expect(texto(await html({ ok: 'conectado', outra: '1' }))).toContain(M.outraConta);
    expect(texto(await html({ ok: 'conectado' }))).not.toContain(M.outraConta);
    // o foco: a região da mensagem sempre existe, com tabIndex -1
    expect(await html()).toMatch(/<p[^>]*role="status"[^>]*tabindex="-1"/);
  });
});
