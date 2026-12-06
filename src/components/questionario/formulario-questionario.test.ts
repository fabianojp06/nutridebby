import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MSG_RESPOSTA as M } from '@/modules/questionarios/constantes';
import { PERGUNTAS } from '../../../test/questionarios';

/** Plano 27, Tarefa 4 (§4.7, §7, QP-D42): a estrutura do formulário do questionário (o comportamento — diálogo de saída, foco, offline — no `e2e/questionario.spec.ts`). */
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
const { estadoFinalDaResposta, FormularioQuestionario } = await import('./formulario-questionario');

const html = renderToStaticMarkup(createElement(FormularioQuestionario, { perguntas: PERGUNTAS, endpoint: '/api/p/questionarios/x', volta: '/p/questionarios/x' }));

describe('FormularioQuestionario', () => {
  it('rótulos com "(obrigatória)", escolhas em fieldset/legend com alvos de 44 px, texto livre com limite', () => {
    expect(html).toMatch(/<label for="r_[^"]+"[^>]*>Qual é o principal motivo da consulta\? \(obrigatória\)<\/label>/);
    expect(html).toMatch(/<textarea[^>]*maxLength="5000"/);
    expect(html).toMatch(/<fieldset[^>]*><legend[^>]*>Usa algum medicamento\?<\/legend>/);
    expect(html).toMatch(/<p class="flex min-h-11 items-center gap-3"><input[^>]*type="radio"[^>]*value="sim"/);
    expect(html).toMatch(/type="checkbox"[^>]*value="Azia"/);
  });

  it('as regiões vivas existem antes do texto (sucesso em status, resumo e falha em alert) e o botão nasce desabilitado', () => {
    expect(html.indexOf('role="status"')).toBeLessThan(html.indexOf('<form'));
    expect(html.match(/role="alert"/g)).toHaveLength(2);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Enviar respostas<\/button>/);
    expect(html).not.toContain(M.enviado);
  });

  it('a confirmação própria de saída (QP-D42): "Sair sem enviar?…" com "Sair" e "Continuar respondendo", fechada', () => {
    expect(html).toMatch(/<dialog[^>]*aria-labelledby="questionario-sair"/);
    expect(html).not.toMatch(/<dialog[^>]*\bopen\b/);
    expect(html).toContain(M.sair.pergunta);
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Sair<\/button>/);
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Continuar respondendo<\/button>/);
  });

  it('o foco do diálogo vai a "Continuar respondendo" pela marca, não pelo autofocus (revisão final do PR 2; o foco em si, no E2E)', () => {
    // criado no cliente (navegação suave de Hoje), o `autoFocus` do React não vira atributo e o showModal focaria "Sair"
    expect(html).toMatch(/<button[^>]*data-continuar=""[^>]*>Continuar respondendo<\/button>/);
    expect(html).not.toMatch(/<button[^>]*data-continuar=""[^>]*>Sair<\/button>/);
    expect(html).not.toMatch(/autofocus/i);
  });
});

describe('estadoFinalDaResposta (RN-527, RN-559; Tarefa 6: o 409 deixava o formulário aberto com o botão ativo)', () => {
  it('409 já respondido ou fechado, 410 link inválido e o 404 do app com estado: o texto final da §6.2, e o formulário sai', () => {
    expect(estadoFinalDaResposta(409, { estado: 'respondido', erro: M.respondido })).toBe(M.respondido);
    // decisão da orquestradora (24/11): no envio, o envio fechado (ex.: cancelado pela remarcação) diz que o digitado não foi
    expect(estadoFinalDaResposta(409, { estado: 'fechado', erro: M.fechado })).toBe(M.fechadoNoEnvio);
    expect(estadoFinalDaResposta(409, {})).toBe(M.fechadoNoEnvio);
    expect(M.fechadoNoEnvio).toBe('Este questionário não está mais aberto, e as respostas que você digitou não foram enviadas.');
    expect(estadoFinalDaResposta(410, { estado: 'invalido', erro: M.invalido })).toBe(M.invalido);
    expect(estadoFinalDaResposta(404, { estado: 'invalido', erro: M.fechado })).toBe(M.fechadoNoEnvio);
  });

  it('o texto vem do estado, nunca do corpo da rota', () => {
    expect(estadoFinalDaResposta(409, { estado: 'respondido', erro: '<b>outro texto</b>' })).toBe(M.respondido);
  });

  it('o que dá para tentar de novo não fecha: erro de campo (400), muitas tentativas (429), sessão (401/403), servidor (500), 404 sem estado', () => {
    for (const [status, corpo] of [
      [400, { erros: { x: 'Responda: X' } }],
      [413, { erros: { geral: M.grande } }],
      [429, { estado: 'limite', erro: M.limite }],
      [401, { erro: 'Sessão expirada' }],
      [403, { erro: 'Aceite o termo' }],
      [500, {}],
      [404, {}],
    ] as const)
      expect(estadoFinalDaResposta(status, corpo), String(status)).toBeNull();
  });
});
