import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { mensagemNoBanco } from '../../../../test/ia-nutri';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../test/pacientes';
import { closeDb, getDb } from '@/db/client';
import { iaNutriMensagens, patients, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { classeDoBotao } from '@/components/ui/botao';
import { MSG_IA_NUTRI } from '@/modules/ia/nutri-paciente/constantes';
import { MSG_MENSAGENS } from '@/modules/mensagens/constantes';
import { liberarConversa, pausarConversa } from '@/modules/mensagens/conversa';
import { TEXTOS_FIXOS } from '@/modules/ia/nutri-paciente/textos';

// Plano 15 (US-175): a fila "Dúvidas dos pacientes", a tela da dúvida e "Marcar como vista", com o banco de verdade; só a
// sessão e o runtime do Next simulados.
const sessao = vi.hoisted(() => ({ atual: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));
const { default: Fila } = await import('./page');
const { default: Duvida } = await import('./[id]/page');
const { marcarVistaAction } = await import('./actions');

const db = getDb();
afterAll(async () => {
  await stopBoss(); // "Marcar como vista" enfileira o push
  await closeDb();
});

async function consultorio() {
  const T = await novoTenant(db);
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  sessao.atual = { ctx: T.ctx, tenant };
  const bia = await novoPaciente(db, T.ctx, { nome: 'Bia Lima' });
  const caio = await novoPaciente(db, T.ctx, { nome: 'Caio Reis' });
  return { T, bia, caio };
}
const encaminhada = (o: Partial<typeof iaNutriMensagens.$inferInsert> = {}) => ({ status: 'respondida', encaminhadaEm: new Date(), ...o });
const html = (el: unknown) => renderToStaticMarkup(el as ReactElement);
const fila = async (busca: Record<string, string> = {}) => html(await Fila({ searchParams: Promise.resolve(busca) } as never));
const duvida = async (id: string) => html(await Duvida({ params: Promise.resolve({ id }) } as never));
const existe = async (T: TenantDeTeste, id: string) => (await withTenant(T.ctx, (tx) => tx.select({ id: iaNutriMensagens.id }).from(iaNutriMensagens).where(eq(iaNutriMensagens.id, id)), db)).length > 0;
/** O botão (o protocolo de risco cita "Marcar como vista" no texto). */
const BOTAO_VISTA = `>${MSG_IA_NUTRI.marcarVista}</button>`;
const erro = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e.message);

describe('/painel/duvidas (US-175 "Fila")', () => {
  it('o risco no topo com o selo, "há {n} horas" e "Abrir dúvida" de cada paciente; a região de status sempre montada', async () => {
    const { T, bia, caio } = await consultorio();
    const antiga = await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada({ createdAt: new Date(Date.now() - 5 * 3_600_000) }));
    const risco = await mensagemNoBanco(db, T.tenantId, caio.id, encaminhada({ risco: 'emergencia', texto: 'quero sumir' }));
    const h = await fila();
    expect(h).toContain('<p role="status"></p>');
    expect(h).toContain('data-guia="fila-duvidas"');
    expect(h.indexOf(`/painel/duvidas/${risco}`)).toBeLessThan(h.indexOf(`/painel/duvidas/${antiga}`));
    expect(h).toContain(MSG_IA_NUTRI.seloRisco);
    expect(h).toContain(MSG_IA_NUTRI.haHoras(5));
    expect(h).toContain(MSG_IA_NUTRI.haHoras(0));
    expect(h).toContain('Abrir dúvida<span class="sr-only"> de Bia Lima</span>');
    expect(await fila({ vista: '1' })).toContain(`<p role="status">${MSG_IA_NUTRI.vista}</p>`);
  });

  it('Plano 25 (CH-D45): h1 "Dúvidas da IA Nutri" e as abas de Mensagens, com a de dúvidas marcada e com o número', async () => {
    const { T, bia } = await consultorio();
    await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada());
    const h = await fila();
    expect(h).toContain(`<h1 class="font-titulo text-2xl font-semibold">${MSG_MENSAGENS.duvida.nomeDaFila}</h1>`);
    expect(h).not.toContain('Dúvidas dos pacientes');
    const abas = /<nav aria-label="Seções de Mensagens"[^>]*>[\s\S]*?<\/nav>/.exec(h)?.[0] ?? '';
    expect(abas).toMatch(/<a (?=[^>]*\bhref="\/painel\/duvidas")(?=[^>]*\baria-current="page")[^>]*>Dúvidas da IA Nutri \(1\)<\/a>/);
    expect(abas).toMatch(/<a [^>]*href="\/painel\/mensagens"[^>]*>Conversas<\/a>/);
  });

  it('Plano 25 (CH-D45): a aba de dúvidas fica na própria fila mesmo sem IA Nutri e sem dúvida aberta', async () => {
    await consultorio();
    expect(await fila()).toMatch(/<a (?=[^>]*\bhref="\/painel\/duvidas")(?=[^>]*\baria-current="page")[^>]*>Dúvidas da IA Nutri<\/a>/);
  });

  it('vazia → "Nenhuma dúvida aguardando."', async () => {
    await consultorio();
    expect(await fila()).toContain(MSG_IA_NUTRI.filaVazia);
  });

  it('/code-review do PR #37 (D22): todo <Link> para /painel/duvidas/[id] tem prefetch={false} — abrir grava aberta_pela_nutri_em, audita e apaga a de risco revogada', () => {
    const raiz = path.join(process.cwd(), 'src');
    const arquivos = readdirSync(raiz, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'));
    const links = arquivos.flatMap((f) =>
      (readFileSync(path.join(raiz, f), 'utf8').match(/<Link\b[^>]*>/g) ?? []).filter((l) => l.includes('/painel/duvidas/')).map((l) => [f, l] as const),
    );
    expect(links.length).toBeGreaterThanOrEqual(2); // a fila e a aba "IA Nutri" da ficha
    for (const [f, l] of links) expect(l, f).toContain('prefetch={false}');
  });
});

describe('/painel/duvidas/[id] e "Marcar como vista" (US-175, D22, D24 = b)', () => {
  it('a dúvida com risco: a pergunta, o protocolo logo abaixo, a resposta de texto fixo e "Marcar como vista"; marcar → a fila com ?vista=1; de novo → sem', async () => {
    const { T, caio } = await consultorio();
    const r = await mensagemNoBanco(db, T.tenantId, caio.id, encaminhada({ risco: 'emergencia', texto: 'quero sumir' }));
    await mensagemNoBanco(db, T.tenantId, caio.id, { autor: 'sistema', status: null, texto: null, textoFixo: 'risco_emergencia', respondeA: r, contouNoLimite: false });
    const h = await duvida(r);
    expect(h).toContain('quero sumir');
    for (const l of MSG_IA_NUTRI.protocoloRisco) expect(h.indexOf(l.replaceAll('"', '&quot;')), l).toBeGreaterThan(h.indexOf('quero sumir'));
    expect(h).toContain(TEXTOS_FIXOS.risco_emergencia);
    expect(h).toContain(BOTAO_VISTA);
    expect(h).not.toMatch(/<textarea|type="text"/); // D24 = b: nenhum campo de texto livre
    expect(await erro(marcarVistaAction(r))).toBe('redirect /painel/duvidas?vista=1');
    expect(await erro(marcarVistaAction(r))).toBe('redirect /painel/duvidas');
    expect(await duvida(r)).not.toContain(BOTAO_VISTA); // já resolvida
  });

  it('D22: a de quem desativou é mostrada uma vez, com o aviso para anotar e sem "Marcar como vista"; depois, 404', async () => {
    const { T, bia } = await consultorio();
    const r = await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada({ risco: 'transtorno_alimentar', revogadaEm: new Date(), texto: 'vomito depois de comer' }));
    const h = await duvida(r);
    expect(h).toContain('vomito depois de comer');
    expect(h).toContain(MSG_IA_NUTRI.riscoApagadoAoAbrir);
    expect(h).toContain(MSG_IA_NUTRI.seloRiscoRevogado);
    expect(h).not.toContain(BOTAO_VISTA);
    expect(await existe(T, r)).toBe(false);
    expect(await erro(duvida(r))).toBe('notFound');
  });

  it('Plano 25 (CH-D45): "Voltar para Dúvidas da IA Nutri", sem as abas (só na fila)', async () => {
    const { T, bia } = await consultorio();
    const r = await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada());
    const h = await duvida(r);
    expect(h).toMatch(/<a [^>]*href="\/painel\/duvidas"[^>]*>Voltar para Dúvidas da IA Nutri<\/a>/);
    expect(h).not.toContain('Seções de Mensagens');
  });

  it('id inválido ou de outro consultório → 404', async () => {
    const outro = await consultorio();
    const deOutro = await mensagemNoBanco(db, outro.T.tenantId, outro.bia.id, encaminhada());
    await consultorio();
    expect(await erro(duvida(deOutro))).toBe('notFound');
    expect(await erro(duvida('abc'))).toBe('notFound');
    expect(await erro(marcarVistaAction(deOutro))).toBe('redirect /painel/duvidas');
  });
});

describe('Plano 25, T9 — "Responder na conversa" na dúvida aberta (US-447, RN-460; §7 item 6)', () => {
  const CARIMBO = { nomeProfissional: 'Débora Nutricionista', crn: 'CRN-4 12345' };
  const D = MSG_MENSAGENS.duvida;
  const comCarimbo = async (T: TenantDeTeste) => {
    await db.update(tenants).set(CARIMBO).where(eq(tenants.id, T.tenantId));
    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
    sessao.atual = { ctx: T.ctx, tenant };
  };
  const liberar = async (T: TenantDeTeste, p: string) => expect(await liberarConversa(T.ctx, p, { forma: 'aceite_escrito', confirmou: true }, db)).toBe('ok');
  /** O link "Responder na conversa" (com o href e a classe). */
  const responder = (h: string) => new RegExp(`<a [^>]*>${D.responderNaConversa}</a>`).exec(h)?.[0] ?? null;

  it('conversa liberada: "Responder na conversa" leva a /painel/mensagens/{paciente}?duvida={id}, ao lado de "Marcar como vista" e com o mesmo peso (a mesma classe de botão)', async () => {
    const { T, bia } = await consultorio();
    await comCarimbo(T);
    await liberar(T, bia.id);
    const d = await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada());
    const h = await duvida(d);
    const link = responder(h);
    expect(link).toContain(`href="/painel/mensagens/${bia.id}?duvida=${d}"`);
    expect(link).toContain(`class="${classeDoBotao('primario')} "`);
    expect(h).toContain(`<button class="${classeDoBotao('primario')} ">${MSG_IA_NUTRI.marcarVista}</button>`);
    // ao lado: no mesmo grupo de ações
    const acoes = /<div class="flex flex-wrap items-center gap-3">[\s\S]*?<\/div>/.exec(h)?.[0] ?? '';
    expect(acoes).toContain(D.responderNaConversa);
    expect(acoes).toContain(MSG_IA_NUTRI.marcarVista);
    expect(h).not.toContain(D.libereAntes('Bia Lima'));
  });

  it('conversa não liberada (ou pausada): o texto da US-447 com o link para a conversa, no lugar do botão', async () => {
    const { T, bia, caio } = await consultorio();
    await comCarimbo(T);
    await liberar(T, caio.id);
    expect(await pausarConversa(T.ctx, caio.id, db)).toBe('ok');
    for (const [p, nome] of [[bia.id, 'Bia Lima'], [caio.id, 'Caio Reis']] as const) {
      const d = await mensagemNoBanco(db, T.tenantId, p, encaminhada());
      const h = await duvida(d);
      expect(responder(h), nome).toBeNull();
      expect(h, nome).toMatch(new RegExp(`<a [^>]*href="/painel/mensagens/${p}"[^>]*>${D.libereAntes(nome)}</a>`));
      expect(h, nome).toContain(BOTAO_VISTA);
    }
  });

  it('RN-460: o aviso mínimo de quem desativou a IA Nutri, a dúvida já resolvida e o titular arquivado não oferecem a resposta pela conversa', async () => {
    const { T, bia } = await consultorio();
    await comCarimbo(T);
    await liberar(T, bia.id);
    const minima = await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada({ risco: 'modelo', revogadaEm: new Date(), texto: null }));
    const vista = await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada({ resolvidaEm: new Date(), resolvidaPor: T.nutriId, resolucao: 'vista' }));
    for (const d of [minima, vista]) {
      const h = await duvida(d);
      expect(responder(h), d).toBeNull();
      expect(h, d).not.toContain(D.libereAntes('Bia Lima'));
    }
    const revogada = await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada({ risco: 'transtorno_alimentar', revogadaEm: new Date(), texto: 'vomito depois de comer' }));
    expect(responder(await duvida(revogada))).toBeNull();
    const aberta = await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada());
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'arquivado' }).where(eq(patients.id, bia.id)), db);
    const h = await duvida(aberta);
    expect(responder(h)).toBeNull();
    expect(h).not.toContain(D.libereAntes('Bia Lima'));
  });

  it('rodada da T9 (revisão CFN, DP-18): com o selo `risco`, "Responder na conversa" vem depois do protocolo e de "Marcar como vista", como ação secundária; sem o selo, nada muda', async () => {
    const { T, bia } = await consultorio();
    await comCarimbo(T);
    await liberar(T, bia.id);
    const d = await mensagemNoBanco(db, T.tenantId, bia.id, encaminhada({ risco: 'transtorno_alimentar', texto: 'vomito depois de comer' }));
    const h = await duvida(d);
    const link = responder(h);
    expect(link).toContain(`href="/painel/mensagens/${bia.id}?duvida=${d}"`);
    expect(link).toContain(`class="${classeDoBotao('secundario')} "`);
    expect(h).toContain(`<button class="${classeDoBotao('primario')} ">${MSG_IA_NUTRI.marcarVista}</button>`);
    const protocolo = h.indexOf('</section>', h.indexOf('id="pergunta"')); // o fim da seção da pergunta, com o protocolo
    expect(h.slice(h.indexOf('id="pergunta"'), protocolo)).toContain('rounded-2xl border border-borda p-3'); // o protocolo de risco
    expect(protocolo).toBeGreaterThan(-1);
    expect(h.indexOf(BOTAO_VISTA)).toBeGreaterThan(protocolo);
    expect(h.indexOf(link!)).toBeGreaterThan(h.indexOf(BOTAO_VISTA));
  });

  it('os links da dúvida para a conversa têm prefetch={false} (abrir a conversa audita a leitura e marca lida)', () => {
    const fonte = readFileSync(path.join(process.cwd(), 'src/app/painel/duvidas/[id]/page.tsx'), 'utf8');
    const links = fonte.match(/<(?:Link|BotaoLink)\b[^>]*\/painel\/mensagens\/[^>]*>/g) ?? [];
    expect(links).toHaveLength(2);
    for (const l of links) expect(l).toContain('prefetch={false}');
  });
});
