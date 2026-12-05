'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import { MSG_SITE } from '@/modules/site/constantes';
import { useAnuncio } from './use-anuncio';

/**
 * Plano 28 (RN-563): as listas "Áreas de atuação" e "Formação" do editor do site. Com JS, a lista é estado do cliente
 * dentro do formulário do editor: cada item é um campo `{nome}[]`, os botões são `type="button"` (nunca enviam), com o
 * item no nome acessível ("Subir: Nutrição esportiva"); a região viva anuncia "Movido para a posição {n} de {total}." (também
 * duas vezes seguidas, `useAnuncio`); o
 * foco fica no botão que moveu e, depois de "Remover", vai ao item seguinte (ou a "Acrescentar …", se era o último); o
 * erro do item ("Este item já está na lista.") fica junto dele, por `aria-describedby`. Sem JS, uma caixa de texto com um
 * item por linha (`{nome}_texto`); o marcador `{nome}_lista` diz ao servidor que a lista veio dos campos.
 */

export type PropsDaLista = {
  nome: 'areas' | 'formacao';
  /** O texto do h2 da seção (a caixa sem JS usa como rótulo). */
  titulo: string;
  /** "Área" / "Formação": o rótulo de cada campo ("Área 2"). */
  rotuloDoItem: string;
  rotuloAcrescentar: string;
  maximo: number;
  iniciais: readonly string[];
  /** Erros do servidor por posição (`areas.1` → 1) e da lista toda ("No máximo 8 itens."). */
  erros: Readonly<Record<number, string>>;
  erroDaLista?: string;
  /** id do parágrafo de ajuda da seção, ligado à caixa sem JS. */
  ajudaId?: string;
};

type Item = { id: number; texto: string };

const chave = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Subir/Descer: a lista nova e a posição (1-based) do item movido; `null` no limite (o botão não faz nada). */
export function mover<T>(lista: readonly T[], i: number, delta: -1 | 1): { lista: T[]; posicao: number } | null {
  const j = i + delta;
  if (i < 0 || i >= lista.length || j < 0 || j >= lista.length) return null;
  const nova = [...lista];
  [nova[i], nova[j]] = [nova[j], nova[i]];
  return { lista: nova, posicao: j + 1 };
}

/** Depois de "Remover" o item `i`: o id do item seguinte (que passa à posição `i`) ou "acrescentar", se era o último. */
export function focoDepoisDeRemover(ids: readonly number[], i: number): number | 'acrescentar' {
  return i + 1 < ids.length ? ids[i + 1] : 'acrescentar';
}

/** As posições que repetem um item anterior (sem acento, sem diferença de maiúsculas; vazios não contam). */
export function repetidos(textos: readonly string[]): Set<number> {
  const vistos = new Set<string>();
  const r = new Set<number>();
  textos.forEach((t, i) => {
    const k = chave(t);
    if (!k) return;
    if (vistos.has(k)) r.add(i);
    else vistos.add(k);
  });
  return r;
}

const assinarNada = () => () => {};
/** Verdadeiro só depois da hidratação (no servidor e no HTML sem JS, a caixa de texto). */
export const useComJs = () => useSyncExternalStore(assinarNada, () => true, () => false);

export function ListaItens(props: PropsDaLista) {
  return useComJs() ? <ListaComJs {...props} /> : <ListaSemJs {...props} />;
}

/** Sem JS: um item por linha (RN-563). */
export function ListaSemJs({ nome, titulo, iniciais, erros, erroDaLista, ajudaId }: PropsDaLista) {
  const id = `${nome}-texto`;
  const mensagens = [erroDaLista, ...Object.values(erros)].filter(Boolean);
  const descricao = [ajudaId, `${id}-dica`, mensagens.length ? `${id}-erro` : null].filter(Boolean).join(' ');
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="sr-only">{titulo}</label>
      <textarea id={id} name={`${nome}_texto`} rows={4} defaultValue={iniciais.join('\n')} aria-describedby={descricao} aria-invalid={mensagens.length ? true : undefined} className="w-full rounded-xl border border-campo bg-cartao p-2 text-texto" />
      <p id={`${id}-dica`} className="text-sm text-suave">{MSG_SITE.umPorLinha}</p>
      {mensagens.length > 0 && (
        <p id={`${id}-erro`} className="text-sm text-erro">
          {[...new Set(mensagens)].join(' ')}
        </p>
      )}
    </div>
  );
}

/**
 * "Subir: Nutrição esportiva": na tela só a ação ("Subir"), o item vai para o leitor de tela; o nome acessível começa pelo
 * texto visível (WCAG 2.5.3).
 */
function NomeDoBotao({ texto }: { texto: string }) {
  const i = texto.indexOf(':');
  return (
    <>
      {texto.slice(0, i)}
      <span className="sr-only">{texto.slice(i)}</span>
    </>
  );
}

const BOTAO = 'inline-flex min-h-11 items-center rounded-full border border-campo bg-cartao px-3 text-sm font-medium text-texto hover:bg-linha aria-disabled:opacity-60';

/** Com JS: a lista com "Subir", "Descer" e "Remover" (RN-563). */
export function ListaComJs({ nome, rotuloDoItem, rotuloAcrescentar, maximo, iniciais, erros, erroDaLista }: PropsDaLista) {
  const [itens, setItens] = useState<Item[]>(() => iniciais.map((texto, id) => ({ id, texto })));
  const [proximo, setProximo] = useState(iniciais.length);
  const [anuncio, anunciar] = useAnuncio();
  // o erro do servidor é do item que estava naquela posição no envio (o id inicial = a posição)
  const [errosDoServidor] = useState<Readonly<Record<number, string>>>(erros);
  const campos = useRef(new Map<string, HTMLElement>());
  const acrescentar = useRef<HTMLButtonElement>(null);
  const focar = (k: string) => requestAnimationFrame(() => campos.current.get(k)?.focus());
  const guardar = (k: string) => (el: HTMLElement | null) => {
    if (el) campos.current.set(k, el);
    else campos.current.delete(k);
  };
  const repetido = repetidos(itens.map((i) => i.texto));
  const cheia = itens.length >= maximo;
  const erroDaListaId = `${nome}-erro-da-lista`;
  const descricao = (...ids: (string | false | undefined)[]) => [...ids, erroDaLista && erroDaListaId].filter(Boolean).join(' ') || undefined;

  const moverItem = (i: number, delta: -1 | 1, botao: string) => {
    const r = mover(itens, i, delta);
    if (!r) return;
    setItens(r.lista);
    anunciar(MSG_SITE.movido(r.posicao, r.lista.length));
    focar(botao); // o mesmo botão, que andou com o item
  };
  const remover = (i: number) => {
    const alvo = focoDepoisDeRemover(itens.map((x) => x.id), i);
    setItens(itens.filter((_, k) => k !== i));
    anunciar('');
    if (alvo === 'acrescentar') requestAnimationFrame(() => acrescentar.current?.focus());
    else focar(`${alvo}-campo`);
  };
  const novo = () => {
    if (cheia) return;
    setItens([...itens, { id: proximo, texto: '' }]);
    setProximo(proximo + 1);
    focar(`${proximo}-campo`);
  };

  return (
    <div className="space-y-2">
      <input type="hidden" name={`${nome}_lista`} value="1" />
      <ol className="space-y-2">
        {itens.map((item, i) => {
          const rotulo = item.texto.trim() || `${rotuloDoItem} ${i + 1}`;
          const erro = repetido.has(i) ? MSG_SITE.itemRepetido : errosDoServidor[item.id];
          const erroId = `${nome}-${item.id}-erro`;
          return (
            <li key={item.id} className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${nome}-${item.id}`} className="sr-only">{`${rotuloDoItem} ${i + 1}`}</label>
              <input
                id={`${nome}-${item.id}`}
                ref={guardar(`${item.id}-campo`)}
                name={`${nome}[]`}
                value={item.texto}
                onChange={(e) => setItens(itens.map((x) => (x.id === item.id ? { ...x, texto: e.target.value } : x)))}
                aria-invalid={erro ? true : undefined}
                aria-describedby={descricao(erro && erroId)}
                className="min-h-11 min-w-0 flex-1 basis-60 rounded-xl border border-campo bg-cartao p-2 text-texto"
              />
              <span className="flex gap-2">
                <button type="button" ref={guardar(`${item.id}-subir`)} aria-disabled={i === 0 ? true : undefined} onClick={() => moverItem(i, -1, `${item.id}-subir`)} className={BOTAO}>
                  <NomeDoBotao texto={MSG_SITE.subir(rotulo)} />
                </button>
                <button type="button" ref={guardar(`${item.id}-descer`)} aria-disabled={i === itens.length - 1 ? true : undefined} onClick={() => moverItem(i, 1, `${item.id}-descer`)} className={BOTAO}>
                  <NomeDoBotao texto={MSG_SITE.descer(rotulo)} />
                </button>
                <button type="button" onClick={() => remover(i)} className={BOTAO}>
                  <NomeDoBotao texto={MSG_SITE.remover(rotulo)} />
                </button>
              </span>
              {erro && (
                <p id={erroId} className="w-full text-sm text-erro">
                  {erro}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <button type="button" ref={acrescentar} onClick={novo} aria-disabled={cheia ? true : undefined} aria-describedby={descricao(cheia && `${nome}-cheia`)} className={BOTAO}>
        {rotuloAcrescentar}
      </button>
      {cheia && (
        <p id={`${nome}-cheia`} className="text-sm text-suave">
          {MSG_SITE.maximoItens}
        </p>
      )}
      {erroDaLista && (
        <p id={erroDaListaId} className="text-sm text-erro">
          {erroDaLista}
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {anuncio}
      </p>
    </div>
  );
}
