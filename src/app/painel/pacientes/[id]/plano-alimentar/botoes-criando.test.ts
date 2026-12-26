import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG_CRIANDO } from '@/modules/plano-alimentar/constantes';

// 25/12/2026: ao criar um plano, o botão mostra o indicador e diz o que está acontecendo ("Criando o plano…"), em vez de só
// ficar apagado. Sem DOM (o repo não tem @testing-library): o estado "pendente" do useActionState vem de um mock.
const estado = vi.hoisted(() => ({ pendente: false }));
vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), useActionState: (_acao: unknown, inicial: unknown) => [inicial, () => undefined, estado.pendente] }));
vi.mock('./actions', () => ({}));
vi.mock('@/app/painel/planos/modelos/actions', () => ({}));

const { BotaoAcao } = await import('./botao-acao');
const { CriarDeModelo } = await import('./criar-de-modelo');

const botao = (emAndamento?: string) => renderToStaticMarkup(createElement(BotaoAcao, { acao: async () => ({}), rotulo: 'Criar plano', emAndamento }));
const modelo = () => renderToStaticMarkup(createElement(CriarDeModelo, { acao: async () => ({}), modelos: [{ id: 'm1', titulo: 'Modelo 1' }] }));

describe('Criar plano (BotaoAcao): o indicador de criação', () => {
  beforeEach(() => { estado.pendente = false; });

  it('parado: o rótulo de sempre, sem indicador e com a região viva vazia (pronta para anunciar)', () => {
    const h = botao(MSG_CRIANDO.plano);
    expect(h).toContain('>Criar plano</button>');
    expect(h).not.toContain('<svg');
    expect(h).not.toContain('aria-busy');
    expect(h).toContain('<span aria-live="polite" class="sr-only"></span>');
    expect(h).not.toContain('role="status"');
  });

  it('criando: indicador, texto "Criando o plano…", botão desligado e ocupado, e o aviso para o leitor de tela', () => {
    estado.pendente = true;
    const h = botao(MSG_CRIANDO.plano);
    expect(h).toContain('<svg aria-hidden="true"');
    expect(h).toContain('Criando o plano…</button>');
    expect(h).toMatch(/<button[^>]*disabled=""/);
    expect(h).toContain('aria-busy="true"');
    expect(h).toContain('<span aria-live="polite" class="sr-only">Criando o plano…</span>');
  });

  it('sem texto próprio, o rótulo fica e só o indicador aparece (os outros botões do editor não mudam de texto)', () => {
    estado.pendente = true;
    const h = botao();
    expect(h).toContain('<svg aria-hidden="true"');
    expect(h).toContain('Criar plano</button>');
  });
});

describe('Criar a partir de modelo (CriarDeModelo): o indicador de criação', () => {
  beforeEach(() => { estado.pendente = false; });
  it('parado: o rótulo de sempre', () => {
    const h = modelo();
    expect(h).toContain('Criar a partir de modelo</button>');
    expect(h).not.toContain('<svg');
  });
  it('criando: indicador e "Criando o plano a partir do modelo…"', () => {
    estado.pendente = true;
    const h = modelo();
    expect(h).toContain('<svg aria-hidden="true"');
    expect(h).toContain(`${MSG_CRIANDO.daModelo}</button>`);
    expect(h).toContain(`<span aria-live="polite" class="sr-only">${MSG_CRIANDO.daModelo}</span>`);
    expect(h).not.toContain('role="status"'); // o e2e procura o status da tela (getByRole) em modo estrito: um a mais quebra os testes
    expect(h).toContain('aria-busy="true"');
  });
});
