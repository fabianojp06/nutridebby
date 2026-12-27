import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG_AUTORIZACAO } from '@/modules/ia/constantes';

// 26/12/2026: ao enviar o termo em papel, o botão mostra o indicador e "Enviando o termo…". Sem DOM: o estado `enviando`
// (primeiro useState com valor booleano) vem de um mock.
const estado = vi.hoisted(() => ({ enviando: false }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }) }));
vi.mock('react', async (original) => {
  const real = await original<typeof import('react')>();
  return {
    ...real,
    useState: (inicial: unknown) => (typeof inicial === 'boolean' ? [estado.enviando, () => undefined] : real.useState(inicial)),
  };
});

const { TermoPapelForm } = await import('./termo-papel-form');
const render = () => renderToStaticMarkup(createElement(TermoPapelForm, { patientId: 'p1', versao: '1', destino: 'x' }));
const botao = (h: string) => h.match(/<button[^>]*type="submit"[^>]*>[\s\S]*?<\/button>/)![0];

describe('Termo em papel: indicador de envio', () => {
  beforeEach(() => { estado.enviando = false; });

  it('parado: "Salvar", sem indicador nem aria-busy', () => {
    const b = botao(render());
    expect(b).toContain('>Salvar</button>');
    expect(b).not.toContain('<svg');
    expect(b).not.toContain('aria-busy');
    expect(b).toContain('data-carga-propria');
  });

  it('enviando: indicador, "Enviando o termo…", desligado e ocupado, sem role novo', () => {
    estado.enviando = true;
    const h = render();
    const b = botao(h);
    expect(b).toContain('<svg aria-hidden="true"');
    expect(b).toContain(`${MSG_AUTORIZACAO.enviandoTermo}</button>`);
    expect(b).toMatch(/disabled=""/);
    expect(b).toContain('aria-busy="true"');
    expect(h).not.toContain('role="status"');
  });
});
