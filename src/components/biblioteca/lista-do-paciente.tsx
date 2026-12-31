'use client';

import { useState } from 'react';
import { semAcento } from '@/lib/sem-acento';
import type { FiltroBiblioteca, PlanoNaLista } from '@/modules/biblioteca/consulta';
import { CONDICOES, MSG_BIBLIOTECA, OBJETIVOS, PADROES, ROTULOS } from '@/modules/biblioteca/ficha';
import { kcalTexto } from '@/modules/plano-alimentar/calculo';
import { ListaBiblioteca } from './lista';

/**
 * A lista da biblioteca dentro do paciente. O filtro é feito aqui, sobre os planos já carregados, e não vai à URL: ao lado
 * do id do paciente, "condição" seria dado de saúde no log de acesso e no histórico do navegador. Por isso não há
 * formulário nem campo com nome. Sem JavaScript, fica a lista inteira.
 */

/** Como a busca da biblioteca: título e descrição, sem acento nem maiúscula, todas as palavras (até 6). Mantém a ordem. */
export function filtrarPlanos(planos: PlanoNaLista[], f: FiltroBiblioteca): PlanoNaLista[] {
  const palavras = semAcento(f.texto ?? '').split(/[\s,;]+/).filter(Boolean).slice(0, 6);
  return planos.filter((p) => {
    const onde = semAcento(`${p.titulo} ${p.descricao}`);
    return (
      palavras.every((w) => onde.includes(w)) &&
      (!f.objetivo || p.objetivo === f.objetivo) &&
      (!f.condicao || p.condicao === f.condicao) &&
      (!f.padrao || p.padrao === f.padrao) &&
      (!f.energiaKcal || p.energiaKcal === f.energiaKcal)
    );
  });
}

const CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';
const VAZIO = { texto: '', objetivo: '', condicao: '', padrao: '', energia: '' };

export function ListaDoPaciente({ planos, base }: { planos: PlanoNaLista[]; base: string }) {
  const [campos, setCampos] = useState(VAZIO);
  const mudar = (nome: keyof typeof VAZIO, valor: string) => setCampos((c) => ({ ...c, [nome]: valor }));
  const energias = [...new Set(planos.map((p) => p.energiaKcal))].sort((a, b) => a - b);
  const achados = filtrarPlanos(planos, {
    texto: campos.texto,
    objetivo: OBJETIVOS.find((v) => v === campos.objetivo),
    condicao: CONDICOES.find((v) => v === campos.condicao),
    padrao: PADROES.find((v) => v === campos.padrao),
    energiaKcal: energias.find((v) => String(v) === campos.energia),
  });
  const select = (nome: keyof typeof VAZIO, rotulo: string, todos: string, opcoes: [string | number, string][]) => (
    <div className="min-w-0 space-y-1">
      <label htmlFor={`biblioteca-${nome}`} className="block font-medium">{rotulo}</label>
      <select id={`biblioteca-${nome}`} value={campos[nome]} onChange={(e) => mudar(nome, e.target.value)} className={CAMPO}>
        <option value="">{todos}</option>
        {opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </select>
    </div>
  );
  return (
    <div className="space-y-4">
      <div role="search" aria-label="Buscar na biblioteca" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1 sm:col-span-2 lg:col-span-4">
          <label htmlFor="biblioteca-texto" className="block font-medium">Buscar</label>
          <input id="biblioteca-texto" type="search" maxLength={100} autoComplete="off" value={campos.texto} onChange={(e) => mudar('texto', e.target.value)} className={CAMPO} />
        </div>
        {select('objetivo', 'Objetivo', 'Todos', OBJETIVOS.map((v) => [v, ROTULOS.objetivo[v]]))}
        {select('condicao', 'Condição', 'Todas', CONDICOES.map((v) => [v, ROTULOS.condicao[v]]))}
        {select('padrao', 'Padrão', 'Todos', PADROES.map((v) => [v, ROTULOS.padrao[v]]))}
        {select('energia', 'Energia', 'Todas', energias.map((v) => [v, `${kcalTexto(v)} kcal`]))}
        <div className="sm:col-span-2 lg:col-span-4">
          <button type="button" onClick={() => setCampos(VAZIO)} className="inline-flex min-h-11 items-center text-link underline">Limpar filtros</button>
        </div>
      </div>
      {/* um anúncio só, numa região que já está na tela quando o texto muda */}
      <p aria-live="polite" className="sr-only">{achados.length ? `${achados.length} ${achados.length === 1 ? 'plano' : 'planos'}` : MSG_BIBLIOTECA.nenhum}</p>
      <ListaBiblioteca planos={achados} base={base} nivelDoTitulo={3} anunciarVazio={false} />
    </div>
  );
}
