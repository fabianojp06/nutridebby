'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { Carregando } from '@/components/ui/carregando';
import { formatarDecimal } from '@/lib/numero';
import type { AlimentoEncontrado } from '@/modules/alimentos/busca';
import { MSG_FONTES, seloDaFonte, semValorNa, type Fonte } from '@/modules/alimentos/fontes';

/** Texto de espera da busca de alimentos (aviso sem role: o status de "Nenhum alimento encontrado" fica à parte). */
export const MSG_BUSCANDO = 'Buscando…';

/** Linha de espera da busca: arco decorativo e texto, em região viva sem role. */
export function Buscando({ ativo }: { ativo: boolean }) {
  return (
    <p aria-live="polite" className={ativo ? 'flex items-center gap-2 text-sm text-suave' : 'sr-only'}>
      {ativo && <Carregando />}
      {ativo ? MSG_BUSCANDO : ''}
    </p>
  );
}

const hrefDe = (a: AlimentoEncontrado) => `/painel/alimentos/${a.id}`;
/** RN-230: "Sem valor na {sigla}" pela fonte do alimento. */
export const kcalPorCemTexto = (a: AlimentoEncontrado) => (a.porCem.kcal === null ? semValorNa(a.fonte) : `${formatarDecimal(a.porCem.kcal, 0)} kcal/100 g`);

/**
 * US-020: campo de busca com lista de resultados (setas, Enter e Esc). Sem `aoEscolher`, cada resultado é link
 * e o Enter abre o alimento destacado.
 */
export function BuscaAlimento({ aoEscolher, rotulo = 'Buscar alimento' }: { aoEscolher?: (a: AlimentoEncontrado) => void; rotulo?: string }) {
  const id = useId();
  const router = useRouter();
  const [termo, setTermo] = useState('');
  const [resultados, setResultados] = useState<AlimentoEncontrado[]>([]);
  const [ativo, setAtivo] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  /** Termo cuja busca terminou; qualquer tecla nova (ou Esc) zera, então "sem resultado" nunca aparece enquanto digita ou carrega. */
  const [buscado, setBuscado] = useState<string | null>(null);
  // buscando: há termo suficiente e a busca dele ainda não voltou (nem falhou); derivado, sem estado dentro do efeito
  const buscando = termo.trim().length >= 2 && buscado !== termo && erro === null;
  const pedido = useRef(0);

  useEffect(() => {
    const n = ++pedido.current; // invalida qualquer pedido ainda em andamento
    if (termo.trim().length < 2) return;
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/painel/alimentos?q=${encodeURIComponent(termo)}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        const { resultados: lista } = (await r.json()) as { resultados: AlimentoEncontrado[] };
        if (n === pedido.current) {
          setResultados(lista);
          setAtivo(0);
          setErro(null);
          setBuscado(termo);
        }
      } catch {
        if (n === pedido.current) setErro('Não foi possível buscar agora. Tente de novo.');
      }
    }, 250);
    return () => clearTimeout(t);
  }, [termo]);

  const escolher = (a: AlimentoEncontrado) => {
    aoEscolher?.(a);
    setTermo('');
    setResultados([]);
    setBuscado(null);
  };

  const semResultado = buscado !== null && buscado === termo && termo.trim().length >= 2 && resultados.length === 0 && !erro;

  return (
    <div className="space-y-1">
      <label htmlFor={`${id}-q`} className="block font-medium">{rotulo}</label>
      <input
        id={`${id}-q`}
        type="search"
        role="combobox"
        aria-expanded={resultados.length > 0}
        aria-controls={`${id}-lista`}
        aria-activedescendant={resultados[ativo] ? `${id}-${resultados[ativo].id}` : undefined}
        autoComplete="off"
        value={termo}
        onChange={(e) => {
          setTermo(e.target.value);
          setBuscado(null);
          if (e.target.value.trim().length < 2) {
            setResultados([]);
            setErro(null);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setAtivo((i) => Math.max(Math.min(i + 1, resultados.length - 1), 0));
          else if (e.key === 'ArrowUp') setAtivo((i) => Math.max(i - 1, 0));
          else if (e.key === 'Enter' && resultados[ativo]) {
            if (aoEscolher) escolher(resultados[ativo]);
            else router.push(hrefDe(resultados[ativo]));
          } else if (e.key === 'Escape' && resultados.length > 0) {
            // fecha a lista; sem lista aberta, o Esc nativo do campo de busca limpa o texto
            setResultados([]);
            setBuscado(null);
          } else return;
          e.preventDefault();
        }}
        className="w-full rounded-xl border border-campo bg-cartao p-2 text-texto"
      />
      <Buscando ativo={buscando} />
      {erro && <p role="alert" className="text-sm text-erro">{erro}</p>}
      {semResultado && <p role="status" className="text-sm text-suave">Nenhum alimento encontrado.</p>}
      <ul id={`${id}-lista`} role="listbox" aria-label="Resultados" className="divide-y divide-linha rounded-2xl border border-borda bg-cartao empty:hidden">
        {resultados.map((a, i) => (
          <li key={a.id} id={`${id}-${a.id}`} role="option" aria-selected={i === ativo} className={i === ativo ? 'bg-ok-fundo' : ''}>
            {aoEscolher ? (
              <button type="button" onClick={() => escolher(a)} className="flex w-full items-center justify-between gap-2 p-2 text-left">
                <NomeDoAlimento a={a} />
                <span className="text-sm text-suave">{kcalPorCemTexto(a)} · <Selo fonte={a.fonte} /></span>
              </button>
            ) : (
              <Link href={hrefDe(a)} className="flex items-center justify-between gap-2 p-2">
                <NomeDoAlimento a={a} />
                <span className="text-sm text-suave">{kcalPorCemTexto(a)} · <Selo fonte={a.fonte} /></span>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** US-230: o nome traduzido, o original em inglês em texto menor e o aviso da tradução, visível (só na USDA). */
export function NomeDoAlimento({ a }: { a: Pick<AlimentoEncontrado, 'nome' | 'nomeOriginal' | 'fonte'> }) {
  return (
    <span>
      {a.nome}
      {a.nomeOriginal && <span lang="en" className="block text-sm text-suave">{a.nomeOriginal}</span>}
      {a.fonte === 'usda' && <span className="block text-xs text-suave">{MSG_FONTES.traduzido}</span>}
    </span>
  );
}

/** "Origem visível" (US-020, RN-230): selo da fonte com texto, não só cor; "Meu alimento" em verde, as tabelas públicas em cinza. */
export function Selo({ fonte }: { fonte: Fonte }) {
  return <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${fonte === 'propria' ? 'bg-ok-fundo text-ok' : 'bg-linha text-texto'}`}>{seloDaFonte(fonte)}</span>;
}
