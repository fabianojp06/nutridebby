import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createElement, type ComponentType, type ReactElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';

// SUS-128 (continuação): o envio sem JavaScript de um formulário cuja action DEVOLVE estado. Mesmo arnês de
// `consulta/[token]/acoes.test.ts` (lá está a explicação do laço): o `useActionState` conta as chamadas e lança depois de
// um teto, em vez de pendurar o Vitest. Aqui, as telas que faltavam e a guarda que barra o padrão nas próximas.
const contagem = vi.hoisted(() => ({ chamadas: 0 }));
const TETO = 400;
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  return {
    ...real,
    useActionState: ((...args: Parameters<typeof real.useActionState>) => {
      if (++contagem.chamadas > TETO) throw new Error(`laço no SSR do postback: ${contagem.chamadas} chamadas de useActionState`);
      return real.useActionState(...args);
    }) as typeof real.useActionState,
  };
});

const { createServerReference } = createRequire(import.meta.url)('next/dist/compiled/react-server-dom-webpack/client.node') as {
  createServerReference: (id: string, callServer: (...args: unknown[]) => Promise<unknown>) => unknown;
};

type Acao = (...args: unknown[]) => Promise<Record<string, unknown>>;
const referencia = (id: string) => createServerReference(id, async () => ({})) as unknown as Acao;

// os módulos das actions viram referências do cliente RSC: se o `.bind` voltar ao componente, o laço volta e o teste acusa
const convite = vi.hoisted(() => ({}) as Record<string, unknown>);
const portal = vi.hoisted(() => ({}) as Record<string, unknown>);
const exames = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('./convite/[token]/actions', () => convite);
vi.mock('./p/(portal)/agenda/actions', () => portal);
vi.mock('./painel/pacientes/[id]/exames/actions', () => exames);
Object.assign(convite, { aceitarConviteAction: referencia('convite-aceitar') });
Object.assign(portal, {
  confirmarAction: referencia('portal-confirmar'),
  cancelarAction: referencia('portal-cancelar'),
  avisarAction: referencia('portal-avisar'),
  desistirAction: referencia('portal-desistir'),
});
Object.assign(exames, { aplicarSugestaoAction: referencia('exames-aplicar') });

const { ConviteForm } = await import('./convite/[token]/form');
const { AcoesConsulta, FormularioDaDesistencia } = await import('./p/(portal)/agenda/acoes-consulta');
const { ConferenciaIa } = await import('./painel/pacientes/[id]/exames/conferencia-ia');

/** Como a página (servidor): a action ligada UMA vez, fora do render do componente de cliente. */
const ligada = (modulo: Record<string, unknown>, nome: string, ...args: string[]) => (modulo[nome] as Acao).bind(null, ...args);
// as props de cada tela, sem repetir os tipos dela aqui (o typecheck das páginas já os confere)
function elemento(c: unknown, props: Record<string, unknown>) {
  return function raiz() {
    return createElement(c as ComponentType<Record<string, unknown>>, props);
  };
}

async function renderizar(raiz: () => ReactElement, formState?: unknown) {
  contagem.chamadas = 0;
  const fluxo = await renderToReadableStream(raiz(), { formState: formState as never, onError: () => {} });
  await fluxo.allReady;
  return new Response(fluxo).text();
}

/** O POST sem JS: o Next renderiza a página com o estado devolvido ([estado, chave, id da action, nº de argumentos]). */
async function chamadasNoPostback(raiz: () => ReactElement, id: string, ligados: number) {
  const html = await renderizar(raiz, [{ erro: 'x' }, 'chave', id, ligados]);
  return { chamadas: contagem.chamadas, html };
}

describe('envio sem JavaScript de uma action que devolve estado responde (SUS-128)', () => {
  const convitePronto = elemento(ConviteForm, { acao: ligada(convite, 'aceitarConviteAction', 't'), rotuloDpa: 'r', versao: '1' });
  const consulta = elemento(AcoesConsulta, {
    acoes: {
      confirmar: ligada(portal, 'confirmarAction', 'c1'),
      cancelar: ligada(portal, 'cancelarAction', 'c1'),
      avisar: ligada(portal, 'avisarAction', 'c1'),
    },
    confirmada: false,
    podeAlterar: false,
    pedidoRemarcacao: false,
  });
  const desistencia = elemento(FormularioDaDesistencia, {
    acao: ligada(portal, 'desistirAction', 'c1'),
    aoVoltar: () => undefined,
    aoMudarPendente: () => undefined,
  });
  const conferencia = elemento(ConferenciaIa, {
    acao: ligada(exames, 'aplicarSugestaoAction', 'p1', 't1'),
    linhas: [],
    dataColeta: null,
    descartadas: 0,
  });

  it.each([
    ['aceite do convite', convitePronto, 'convite-aceitar', 1],
    ['consulta no portal: confirmar', consulta, 'portal-confirmar', 1],
    ['consulta no portal: cancelar', consulta, 'portal-cancelar', 1],
    ['consulta no portal: avisar', consulta, 'portal-avisar', 1],
    ['desistência do pedido de consulta', desistencia, 'portal-desistir', 1],
    ['conferência da leitura do laudo', conferencia, 'exames-aplicar', 2],
  ] as const)('%s: o SSR termina', async (_tela, raiz, id, ligados) => {
    const { chamadas, html } = await chamadasNoPostback(raiz, id, ligados);
    expect(chamadas).toBeLessThan(20);
    expect(html).toContain('<form');
  });
});

describe('guarda: nenhum componente de cliente liga a action no próprio render do useActionState (SUS-128)', () => {
  function conferir(arquivo: string, fonte: string): string[] {
    const sf = ts.createSourceFile(arquivo, fonte, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const cliente = sf.statements.some((s) => ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression) && s.expression.text === 'use client');
    if (!cliente) return [];
    const achados: string[] = [];
    const temBind = (n: ts.Node): boolean =>
      (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'bind') || !!ts.forEachChild(n, (f) => temBind(f) || undefined);
    const visitar = (n: ts.Node) => {
      if (ts.isCallExpression(n) && n.expression.getText(sf).endsWith('useActionState') && n.arguments[0] && temBind(n.arguments[0])) {
        achados.push(`${arquivo}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`);
      }
      ts.forEachChild(n, visitar);
    };
    visitar(sf);
    return achados;
  }

  it('em src/, a action chega ao useActionState já ligada por quem renderiza no servidor', () => {
    const arquivos = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
      .map((f) => join('src', f).replaceAll('\\', '/'));
    expect(arquivos.length).toBeGreaterThan(50);
    expect(arquivos.flatMap((f) => conferir(f, readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('a guarda reconhece os casos (sonda)', () => {
    const f = (corpo: string, topo = "'use client';") => conferir('src/sonda.tsx', `${topo}\nexport function X({ id, acao }) { ${corpo} }`).length;
    expect(f('useActionState(salvar.bind(null, id), {});')).toBe(1);
    expect(f('React.useActionState(acao ?? salvar.bind(null, id), {});')).toBe(1);
    expect(f('useActionState(acao, {});')).toBe(0);
    expect(f('useActionState(salvar.bind(null, id), {});', '')).toBe(0); // componente de servidor
  });
});
