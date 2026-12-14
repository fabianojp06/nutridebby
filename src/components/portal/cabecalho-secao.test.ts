import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CABECALHO_PEDIDO_DA_COPIA } from '@/app/sw-regras';
import { MSG_PORTAL_MENSAGENS } from '@/modules/mensagens/constantes';
import { CabecalhoSecao } from './cabecalho-secao';

// Plano 25, T7 (§4.1 "Portal", §7.3, RN-473, US-443): o atalho da conversa no cabeçalho.
const pedido = vi.hoisted(() => ({ cabecalhos: new Headers(), naFaixa: null as number | null }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => pedido.cabecalhos }));
vi.mock('@/modules/mensagens/conversa', () => ({ mensagensNaFaixa: vi.fn(async () => pedido.naFaixa) }));
vi.mock('@/modules/portal/exames-enviados', () => ({ examesVisiveis: async () => true, temEnvioVisivel: async () => false }));
const { mensagensDaFaixa, molduraComExames, molduraDaSecao } = await import('@/app/p/moldura');

const MARCA = { nome: 'Consultório Debby', cor: '#1d6b5a', corNoEscuro: '#6fcfb2', logoUrl: null };
const faixa = (mensagens: number | null = null) => renderToStaticMarkup(createElement(CabecalhoSecao, { marca: MARCA, titulo: 'Hoje', mensagens }));
const link = (h: string) => /<a [^>]*href="\/p\/mensagens"[^>]*>/.exec(h);
const P = MSG_PORTAL_MENSAGENS.entrada;

// Proposta B, PR 3: o link "Mensagens" da faixa virou o ícone do cabeçalho (AtalhoDaConversa, o mesmo de Hoje); o texto "Mensagens ({n})"
// passou a ser o nome acessível, o número continua escrito (no selo) e as regras (RN-473) são as mesmas.
describe('CabecalhoSecao — o atalho da conversa (Plano 25, T7; Proposta B)', () => {
  beforeEach(() => {
    pedido.cabecalhos = new Headers();
    pedido.naFaixa = null;
  });

  it('sem conversa (null ou ausente): nenhum link', () => {
    expect(faixa(null)).not.toContain('/p/mensagens');
    expect(faixa()).not.toContain('/p/mensagens');
  });

  it('sem não lidas: nome acessível "Mensagens", sem contador; 48 px, ao lado do título e do consultório', () => {
    const h = faixa(0);
    const a = link(h);
    expect(a?.[0]).toContain(`aria-label="${P.rotulo}"`);
    expect(a?.[0]).toMatch(/class="[^"]*\bsize-12\b/);
    expect(h).not.toMatch(/rounded-full border border-borda bg-erro/);
    expect(h).toMatch(/<header[^>]*><div class="min-w-0">(?:(?!<\/header>).)*Acompanhamento com Consultório Debby(?:(?!<\/header>).)*href="\/p\/mensagens"/);
    expect(h).toMatch(/<h1[^>]*>Hoje<\/h1>/);
  });

  it('com não lidas: o número escrito e o nome acessível no singular e no plural', () => {
    const um = faixa(1);
    expect(link(um)?.[0]).toContain('aria-label="Mensagens, 1 não lida"');
    expect(um).toMatch(/aria-hidden="true"[^>]*>1<\/span>/);
    const tres = faixa(3);
    expect(link(tres)?.[0]).toContain('aria-label="Mensagens, 3 não lidas"');
    expect(tres).toMatch(/aria-hidden="true"[^>]*>3<\/span>/);
  });

  it('RN-473: o link não faz prefetch (abrir a conversa grava auditRead e avança o "lido")', () => {
    const fonte = readFileSync('src/components/portal/atalho-da-conversa.tsx', 'utf8');
    expect(fonte).toMatch(/<Link\s+href="\/p\/mensagens"\s+prefetch=\{false\}/);
  });
});

describe('moldura da seção — o número do link (Plano 25, T7)', () => {
  beforeEach(() => {
    pedido.cabecalhos = new Headers();
    pedido.naFaixa = null;
  });
  const acesso = { tenant: { nomeExibicao: 'Consultório Debby', corMarca: '#1d6b5a' }, ctx: { tenantId: 't', role: 'paciente', patientId: 'p', actorUserId: 'u' } } as never;

  it('sem conversa → null; com conversa → as não lidas', async () => {
    expect(await mensagensDaFaixa({} as never)).toBeNull();
    pedido.naFaixa = 2;
    expect(await mensagensDaFaixa({} as never)).toBe(2);
    expect((await molduraDaSecao(acesso)).mensagens).toBe(2);
  });

  it('RN-473: na busca da cópia guardada (cabeçalho do service worker), o link sai sem contador; sem conversa continua sem link', async () => {
    pedido.cabecalhos = new Headers({ [CABECALHO_PEDIDO_DA_COPIA]: '1' });
    pedido.naFaixa = 4;
    expect(await mensagensDaFaixa({} as never)).toBe(0);
    expect((await molduraDaSecao(acesso)).mensagens).toBe(0);
    pedido.naFaixa = null;
    expect(await mensagensDaFaixa({} as never)).toBeNull();
  });

  it('Hoje monta a moldura com o número já lido (molduraComExames); sem o número, sem link', () => {
    expect(molduraComExames({ nomeExibicao: 'X', corMarca: '#1d6b5a' } as never, true, 3).mensagens).toBe(3);
    expect(molduraComExames({ nomeExibicao: 'X', corMarca: '#1d6b5a' } as never, true).mensagens).toBeNull();
  });
});
