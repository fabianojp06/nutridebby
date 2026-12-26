import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Sem DOM: o estado "pendente" do useTransition vem de um mock.
const estado = vi.hoisted(() => ({ pendente: false }));
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useTransition: () => [estado.pendente, () => undefined] }));
vi.mock('./actions', () => ({ desligarLembreteAction: vi.fn(), pausarLembretesAction: vi.fn() }));
const { LembretesDoPaciente } = await import('./interruptor');

const lembrete = { id: 'l1', resumo: 'Água às 10h', textoDaNutri: null, desligado: false } as never;
const tela = () => renderToStaticMarkup(createElement(LembretesDoPaciente, { lembretes: [lembrete], pausado: false }));

describe('lembretes do portal: o indicador de espera', () => {
  beforeEach(() => { estado.pendente = false; });

  it('parado: sem arco e sem aria-busy', () => {
    const h = tela();
    expect(h).not.toContain('<svg');
    expect(h).not.toContain('aria-busy');
  });

  it('salvando: arco ao lado de "Ligado" e no botão de pausar, ambos com aria-busy', () => {
    estado.pendente = true;
    const h = tela();
    expect(h.match(/aria-busy="true"/g)).toHaveLength(2);
    expect(h).toMatch(/<svg aria-hidden="true"[\s\S]*?<\/svg>Ligado/);
    expect(h).toMatch(/<svg aria-hidden="true"[\s\S]*?<\/svg>Pausar todos os lembretes/);
  });
});
