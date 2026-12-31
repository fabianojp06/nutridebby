import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// O Vitest roda sem DOM: o estado que a action devolveu entra pelo useActionState.
const estado = vi.hoisted(() => ({ atual: {} as { erro?: string } }));
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), useActionState: () => [estado.atual, () => {}, false] }));
const { CopiarParaModelos } = await import('./copiar');

const botao = () => renderToStaticMarkup(createElement(CopiarParaModelos, { acao: async () => ({}) }));

describe('"Copiar para meus modelos"', () => {
  it('a mensagem de erro da action aparece na tela, anunciada (role="alert")', () => {
    estado.atual = { erro: 'Este plano saiu da biblioteca. Escolha outro.' };
    expect(botao()).toMatch(/<p role="alert"[^>]*>Este plano saiu da biblioteca\. Escolha outro\.<\/p>/);
    estado.atual = {};
    expect(botao()).not.toContain('role="alert"');
  });
});
