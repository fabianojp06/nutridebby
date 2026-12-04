import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';
import type { EstadoDoLink } from '@/modules/questionarios/link';
import { PERGUNTAS } from '../../../../test/questionarios';

/** Plano 27, Tarefa 4 (US-524, RN-528, QP-D40; §6.2): a página do link — estrutura e textos (o módulo é testado em link.test.ts). */
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/env', () => ({ getEnv: () => ({ TRUSTED_PROXIES: '' }) }));
vi.mock('@/lib/ip', () => ({ clientIp: () => '203.0.113.1', clientIpDoLimite: () => '203.0.113.1' }));
const estado = vi.hoisted(() => ({ link: null as unknown as EstadoDoLink }));
vi.mock('@/modules/questionarios/link', () => ({ abrirPeloLink: async () => estado.link }));
const { default: Pagina, metadata } = await import('./page');

const pagina = async () => renderToStaticMarkup(await Pagina({ params: Promise.resolve({ token: 'T'.repeat(92) }) } as never));

describe('/questionario/[token] (US-524, RN-528)', () => {
  beforeEach(() => {
    estado.link = {
      estado: 'aberto',
      consultorio: 'Consultório Debby',
      fuso: 'America/Sao_Paulo',
      formulario: { introducao: 'Responda com calma.\nObrigada!', perguntas: PERGUNTAS, consultaInicio: new Date('2026-11-20T17:00:00Z') },
    };
  });

  it('<title> fixo, fora dos buscadores e sem Referer (o nome do modelo nunca vai à aba)', () => {
    expect(metadata).toEqual({ title: 'Questionário pré-consulta', robots: { index: false, follow: false }, referrer: 'no-referrer' });
  });

  it('aberto: h1 "Questionário de {consultório}", a data da consulta, a abertura, o aviso com quem cuida dos dados e o termo em details, as perguntas', async () => {
    const html = await pagina();
    // sempre no claro (QP-D40): o main não leva data-tema
    expect(html).toMatch(/^<main class="[^"]*\bbg-fundo\b/);
    expect(html).not.toContain('data-tema');
    expect(html).toMatch(/<h1[^>]*>Questionário de Consultório Debby<\/h1>/);
    expect(html).toContain('Para a sua consulta de 20/11/2026 às 14:00');
    expect(html).toMatch(/<p class="[^"]*whitespace-pre-line[^"]*">Responda com calma\.\nObrigada!<\/p>/);
    expect(html).toContain(M.aviso);
    expect(html).toContain('Quem cuida dos seus dados é Consultório Debby.');
    expect(html).toMatch(/<details><summary[^>]*>Veja como seus dados são tratados<\/summary>/);
    // nenhum utilitário de display no summary (block também tira o display: list-item): o marcador ▶/▼ do details
    // continua (molde ajuda-seguranca.tsx); min-h-11 mantém os 44 px
    const summary = html.match(/<summary class="([^"]*)"/)?.[1] ?? '';
    expect(summary).toMatch(/\bmin-h-11\b/);
    expect(summary).not.toMatch(/(^|\s)([a-z0-9-]+:)*!?(block|inline|inline-block|flex|inline-flex|grid|inline-grid|contents|table|inline-table|table-[a-z-]+|flow-root|hidden)(\s|$)/);
    expect(html.indexOf(M.aviso)).toBeLessThan(html.indexOf('Quem cuida dos seus dados'));
    expect(html.indexOf('Veja como seus dados')).toBeLessThan(html.indexOf('Qual é o principal motivo da consulta?'));
    expect(html).toContain('Qual é o principal motivo da consulta? (obrigatória)');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Enviar respostas<\/button>/); // até a hidratação (P09-04)
  });

  it.each([
    ['invalido', M.invalido],
    ['respondido', M.respondido],
    ['fechado', M.fechado],
    ['limite', M.limite],
  ] as const)('%s: h1 genérico e o texto da RN-527, sem formulário', async (e, texto) => {
    estado.link = { estado: e };
    const html = await pagina();
    expect(html).toMatch(/<h1[^>]*>Questionário pré-consulta<\/h1>/);
    expect(html).toContain(texto);
    expect(html).not.toContain('<form');
  });
});
