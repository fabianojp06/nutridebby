import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../../../test/pacientes';

/**
 * Plano 29, T4 (US-602, RN-610, TN-D57, TN-D58, §7): a lista de Notas com o banco de verdade — abas, o aviso numa caixa
 * neutra, os cartões (prévia com `line-clamp-3 break-words`, "Atualizada em", selo "Fixada"), "Fixar no topo"/"Desafixar"
 * com o nome acessível "{ação}: {título}", o texto do limite de 10 junto do cartão e a região da mensagem com o foco.
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));

const { default: Notas } = await import('./page');
const { closeDb } = await import('@/db/client');
const { MSG_NOTAS: M, MSG_TAREFAS } = await import('@/modules/tarefas/constantes');
const { criarNota, fixarNota } = await import('@/modules/tarefas/notas');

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
const html = async (sp: Record<string, string> = {}) => renderToStaticMarkup(await Notas({ searchParams: Promise.resolve(sp) } as never));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/[ \t\n]+/g, ' ');
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const link = (h: string, rotulo: string) => new RegExp(`<a ([^>]*)>${escapar(rotulo)}</a>`).exec(h)?.[1] ?? '';
const nav = (h: string, rotulo: string) => new RegExp(`<nav aria-label="${rotulo}"[^>]*>([\\s\\S]*?)</nav>`).exec(h)?.[1] ?? '';
/** Os cartões da lista (cada `<li>`), na ordem. */
const cartoes = (h: string) => [...(/<ul [^>]*>([\s\S]*)<\/ul>/.exec(h.slice(h.indexOf('</nav>')))?.[1] ?? '').matchAll(/<li [^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
const botao = (h: string, rotulo: string) => new RegExp(`<button ([^>]*)>${escapar(rotulo)}</button>`).exec(h)?.[1] ?? '';
const AVISO = `<p class="rounded-2xl border border-borda bg-linha p-3 text-texto">${escapar(M.aviso)}</p>`;

describe('/painel/tarefas/notas (US-602, RN-610)', () => {
  it('abas com aria-current em "Notas"; h1 "Notas"; "Nova nota"; o aviso numa caixa neutra, fora do componente Aviso', async () => {
    await tenant();
    const h = await html();
    const abas = nav(h, MSG_TAREFAS.abas.rotulo);
    expect(link(abas, 'Notas')).toContain('aria-current="page"');
    expect(link(abas, 'Tarefas')).not.toContain('aria-current');
    expect(h).toMatch(/<h1 id="titulo-notas" tabindex="-1"[^>]*>Notas<\/h1>/);
    expect(link(h, M.nova)).toContain('href="/painel/tarefas/notas/nova"');
    // TN-D57: caixa neutra, sem papel de região viva e sem as cores de alerta do `Aviso`
    expect(h).toMatch(new RegExp(AVISO));
    expect(h).not.toMatch(/bg-aviso-fundo|role="alert"/);
  });

  it('vazio: "Nenhuma nota ainda." e o botão "Nova nota"', async () => {
    await tenant();
    const h = await html();
    expect(texto(h)).toContain(M.vazia);
    expect(link(h, M.nova)).toContain('href="/painel/tarefas/notas/nova"');
  });

  it('cartões: título (link), prévia com line-clamp-3 break-words, "Atualizada em {data} às {hora}", selo "Fixada"; fixadas primeiro', async () => {
    const T = await tenant();
    const a = await criarNota(T.ctx, { titulo: 'Fornecedores', texto: 'Laboratório\nBalança' }, { agora: new Date('2026-11-17T13:05:00Z') });
    await criarNota(T.ctx, { titulo: 'Contas do mês', texto: 'Luz' }, { agora: new Date('2026-11-18T13:05:00Z') });
    await fixarNota(T.ctx, a.id, true);
    const h = await html();
    expect(T.tenant.fuso).toBe('America/Sao_Paulo');
    const [primeiro, segundo] = cartoes(h);
    expect(texto(primeiro)).toContain('Fornecedores');
    expect(texto(primeiro)).toContain(M.fixar.selo);
    expect(texto(primeiro)).toContain(M.atualizada('17/11/2026', '10:05'));
    expect(link(primeiro, 'Fornecedores')).toContain(`href="/painel/tarefas/notas/${a.id}"`);
    expect(link(primeiro, 'Fornecedores')).toMatch(/class="[^"]*\bbreak-words\b/);
    expect(primeiro).toMatch(/<p class="[^"]*\bline-clamp-3\b[^"]*\bbreak-words\b[^"]*">Laboratório\nBalança<\/p>/);
    expect(texto(segundo)).toContain('Contas do mês');
    expect(texto(segundo)).not.toContain(M.fixar.selo);
  });

  it('"Fixar no topo"/"Desafixar" num formulário POST por cartão, com o nome acessível "{ação}: {título}" e alvo de 44 px', async () => {
    const T = await tenant();
    const a = await criarNota(T.ctx, { titulo: 'Fornecedores', texto: 'x' });
    const b = await criarNota(T.ctx, { titulo: 'Contas', texto: 'y' });
    await fixarNota(T.ctx, a.id, true);
    const h = await html();
    const [fixada, outra] = cartoes(h);
    expect(botao(fixada, M.fixar.desafixar)).toContain('aria-label="Desafixar: Fornecedores"');
    expect(botao(fixada, M.fixar.desafixar)).toMatch(/class="[^"]*\bmin-h-11\b/);
    expect(fixada).toContain(`<input type="hidden" name="id" value="${a.id}"/>`);
    expect(fixada).toContain('<input type="hidden" name="fixar" value="0"/>');
    expect(botao(outra, M.fixar.fixar)).toContain('aria-label="Fixar no topo: Contas"');
    expect(outra).toContain(`<input type="hidden" name="id" value="${b.id}"/>`);
    expect(outra).toContain('<input type="hidden" name="fixar" value="1"/>');
    expect(fixada).not.toContain(M.fixar.fixar);
    expect(h.match(/<form /g)).toHaveLength(2);
    // sem o limite, nenhum aria-describedby nos botões
    expect(h).not.toContain('aria-describedby');
  });

  it('?erro=fixadas&nota={id}: o texto do limite visível junto do cartão, ligado ao botão por aria-describedby, na região que recebe o foco', async () => {
    const T = await tenant();
    const a = await criarNota(T.ctx, { titulo: 'Fornecedores', texto: 'x' });
    const b = await criarNota(T.ctx, { titulo: 'Contas', texto: 'y' });
    const h = await html({ erro: 'fixadas', nota: a.id, envio: '7' });
    const doA = cartoes(h).find((c) => c.includes(a.id))!;
    const doB = cartoes(h).find((c) => c.includes(b.id))!;
    const idDoErro = /aria-describedby="([^"]+)"/.exec(botao(doA, M.fixar.fixar))?.[1];
    expect(idDoErro).toBeTruthy();
    expect(doA).toMatch(new RegExp(`<p id="${idDoErro}" role="status" tabindex="-1"[^>]*>${escapar(M.fixar.limite)}</p>`));
    expect(doB).not.toContain(M.fixar.limite);
    expect(botao(doB, M.fixar.fixar)).not.toContain('aria-describedby');
    expect(h.match(new RegExp(escapar(M.fixar.limite), 'g'))).toHaveLength(1);
    // nota que não está na lista (apagada no meio, id inventado): o texto vai para a região do topo
    for (const nota of ['nao-e-uuid', crypto.randomUUID()]) {
      const sem = await html({ erro: 'fixadas', nota });
      expect(sem, nota).toMatch(new RegExp(`<p role="status" tabindex="-1"[^>]*>${escapar(M.fixar.limite)}</p>`));
    }
  });

  it('a região role="status" com tabIndex=-1 fica sempre montada; ?ok= mostra os cinco textos; chave desconhecida, nada', async () => {
    await tenant();
    expect(await html()).toMatch(/<p role="status" tabindex="-1"[^>]*><\/p>/);
    expect(Object.keys(M.ok)).toEqual(['criada', 'salva', 'excluida', 'fixada', 'desafixada']);
    for (const [ok, msg] of Object.entries(M.ok)) expect(await html({ ok })).toMatch(new RegExp(`<p role="status" tabindex="-1"[^>]*>${escapar(msg)}</p>`));
    expect(await html({ ok: '<b>x</b>' })).toMatch(/<p role="status" tabindex="-1"[^>]*><\/p>/);
    expect(await html({ erro: 'outra' })).toMatch(/<p role="status" tabindex="-1"[^>]*><\/p>/);
    // a falha do "Fixar no topo" sem JavaScript (erro inesperado de gravação): texto próprio na região do topo (T4, Minor),
    // não o "salvar" do formulário
    expect(M.erroFixar).toBe('Não foi possível fixar a nota. Tente de novo.');
    expect(await html({ erro: 'falha' })).toMatch(new RegExp(`<p role="status" tabindex="-1"[^>]*>${escapar(M.erroFixar)}</p>`));
    expect(await html({ erro: 'falha' })).not.toContain(M.erroGeral);
  });

  it('outro consultório: nada das notas de lá', async () => {
    const A = await tenant();
    await criarNota(A.ctx, { titulo: 'Segredo de A', texto: 'x' });
    await tenant();
    const h = await html();
    expect(h).not.toContain('Segredo de A');
    expect(texto(h)).toContain(M.vazia);
  });
});
