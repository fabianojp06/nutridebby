import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG_LAMINA } from '@/modules/conteudo/lamina-modelos';

// 26/12/2026: a espera da lâmina mostra o arco (decorativo) junto do texto. Sem DOM: o estado do useActionState vem de um mock.
const estado = vi.hoisted(() => ({ pendente: false }));
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useActionState: (_acao: unknown, inicial: unknown) => [inicial, () => undefined, estado.pendente] }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));

const { LaminaForm } = await import('./[modelo]/lamina-form');
const { AvisoDaLamina } = await import('./aviso-da-lamina');

const form = () => renderToStaticMarkup(createElement(LaminaForm, { modeloId: 'orientacao-geral', acao: async () => ({}) }));

describe('Lâmina: o indicador de espera', () => {
  beforeEach(() => { estado.pendente = false; });

  it('aviso na página do conteúdo: arco antes de "Gerando a lâmina…", no status que já existia', () => {
    const h = renderToStaticMarkup(createElement(AvisoDaLamina, { contentId: 'c1', estado: 'gerando', modelo: null, pronta: false }));
    expect(h).toMatch(/<p role="status"[^>]*><svg aria-hidden="true"[\s\S]*?<\/svg>/);
    expect(h).toContain(MSG_LAMINA.gerando);
  });

  it('formulário parado: sem arco nem aria-busy', () => {
    const h = form();
    expect(h).not.toContain('<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"');
    expect(h).not.toContain('aria-busy="true"');
  });

  it('enviando: o botão de gerar fica desligado e ocupado, com o arco e a marca de carga própria', () => {
    estado.pendente = true;
    const h = form();
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>[\s\S]*?<svg aria-hidden="true"[\s\S]*?<\/svg>/);
    expect(h).toMatch(/<button[^>]*aria-busy="true"[^>]*data-carga-propria|<button[^>]*data-carga-propria[^>]*aria-busy="true"/);
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*>/);
  });
});
