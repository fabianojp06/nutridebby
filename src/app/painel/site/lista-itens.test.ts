import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MSG_SITE } from '@/modules/site/constantes';
import { focoDepoisDeRemover, ListaComJs, ListaItens, mover, repetidos, type PropsDaLista } from './lista-itens';

/**
 * Plano 28 (RN-563): a lista de áreas e de formação. Sem DOM nos testes (ambiente node): as regras de mover, de foco e de
 * repetição são funções puras, e a marcação de cada modo sai do render no servidor. `.test.ts` com `createElement`: o
 * Vitest só inclui `*.test.ts` (test/arquivos-de-tempo.ts).
 */
const props = (extra: Partial<PropsDaLista> = {}): PropsDaLista => ({
  nome: 'areas',
  titulo: 'Áreas de atuação',
  rotuloDoItem: 'Área',
  rotuloAcrescentar: MSG_SITE.acrescentarArea,
  maximo: 8,
  iniciais: ['Nutrição esportiva', 'Saúde da mulher'],
  erros: {},
  ...extra,
});
const html = (p: PropsDaLista, comJs = true) => renderToStaticMarkup(createElement(comJs ? ListaComJs : ListaItens, p));
const texto = (h: string) => h.replace(/<[^>]+>/g, '');
const botoes = (h: string) => [...h.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({ attrs: m[1], nome: texto(m[2]) }));

describe('lista de itens do site (RN-563)', () => {
  it('com JS: todos os botões são type="button", com o item no nome ("Subir: …", "Descer: …", "Remover: …")', () => {
    const h = html(props());
    const b = botoes(h);
    expect(b.every((x) => /type="button"/.test(x.attrs))).toBe(true);
    expect(b.map((x) => x.nome)).toEqual([
      'Subir: Nutrição esportiva',
      'Descer: Nutrição esportiva',
      'Remover: Nutrição esportiva',
      'Subir: Saúde da mulher',
      'Descer: Saúde da mulher',
      'Remover: Saúde da mulher',
      'Acrescentar área',
    ]);
    // o nome visível é a ação; o item vai para o leitor de tela
    expect(h).toContain('Subir<span class="sr-only">: Nutrição esportiva</span>');
    // nos limites, o botão continua focável (aria-disabled, não disabled): o foco não se perde ao subir para o topo
    expect(b[0].attrs).toContain('aria-disabled="true"');
    expect(b[4].attrs).toContain('aria-disabled="true"');
    expect(h).not.toMatch(/ disabled=""/);
    // os itens vão no envio como areas[], com o marcador da lista (mesmo vazia)
    expect(h).toContain('<input type="hidden" name="areas_lista" value="1"/>');
    expect([...h.matchAll(/name="areas\[\]" value="([^"]*)"/g)].map((m) => m[1])).toEqual(['Nutrição esportiva', 'Saúde da mulher']);
    expect(h).toMatch(/<p aria-live="polite" class="sr-only"><\/p>/);
  });

  it('Subir/Descer: a lista nova e a posição anunciada; no limite, nada', () => {
    expect(mover(['a', 'b', 'c'], 2, -1)).toEqual({ lista: ['a', 'c', 'b'], posicao: 2 });
    expect(mover(['a', 'b', 'c'], 0, 1)).toEqual({ lista: ['b', 'a', 'c'], posicao: 2 });
    expect(mover(['a', 'b'], 0, -1)).toBeNull();
    expect(mover(['a', 'b'], 1, 1)).toBeNull();
    const r = mover(['Nutrição esportiva', 'Saúde da mulher'], 1, -1)!;
    expect(MSG_SITE.movido(r.posicao, r.lista.length)).toBe('Movido para a posição 1 de 2.');
  });

  it('Remover: o foco vai ao item seguinte, ou a "Acrescentar …" se era o último', () => {
    expect(focoDepoisDeRemover([10, 11, 12], 0)).toBe(11);
    expect(focoDepoisDeRemover([10, 11, 12], 1)).toBe(12);
    expect(focoDepoisDeRemover([10, 11, 12], 2)).toBe('acrescentar');
    expect(focoDepoisDeRemover([10], 0)).toBe('acrescentar');
  });

  it('"Este item já está na lista." junto do item repetido, por aria-describedby (sem acento nem maiúsculas)', () => {
    expect([...repetidos(['Saúde da mulher', 'SAUDE  DA MULHER', '', ''])]).toEqual([1]);
    const h = html(props({ iniciais: ['Saúde da mulher', 'saude da mulher'] }));
    expect(h).toMatch(/<input id="areas-1"[^>]*aria-invalid="true"[^>]*aria-describedby="areas-1-erro"/);
    expect(h).toContain('<p id="areas-1-erro" class="w-full text-sm text-erro">Este item já está na lista.</p>');
    expect(h).not.toContain('areas-0-erro');
    // o erro do servidor fica no item daquela posição
    const s = html(props({ erros: { 0: MSG_SITE.entreCaracteres(60) } }));
    expect(s).toContain(`<p id="areas-0-erro" class="w-full text-sm text-erro">${MSG_SITE.entreCaracteres(60)}</p>`);
  });

  it('cheia (8 itens): "Acrescentar área" fica aria-disabled com "No máximo 8 itens."', () => {
    const h = html(props({ iniciais: Array.from({ length: 8 }, (_, i) => `Área ${i + 1}`) }));
    expect(h).toMatch(/<button type="button" aria-disabled="true" aria-describedby="areas-cheia"[^>]*>Acrescentar área<\/button>/);
    expect(h).toContain(MSG_SITE.maximoItens);
  });

  it('sem JS (render do servidor): a caixa de texto com um item por linha, nenhum botão', () => {
    const h = html(props({ ajudaId: 'areas-ajuda' }), false);
    expect(h).not.toContain('<button');
    expect(h).toMatch(/<textarea id="areas-texto" name="areas_texto"[^>]*aria-describedby="areas-ajuda areas-texto-dica"/);
    expect(h).toContain('Nutrição esportiva\nSaúde da mulher</textarea>');
    expect(h).toContain('<label for="areas-texto" class="sr-only">Áreas de atuação</label>');
    expect(h).not.toContain('areas_lista');
  });
});
