import Link from 'next/link';
import type { ReactNode } from 'react';
import type { PlanoNaLista } from '@/modules/biblioteca/consulta';
import { ALERGENICOS, ROTULOS } from '@/modules/biblioteca/ficha';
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

/** Os planos achados. `base`: a rota da lista (a prévia é `base/codigo` + `query`); `extra`: conteúdo a mais em cada linha. */
export function ListaBiblioteca({ planos, base, query = '', extra }: { planos: PlanoNaLista[]; base: string; query?: string; extra?: (p: PlanoNaLista) => ReactNode }) {
  if (!planos.length) return <p role="status">Nenhum plano encontrado com esses filtros.</p>;
  return (
    <ul className="divide-y divide-linha rounded-2xl border border-borda bg-cartao">
      {planos.map((p) => (
        <li key={p.codigo} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 p-3">
          <div className="min-w-0 flex-1 basis-60 space-y-1 break-words">
            <h2 className="font-semibold">{p.titulo}</h2>
            <p className="text-sm text-suave">
              {resumoDoPlano(p, p.refeicoes)}
              {' · '}
              {p.contem.length ? `Contém: ${p.contem.map((a) => ROTULOS.alergenico[a].toLowerCase()).join(', ')}` : `Nenhum dos ${ALERGENICOS.length} alergênicos conferidos foi marcado`}
            </p>
            {extra?.(p)}
          </div>
          <Link href={`${base}/${p.codigo}${query}`} aria-label={`Ver prévia de ${p.titulo}, ${kcalTexto(p.energiaKcal)} kcal`} className="inline-flex min-h-11 items-center text-link underline">
            Ver prévia
          </Link>
        </li>
      ))}
    </ul>
  );
}
