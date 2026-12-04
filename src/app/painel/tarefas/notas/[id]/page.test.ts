import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../../../../test/pacientes';

/**
 * Plano 29, T4 (US-602, RN-610, TN-D57, TN-D58, §7): "Nova nota" e a tela da nota com o banco de verdade — o aviso no topo
 * do formulário, as ajudas com os limites ligadas por aria-describedby, o texto completo com `whitespace-pre-wrap
 * break-words`, "Salvar nota" e "Excluir nota", e nenhum "Fixar" na página (só no cartão da lista).
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));

const { default: NovaNota } = await import('../nova/page');
const { default: TelaDaNota } = await import('./page');
const { closeDb } = await import('@/db/client');
const { MSG_NOTAS: M } = await import('@/modules/tarefas/constantes');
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
const nova = async () => renderToStaticMarkup(await NovaNota());
const tela = async (id: string, sp: Record<string, string> = {}) =>
  renderToStaticMarkup(await TelaDaNota({ params: Promise.resolve({ id }), searchParams: Promise.resolve(sp) } as never));
const texto = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/[ \t\n]+/g, ' ');
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tag = (h: string, nome: string, id: string) => new RegExp(`<${nome} ([^>]*\\bid="${id}"[^>]*)>`).exec(h)?.[1] ?? '';
const AVISO = `<p class="rounded-2xl border border-borda bg-linha p-3 text-texto">${escapar(M.aviso)}</p>`;

/** O formulário da nota: título e texto com os limites e as ajudas, ligadas por aria-describedby. */
function conferirCampos(h: string) {
  const titulo = tag(h, 'input', 'titulo');
  expect(titulo).toContain('name="titulo"');
  expect(titulo).toContain('maxLength="120"');
  expect(titulo).toContain('aria-describedby="titulo-dica"');
  expect(h).toMatch(new RegExp(`<label for="titulo"[^>]*>${M.campos.titulo}</label>`));
  expect(h).toMatch(new RegExp(`<p id="titulo-dica"[^>]*>${escapar(M.campos.ajudaTitulo)}</p>`));
  const area = tag(h, 'textarea', 'texto');
  expect(area).toContain('name="texto"');
  expect(area).toContain('maxLength="10000"');
  expect(area).toContain('aria-describedby="texto-dica"');
  expect(area).toMatch(/class="[^"]*\bwhitespace-pre-wrap\b[^"]*\bbreak-words\b/);
  expect(h).toMatch(new RegExp(`<label for="texto"[^>]*>${M.campos.texto}</label>`));
  expect(h).toMatch(new RegExp(`<p id="texto-dica"[^>]*>${escapar(M.campos.ajudaTexto)}</p>`));
  expect(h).toMatch(new RegExp(`<button [^>]*type="submit"[^>]*>${M.salvar}</button>`));
  // o aviso fica no topo do formulário (antes do primeiro campo), numa caixa neutra
  expect(h).toMatch(new RegExp(AVISO));
  expect(h.search(new RegExp(AVISO))).toBeLessThan(h.indexOf('id="titulo"'));
  // TN-D58: fixar só no cartão da lista
  expect(h).not.toContain(M.fixar.fixar);
  expect(h).not.toContain(M.fixar.desafixar);
}

describe('/painel/tarefas/notas/nova (US-602)', () => {
  it('h1 "Nova nota"; o aviso no topo do formulário; ajudas com os limites; "Salvar nota"; sem "Excluir nota"', async () => {
    await tenant();
    const h = await nova();
    expect(h).toMatch(/<h1 id="titulo-nota" tabindex="-1"[^>]*>Nova nota<\/h1>/);
    conferirCampos(h);
    expect(h).not.toContain(M.excluir);
    expect(h).not.toContain('name="id"');
    expect(h).toMatch(/<a [^>]*href="\/painel\/tarefas\/notas"[^>]*>Voltar para Notas<\/a>/);
  });
});

describe('/painel/tarefas/notas/[id] (US-602, RN-610)', () => {
  it('h1 "Nota"; o texto completo no campo (whitespace-pre-wrap break-words); "Atualizada em"; "Excluir nota"; nenhum "Fixar", nem na fixada', async () => {
    const T = await tenant();
    const corpo = 'Laboratório: (11) 4002-8922\n\n  Balança: revisar em março';
    const { id } = await criarNota(T.ctx, { titulo: 'Fornecedores', texto: corpo }, { agora: new Date('2026-11-17T13:05:00Z') });
    await fixarNota(T.ctx, id, true);
    const h = await tela(id);
    expect(h).toMatch(/<h1 id="titulo-nota" tabindex="-1"[^>]*>Nota<\/h1>/);
    conferirCampos(h);
    expect(tag(h, 'input', 'titulo')).toContain('value="Fornecedores"');
    expect(h).toMatch(new RegExp(`<textarea [^>]*id="texto"[^>]*>${escapar(corpo)}</textarea>`));
    expect(h).toContain(`<input type="hidden" name="id" value="${id}"/>`);
    expect(texto(h)).toContain(M.atualizada('17/11/2026', '10:05'));
    expect(h).toMatch(new RegExp(`<button [^>]*type="button"[^>]*>${M.excluir}</button>`));
  });

  it('nota de outro consultório, inexistente ou id inválido: "Nota não encontrada." e "Voltar para Notas", sem o formulário', async () => {
    const outro = await tenant();
    const { id: deFora } = await criarNota(outro.ctx, { titulo: 'De fora', texto: 'Segredo' });
    await tenant();
    for (const id of [deFora, randomUUID(), 'nao-e-uuid']) {
      const h = await tela(id);
      expect(texto(h), id).toContain(M.naoEncontrada);
      expect(h, id).toMatch(/<a [^>]*href="\/painel\/tarefas\/notas"[^>]*>Voltar para Notas<\/a>/);
      expect(h, id).not.toContain('name="titulo"');
      expect(h, id).not.toContain('Segredo');
    }
  });
});
