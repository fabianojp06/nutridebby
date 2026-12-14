import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

/**
 * Plano 28 (RN-575, RN-576, §7.4): o formulário da opinião. Os erros ficam junto do campo (`aria-invalid`,
 * `aria-describedby`), a recusa da rede devolve o que foi digitado e o aviso de resultado está sempre montado.
 * (Os testes do projeto são `.ts`, sem JSX: createElement.)
 */
const retorno = vi.hoisted(() => ({ estado: {} as unknown, pendente: false }));
vi.mock('react', async (orig) => {
  const r = await orig<typeof import('react')>();
  return { ...r, useActionState: () => [retorno.estado, () => {}, retorno.pendente] };
});
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock('./actions', () => ({ enviarOpiniaoAction: async () => ({}), alterarOpiniaoAction: async () => ({}), retirarAutorizacaoAction: async () => ({}), apagarOpiniaoAction: async () => ({}) }));
const { AcaoDaOpiniao, OpiniaoForm } = await import('./opiniao-form');
const { comRecusaDaRede, valoresDoFormulario } = await import('./valores');
const { MSG_OPINIAO_PACIENTE: MSG, AUTORIZACAO_OPINIAO_VERSAO } = await import('@/modules/site/constantes');

const props = {
  modo: 'enviar' as 'enviar' | 'alterar',
  noSite: true,
  nomeProfissional: 'Debby Silva',
  nomeComIniciais: 'Ana S.',
  autorizacao: { versao: AUTORIZACAO_OPINIAO_VERSAO, paragrafos: ['Texto da autorização.'], rotulo: 'Versão 1.0 · 24/11/2026', anterior: null as string | null },
  inicial: { nota: '', comentario: '', autorizar: false, mostrarComo: 'anonimo' as 'anonimo' | 'iniciais' },
};
const html = (extra: Partial<typeof props> = {}) => renderToStaticMarkup(createElement(OpiniaoForm, { ...props, ...extra }));

describe('OpiniaoForm (RN-575, RN-576)', () => {
  it('erros junto do campo: "Escolha uma nota de 1 a 5." ligado ao fieldset; "Use no máximo 600 caracteres." ligado à caixa; o geral em role="alert"', () => {
    retorno.estado = { erros: { nota: MSG.escolhaNota, comentario: MSG.maximo, geral: MSG.textoMudou } };
    const h = html({ inicial: { ...props.inicial, comentario: 'Gostei.' } });
    // interface I2 e M3: o fieldset recebe o foco (tabindex -1) e diz que está inválido
    expect(h).toMatch(/<fieldset tabindex="-1" class="[^"]*" aria-invalid="true" aria-describedby="nota-erro">/);
    expect(h).toMatch(/<p id="nota-erro" role="alert"[^>]*>Escolha uma nota de 1 a 5\.<\/p>/);
    expect(h.match(/<input[^>]*name="nota"[^>]*>/g) ?? []).toHaveLength(5);
    const area = /<textarea[^>]*>/.exec(h)?.[0] ?? '';
    expect(area).toContain('aria-invalid="true"');
    expect(area).toContain('aria-describedby="comentario-ajuda comentario-contador comentario-erro"');
    expect(h).toMatch(/<p id="comentario-erro" role="alert"[^>]*>Use no máximo 600 caracteres\.<\/p>/);
    expect(h).toMatch(/<p tabindex="-1" role="alert"[^>]*>O texto da autorização mudou\. Leia de novo antes de enviar\.<\/p>/);
    retorno.estado = {};
  });

  it('acima de 600 caracteres: o contador "{n} de 600" e a mensagem, sem cortar o texto (contagem por code point)', () => {
    retorno.estado = {};
    const longo = '🙂'.repeat(601);
    const h = html({ inicial: { ...props.inicial, comentario: longo } });
    expect(h).toContain('601 de 600');
    expect(h).toContain(MSG.maximo);
    expect(h).toContain(`>${longo}</textarea>`);
    expect(html({ inicial: { ...props.inicial, comentario: '🙂'.repeat(600) } })).not.toContain(MSG.maximo);
  });

  it('aviso de resultado (sinaisNaOpiniao) em role="status", com a caixa marcada e o site mostrando opiniões', () => {
    retorno.estado = {};
    const comSinal = { ...props.inicial, comentario: 'Perdi 8 kg em 3 meses', autorizar: true };
    expect(html({ inicial: comSinal })).toContain(`<p role="status" class="text-sm">${MSG.avisoDeResultado}</p>`);
    expect(html({ inicial: { ...comSinal, comentario: 'minha glicemia normalizou' } })).toContain(MSG.avisoDeResultado);
    expect(html({ inicial: { ...comSinal, autorizar: false } })).toContain('<p role="status" class="text-sm"></p>');
    expect(html({ inicial: { ...comSinal, comentario: 'Atendimento atencioso.' } })).toContain('<p role="status" class="text-sm"></p>');
    expect(html({ inicial: comSinal, noSite: false })).not.toContain(MSG.avisoDeResultado);
  });

  it('a versão do texto exibido vai em campo oculto; "Mostrar como" abre com a caixa marcada (aria-expanded)', () => {
    retorno.estado = {};
    const h = html({ inicial: { ...props.inicial, autorizar: true, mostrarComo: 'iniciais' } });
    expect(h).toContain(`<input type="hidden" name="versao" value="${AUTORIZACAO_OPINIAO_VERSAO}"/>`);
    expect(/<input[^>]*name="autorizar"[^>]*>/.exec(h)?.[0]).toContain('aria-expanded="true"');
    expect(h).toMatch(/<fieldset id="mostrar-como" class="/);
    expect(/<input[^>]*value="iniciais"[^>]*>/.exec(h)?.[0]).toContain('checked');
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>Enviar opinião<\/button>/);
    expect(html({ modo: 'alterar' })).toMatch(/<button[^>]*type="submit"[^>]*>Salvar alterações<\/button>/);
  });
});

describe('revisões da T7 (normas I-3, interface I3, I5, M4)', () => {
  it('interface I3: o aviso de resultado fica logo abaixo da caixa e do "Mostrar como", dentro do bloco da autorização', () => {
    retorno.estado = {};
    const h = html({ inicial: { ...props.inicial, comentario: 'Perdi 8 kg em 3 meses', autorizar: true } });
    const aviso = h.indexOf(MSG.avisoDeResultado);
    expect(h.indexOf('id="mostrar-como"')).toBeLessThan(aviso);
    expect(h.indexOf('name="autorizar"')).toBeLessThan(aviso);
    expect(aviso).toBeLessThan(h.indexOf('type="submit"'));
  });

  it('normas I-3: `manter` só na alteração com a caixa como nasceu; a nota da versão anterior só com ela desmarcada', () => {
    retorno.estado = {};
    expect(html({ modo: 'alterar', inicial: { ...props.inicial, autorizar: true } })).toContain('<input type="hidden" name="manter" value="1"/>');
    expect(html({ modo: 'alterar' })).toContain('name="manter"');
    expect(html({ modo: 'enviar' })).not.toContain('name="manter"');
    // sem o site mostrando opiniões, a tela não mostrou a caixa: `manter` vai assim mesmo (a autorização fica)
    expect(html({ modo: 'alterar', noSite: false, inicial: { ...props.inicial, autorizar: true } })).toContain('name="manter"');
    const anterior = html({ modo: 'alterar', autorizacao: { ...props.autorizacao, anterior: 'Versão 0.9 · 05/01/2026' } });
    expect(anterior).toContain(MSG.autorizacaoAnterior('Versão 0.9 · 05/01/2026'));
    expect(anterior).toContain('Versão 1.0 · 24/11/2026');
  });

  it('interface M4: durante o envio, "Enviando…" com o botão desabilitado', () => {
    retorno.estado = {};
    retorno.pendente = true;
    expect(html()).toMatch(/<button[^>]*type="submit" disabled=""[^>]*>Enviando…<\/button>/);
    retorno.pendente = false;
    expect(html()).toMatch(/<button[^>]*type="submit"[^>]*>Enviar opinião<\/button>/);
  });

  it('interface I5: "Retirar" e "Apagar" com a mensagem de falha de cada um, nunca a do envio', () => {
    retorno.estado = { erros: { geral: MSG.falhou } };
    const retirar = renderToStaticMarkup(createElement(AcaoDaOpiniao, { tipo: 'retirar', falhou: MSG.falhouRetirar }));
    expect(retirar).toContain('<p role="alert" class="text-sm text-erro">Não foi possível retirar a autorização. Tente de novo.</p>');
    expect(retirar).not.toContain(MSG.falhou);
    const apagar = renderToStaticMarkup(createElement(AcaoDaOpiniao, { tipo: 'apagar', falhou: MSG.falhouApagar }));
    expect(apagar).toContain('Não foi possível apagar sua opinião. Tente de novo.');
    retorno.estado = {};
    expect(renderToStaticMarkup(createElement(AcaoDaOpiniao, { tipo: 'apagar', falhou: MSG.falhouApagar }))).not.toContain('role="alert"');
  });

  it('re-revisão da T7 (M-a): "Retirar" e "Apagar" em curso dizem "Enviando…" com o botão desabilitado', () => {
    retorno.estado = {};
    const acao = (tipo: 'retirar' | 'apagar') => renderToStaticMarkup(createElement(AcaoDaOpiniao, { tipo, falhou: MSG.falhouApagar }));
    expect(acao('retirar')).toMatch(new RegExp(`<button class="[^"]*"(?! disabled)[^>]*>${MSG.retirar}</button>`));
    expect(acao('apagar')).toMatch(new RegExp(`<button class="[^"]*"(?! disabled)[^>]*>${MSG.apagar}</button>`));
    retorno.pendente = true;
    expect(acao('retirar')).toMatch(/<button class="[^"]*" disabled=""[^>]*>Enviando…<\/button>/);
    expect(acao('apagar')).toMatch(/<button class="[^"]*" disabled=""[^>]*>Enviando…<\/button>/);
    retorno.pendente = false;
  });
});

describe('recusa da rede (US-565: "Quando a rede falha")', () => {
  it('a ação que não volta vira "Não foi possível enviar sua opinião. Tente de novo." com os valores digitados', async () => {
    const fd = new FormData();
    fd.set('nota', '3');
    fd.set('comentario', 'Gostei muito.');
    fd.set('autorizar', 'on');
    fd.set('mostrarComo', 'iniciais');
    type Estado = { ok?: string; erros?: { geral?: string } };
    const r = await comRecusaDaRede<Estado>(async () => {
      throw new TypeError('Failed to fetch');
    }, MSG.falhou)({}, fd);
    expect(r).toEqual({ erros: { geral: 'Não foi possível enviar sua opinião. Tente de novo.' }, valores: { nota: '3', comentario: 'Gostei muito.', autorizar: true, mostrarComo: 'iniciais' } });
    // a ação que volta passa como está
    expect(await comRecusaDaRede<Estado>(async () => ({ ok: 'enviada' }), MSG.falhou)({}, fd)).toEqual({ ok: 'enviada' });
    // interface M1: o redirect do Next (sessão caída, termo novo) segue o caminho dele (unstable_rethrow)
    const { redirect } = await vi.importActual<typeof import('next/navigation')>('next/navigation');
    await expect(comRecusaDaRede<Estado>(async () => redirect('/p/termo'), MSG.falhou)({}, fd)).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_REDIRECT') });
    // "Mostrar como" fora da lista volta ao padrão anônimo
    fd.set('mostrarComo', 'nome-completo');
    expect(valoresDoFormulario(fd).mostrarComo).toBe('anonimo');
  });
});
