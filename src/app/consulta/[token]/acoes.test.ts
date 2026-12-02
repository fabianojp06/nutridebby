import { createRequire } from 'node:module';
import { createElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AcaoLinkState } from './actions';

// SUS-128: o POST sem JS do link da consulta (página pública do WhatsApp) com uma action que DEVOLVE estado. O SSR desse
// postback chama `$$IS_SIGNATURE_EQUAL` da action do `useActionState`; com o `.bind` feito no render do componente cliente,
// cada render ligava de novo, a promessa `bound` nova ainda sem `status` era lançada e o Fizz refazia o render — sem fim
// (CPU cheia e memória crescendo mesmo depois de o cliente desistir). A página (servidor) passa as actions já ligadas.
//
// O React do SSR aqui é o mesmo do app; as referências são as do cliente RSC do Next (`createServerReference`), como o
// SSR do Next as cria. O laço é de microtarefas (nenhum timer roda enquanto ele gira): em vez de um timeout, o
// `useActionState` conta as chamadas e lança depois de um teto — o render termina com erro em vez de pendurar o Vitest.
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

// o cliente RSC do Next (sem tipos publicados), carregado pelo Node como o React do SSR: o mesmo `react` do react-dom
const { createServerReference } = createRequire(import.meta.url)('next/dist/compiled/react-server-dom-webpack/client.node') as {
  createServerReference: (id: string, callServer: (...args: unknown[]) => Promise<unknown>) => unknown;
};

type Acao = (token: string, ...resto: unknown[]) => Promise<AcaoLinkState>;
const IDS = { confirmar: 'sus128-confirmar', cancelar: 'sus128-cancelar', avisar: 'sus128-avisar', remarcar: 'sus128-remarcar' } as const;
const referencia = (id: string) => createServerReference(id, async () => ({})) as unknown as Acao;
const refs = vi.hoisted(() => ({}) as Record<string, unknown>);
// o módulo das actions vira referências do cliente RSC: se o `.bind` voltar ao componente (importando daqui), o laço volta
// e o teste acusa — com o módulo real, o `.bind` seria o do JS e não passaria pelo `$$IS_SIGNATURE_EQUAL`
vi.mock('./actions', () => refs);
Object.assign(refs, {
  confirmarAction: referencia(IDS.confirmar),
  cancelarAction: referencia(IDS.cancelar),
  avisarAction: referencia(IDS.avisar),
  remarcarAction: referencia(IDS.remarcar),
});
const { AcoesConsulta } = await import('./acoes');

const TOKEN = 'token-de-teste';
// como a página (servidor): cada action ligada ao token UMA vez, fora do render do componente cliente
const ligadas = {
  confirmar: (refs.confirmarAction as Acao).bind(null, TOKEN),
  cancelar: (refs.cancelarAction as Acao).bind(null, TOKEN),
  avisar: (refs.avisarAction as Acao).bind(null, TOKEN),
  remarcar: (refs.remarcarAction as Acao).bind(null, TOKEN),
};
const elemento = () =>
  createElement(AcoesConsulta, {
    token: TOKEN,
    acoes: ligadas,
    ativa: true,
    confirmada: false,
    podeAlterar: true,
    pedidoRemarcacao: false,
    locais: [],
    localInicial: null,
    semana: { rotulo: '28/09/2026 a 04/10/2026', anterior: null, proxima: null },
    horarios: [],
  });

type EstadoDoPostback = [AcaoLinkState, string, string, number];
async function renderizar(formState?: EstadoDoPostback, raiz: () => ReturnType<typeof createElement> = elemento) {
  contagem.chamadas = 0;
  // o `formState` do postback, como o Next o monta ([estado, chave, id da action, nº de argumentos ligados])
  const postback = formState as unknown as NonNullable<Parameters<typeof renderToReadableStream>[1]>['formState'];
  const fluxo = await renderToReadableStream(raiz(), { formState: postback, onError: () => {} });
  await fluxo.allReady;
  return new Response(fluxo).text();
}

describe('link da consulta sem JS: o postback de uma action que devolve estado responde (SUS-128)', () => {
  it('"Remarcar" com horário inválido: o SSR termina, com o erro do horário na tela', async () => {
    // 1) o GET: o formulário "Remarcar" sai com a chave do estado do postback ($ACTION_KEY), como no navegador sem JS
    const get = await renderizar();
    const form = get.split('<form').find((f) => f.includes('Remarcar para este horário')) ?? '';
    const chave = /name="\$ACTION_KEY" value="([^"]+)"/.exec(form)?.[1];
    expect(chave).toBeTruthy();

    // 2) o POST: o Next renderiza a página com o estado devolvido pela action (1 argumento ligado: o token)
    const erroHorario = 'Esse horário não está mais disponível. Escolha outro.';
    // sem limite de tempo (runner lento daria falso vermelho): o teto de chamadas de useActionState já pega o laço
    const post = await renderizar([{ erroHorario }, chave!, IDS.remarcar, 1]);
    expect(contagem.chamadas).toBeLessThan(20);
    expect(post).toContain(erroHorario);
  });

  // Controle (code review do SUS-128): o mesmo postback num componente que faz o `.bind` no PRÓPRIO render tem de cair no
  // laço. Prova que o arnês (cliente RSC do Next + tupla do `formState`) exercita o `$$IS_SIGNATURE_EQUAL` — se uma versão
  // nova do Next mudar o caminho do cliente ou a tupla, este controle quebra antes de a guarda passar sem testar nada.
  // Escrito contra o Next 16.3.8.
  it('controle: com o .bind no render do componente, o mesmo postback entra no laço', async () => {
    const { useActionState: usar } = await import('react');
    function Ruim() {
      const [estado, acao] = usar((refs.remarcarAction as Acao).bind(null, TOKEN), {} as AcaoLinkState);
      return createElement('form', { action: acao }, createElement('button', null, 'Remarcar'), JSON.stringify(estado));
    }
    const get = await renderizar(undefined, () => createElement(Ruim));
    const chave = /name="\$ACTION_KEY" value="([^"]+)"/.exec(get)?.[1];
    expect(chave).toBeTruthy();
    await renderizar([{ erroHorario: 'x' }, chave!, IDS.remarcar, 1], () => createElement(Ruim)).catch(() => undefined);
    expect(contagem.chamadas).toBeGreaterThan(TETO);
  });
});
