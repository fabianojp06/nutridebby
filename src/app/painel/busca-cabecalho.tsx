'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ResultadoDaBusca } from '@/modules/busca/busca';
import { Carregando } from '@/components/ui/carregando';
import { MSG_BUSCA } from '@/modules/busca/textos';
import { ehAtalhoDaBusca, organizar, proximoAtivo, termoDigitado, textoDoStatus } from './busca-logica';

const ESPERA_MS = 250;

/**
 * Plano 28 (T3, RN-594, RN-595, US-571, US-572): o campo "Buscar" do cabeçalho do painel. Sem JS é um formulário GET para
 * `/painel/busca` (Enter abre a página). Com JS vira o combobox da ARIA 1.2: espera de 250 ms, `AbortController` cancela a
 * busca anterior, região viva sempre montada (`aria-live`, sem `role="status"`: com o papel, ela duplicava o `status` de toda tela do painel e quebrava os seletores `getByRole('status')` dos E2E), setas, Enter, Esc, e o atalho Ctrl+K / Cmd+K (nenhum atalho de uma tecla,
 * SP-D52). Abaixo de 768 px é o link "Buscar", que com JS abre o campo em largura total (Esc fecha e devolve o foco ao link).
 * O termo vai só à rota de busca (a URL da página é `?q=`, como o `?busca=` da lista); nunca a log ou a mensagem de erro.
 */
export function BuscaCabecalho({ papel = 'nutri' }: { papel?: 'nutri' | 'recepcao' }) {
  const router = useRouter();
  const id = useId().replace(/:/g, '');
  const listaId = `busca-lista-${id}`;
  const statusId = `busca-status-${id}`;
  const entrada = useRef<HTMLInputElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const devolverFoco = useRef(false);
  const cancelar = useRef<AbortController | null>(null);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState<'ocioso' | 'buscando' | 'ok' | 'erro'>('ocioso');
  const [resultado, setResultado] = useState<ResultadoDaBusca | null>(null);
  const [aberta, setAberta] = useState(false);
  const [ativa, setAtiva] = useState(-1);
  const [celularAberto, setCelularAberto] = useState(false);
  const termo = termoDigitado(q);
  const { grupos, opcoes } = useMemo(() => (resultado && termo ? organizar(resultado, termo) : { grupos: [], opcoes: [] }), [resultado, termo]);
  const total = opcoes.length ? opcoes.length - 1 : 0; // sem o "Ver todos os resultados"

  function fechar() {
    setAberta(false);
    setAtiva(-1);
  }

  useEffect(() => {
    const noTeclado = (e: KeyboardEvent) => {
      if (!ehAtalhoDaBusca(e)) return;
      e.preventDefault();
      const campoVisivel = entrada.current && entrada.current.offsetParent !== null;
      if (campoVisivel) entrada.current?.focus();
      else setCelularAberto(true);
    };
    document.addEventListener('keydown', noTeclado);
    return () => document.removeEventListener('keydown', noTeclado);
  }, []);

  useEffect(() => {
    if (celularAberto) entrada.current?.focus();
    else if (devolverFoco.current) {
      devolverFoco.current = false;
      link.current?.focus();
    }
  }, [celularAberto]);

  useEffect(() => () => {
    cancelar.current?.abort();
    if (espera.current) clearTimeout(espera.current);
  }, []);

  function digitar(valor: string) {
    setQ(valor);
    cancelar.current?.abort();
    if (espera.current) clearTimeout(espera.current);
    const t = termoDigitado(valor);
    setAtiva(-1);
    if (!t) {
      setEstado('ocioso');
      setResultado(null);
      setAberta(false);
      return;
    }
    setEstado('buscando');
    espera.current = setTimeout(async () => {
      const ac = new AbortController();
      cancelar.current = ac;
      try {
        const r = await fetch(`/api/painel/busca?q=${encodeURIComponent(t)}`, { signal: ac.signal, credentials: 'same-origin' });
        if (r.status === 401) {
          router.push('/entrar');
          return;
        }
        if (!r.ok) throw new Error('busca');
        setResultado((await r.json()) as ResultadoDaBusca);
        setEstado('ok');
        setAberta(true);
      } catch (e) {
        if ((e as { name?: string }).name === 'AbortError') return;
        setResultado(null);
        setEstado('erro');
        setAberta(false);
      }
    }, ESPERA_MS);
  }

  function teclar(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!opcoes.length) return;
      e.preventDefault();
      setAberta(true);
      setAtiva((a) => proximoAtivo(a, opcoes.length, e.key as 'ArrowDown' | 'ArrowUp'));
    } else if (e.key === 'Enter') {
      if (aberta && ativa >= 0 && opcoes[ativa]) {
        e.preventDefault();
        router.push(opcoes[ativa].href);
        fechar();
      } // sem opção ativa, o Enter envia o formulário GET e abre `/painel/busca?q=`
    } else if (e.key === 'Escape') {
      if (aberta) {
        e.preventDefault();
        fechar(); // a lista fecha e o texto fica
      } else if (celularAberto) {
        e.preventDefault();
        setCelularAberto(false);
        devolverFoco.current = true; // o link só reaparece depois da renderização: o foco vai no efeito
      }
    }
  }

  const ativaId = aberta && ativa >= 0 && opcoes[ativa] ? opcoes[ativa].opcaoId : undefined;
  return (
    <>
      <Link
        ref={link}
        href="/painel/busca"
        data-guia="busca"
        className={`${celularAberto ? 'hidden' : 'inline-flex'} min-h-11 items-center rounded-full border border-campo px-4 md:hidden`}
        onClick={(e) => {
          e.preventDefault(); // com JS abre o campo; sem JS o link abre a página
          setCelularAberto(true);
        }}
      >
        {MSG_BUSCA.linkDoCelular}
      </Link>
      <form
        role="search"
        action="/painel/busca"
        method="get"
        data-guia="busca"
        className={`relative ${celularAberto ? 'order-last block w-full basis-full' : 'hidden md:block md:w-64 md:min-w-48 md:max-w-80'}`}
      >
        <label htmlFor={`busca-q-${id}`} className="sr-only">{MSG_BUSCA.rotulo}</label>
        <input
          ref={entrada}
          id={`busca-q-${id}`}
          name="q"
          type="search"
          role="combobox"
          autoComplete="off"
          aria-expanded={aberta}
          aria-controls={listaId}
          aria-activedescendant={ativaId}
          aria-autocomplete="list"
          aria-keyshortcuts="Control+K Meta+K"
          aria-describedby={statusId}
          placeholder={papel === 'recepcao' ? MSG_BUSCA.placeholderDaRecepcao : MSG_BUSCA.placeholder}
          value={q}
          onChange={(e) => digitar(e.target.value)}
          onKeyDown={teclar}
          onBlur={(e) => {
            if (!e.currentTarget.form?.contains(e.relatedTarget as Node | null)) fechar();
          }}
          className="min-h-11 w-full rounded-full border border-campo bg-cartao px-4 text-texto"
        />
        <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 text-xs text-suave lg:block">{q ? '' : MSG_BUSCA.dicaAtalho}</span>
        <div id={statusId} aria-live="polite" aria-atomic="true" data-busca-status="" className="sr-only">{textoDoStatus(estado, termo ?? '', total)}</div>
        {estado === 'buscando' && !aberta && (
          <p aria-hidden="true" className="absolute left-0 right-0 top-full z-20 mt-1 flex items-center gap-2 rounded-2xl border border-campo bg-cartao px-4 py-2 text-sm text-suave shadow-lg">
            <Carregando />
            {MSG_BUSCA.buscando}
          </p>
        )}
        <ul id={listaId} role="listbox" aria-label={MSG_BUSCA.rotulo} hidden={!aberta || !opcoes.length} className="absolute left-0 right-0 top-full z-20 mt-1 max-h-96 overflow-auto rounded-2xl border border-campo bg-cartao p-2 shadow-lg">
          {grupos.map((g) => (
            <li key={g.chave} role="presentation">
              <ul role="group" aria-labelledby={g.tituloId}>
                <li id={g.tituloId} role="presentation" className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-suave">{g.titulo}</li>
                {g.opcoes.map((o) => (
                  <Opcao key={o.opcaoId} o={o} ativa={ativaId === o.opcaoId} onEscolher={() => { router.push(o.href); fechar(); }} />
                ))}
              </ul>
            </li>
          ))}
          {opcoes.length > 0 && (
            <li role="presentation">
              <ul role="group" aria-label={MSG_BUSCA.verTodos}>
                <Opcao o={opcoes[opcoes.length - 1]} ativa={ativaId === opcoes[opcoes.length - 1].opcaoId} onEscolher={() => { router.push(opcoes[opcoes.length - 1].href); fechar(); }} />
              </ul>
            </li>
          )}
        </ul>
      </form>
    </>
  );
}

function Opcao({ o, ativa, onEscolher }: { o: { opcaoId: string; rotulo: string; detalhe: string }; ativa: boolean; onEscolher: () => void }) {
  return (
    <li
      id={o.opcaoId}
      role="option"
      aria-selected={ativa}
      onMouseDown={(e) => e.preventDefault()} // o clique não tira o foco do campo antes de escolher
      onClick={onEscolher}
      className={`flex min-h-11 cursor-pointer flex-col justify-center rounded-xl px-3 py-1 focus-visible:outline-offset-[-3px] ${ativa ? 'bg-linha' : 'hover:bg-linha'}`}
    >
      <span className="font-medium">{o.rotulo}</span>
      {o.detalhe && <span className="text-sm text-suave">{o.detalhe}</span>}
    </li>
  );
}
