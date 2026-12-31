import Link from 'next/link';
import type { ReactNode } from 'react';
import type { FiltroBiblioteca, PlanoNaLista } from '@/modules/biblioteca/consulta';
import { ALERGENICOS, CONDICOES, MSG_BIBLIOTECA, OBJETIVOS, PADROES, ROTULOS } from '@/modules/biblioteca/ficha';
import { kcalTexto } from '@/modules/plano-alimentar/calculo';

/** "Hipertensão · Vegano · 1800 kcal · 6 refeições": condição (ou objetivo), padrão se não for onívoro, energia e quantidade. */
export function resumoDoPlano(p: Pick<PlanoNaLista, 'condicao' | 'objetivo' | 'padrao' | 'energiaKcal'>, refeicoes: number): string {
  return [
    p.condicao ? ROTULOS.condicao[p.condicao] : ROTULOS.objetivo[p.objetivo],
    ...(p.padrao === 'onivoro' ? [] : [ROTULOS.padrao[p.padrao]]),
    `${kcalTexto(p.energiaKcal)} kcal`,
    `${refeicoes} ${refeicoes === 1 ? 'refeição' : 'refeições'}`,
  ].join(' · ');
}

export const contagemDePlanos = (n: number): string => (n ? `${n} ${n === 1 ? 'plano' : 'planos'}` : MSG_BIBLIOTECA.nenhum);

/** Opções de Objetivo, Condição e Padrão: só o que algum plano carregado tem (e o já escolhido, para o campo não o esconder). */
export function opcoesDosFiltros(planos: PlanoNaLista[], escolhido: FiltroBiblioteca = {}) {
  const de = <C extends 'objetivo' | 'condicao' | 'padrao', T extends NonNullable<PlanoNaLista[C]>>(campo: C, lista: readonly T[], rotulos: Record<T, string>) =>
    lista.filter((v) => escolhido[campo] === v || planos.some((p) => p[campo] === v)).map((v): [T, string] => [v, rotulos[v]]);
  return { objetivo: de('objetivo', OBJETIVOS, ROTULOS.objetivo), condicao: de('condicao', CONDICOES, ROTULOS.condicao), padrao: de('padrao', PADROES, ROTULOS.padrao) };
}

/** Os planos achados. `base`: a rota da lista (a prévia é `base/codigo` + `query`, ou `base/id` com `porId`, no paciente); `extra`: conteúdo a mais em cada linha; `nivelDoTitulo`: 3 quando a lista fica sob um h2. */
export function ListaBiblioteca({ planos, base, query = '', extra, nivelDoTitulo = 2, anunciarVazio = true, porId = false }: { planos: PlanoNaLista[]; base: string; porId?: boolean; query?: string; extra?: (p: PlanoNaLista) => ReactNode; nivelDoTitulo?: 2 | 3; anunciarVazio?: boolean }) {
  const Titulo = nivelDoTitulo === 2 ? 'h2' : 'h3';
  if (!planos.length) return <p role={anunciarVazio ? 'status' : undefined}>{MSG_BIBLIOTECA.nenhum}</p>;
  return (
    <ul className="divide-y divide-linha rounded-2xl border border-borda bg-cartao">
      {planos.map((p) => (
        <li key={p.codigo} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-3">
          <div className="min-w-0 flex-1 basis-60 space-y-1 break-words">
            <Titulo className="font-semibold">{p.titulo}</Titulo>
            <p className="text-sm text-suave">
              {resumoDoPlano(p, p.refeicoes)}
              {' · '}
              {p.contem.length ? `Contém: ${p.contem.map((a) => ROTULOS.alergenico[a].toLowerCase()).join(', ')}` : `Nenhum dos ${ALERGENICOS.length} alergênicos conferidos foi marcado`}
            </p>
            {extra?.(p)}
          </div>
          <Link href={`${base}/${porId ? p.id : p.codigo}${query}`} aria-label={`Ver prévia de ${p.titulo}`} className="inline-flex min-h-11 items-center text-link underline">
            Ver prévia
          </Link>
        </li>
      ))}
    </ul>
  );
}
