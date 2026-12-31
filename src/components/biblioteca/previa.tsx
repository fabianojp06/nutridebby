import Link from 'next/link';
import type { ReactNode } from 'react';
import { FONTES, textoDaCitacao, type FontePublica } from '@/modules/alimentos/fontes';
import type { ItemDaPrevia, PreviaBiblioteca } from '@/modules/biblioteca/consulta';
import { ROTULOS } from '@/modules/biblioteca/ficha';
import { formatarData } from '@/modules/pacientes/datas';
import { gTexto, kcalTexto, quantidadeDoItem, type Nutrientes } from '@/modules/plano-alimentar/calculo';
import { MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { resumoDoPlano } from './lista';

const macros = (n: Nutrientes) =>
  `${kcalTexto(n.kcal)} kcal · Proteína ${gTexto(n.proteinaG)} g · Carboidrato ${gTexto(n.carboidratoG)} g · Lipídio ${gTexto(n.lipidioG)} g · Fibra ${gTexto(n.fibraG)} g`;

/** Nome, quantidade e energia. Sem o valor na fonte, o aviso do editor no lugar do número (nunca 0 como medido). */
function Item({ i }: { i: ItemDaPrevia }) {
  return (
    <p className="flex flex-wrap justify-between gap-x-4">
      <span className="min-w-0 break-words">
        {i.nome} — {quantidadeDoItem(i)}
      </span>
      <span className="text-sm text-suave">{i.semValor.includes('kcal') ? MSG_PLANO.semValor(i.fonte) : `${kcalTexto(i.totais.kcal)} kcal`}</span>
    </p>
  );
}

/**
 * A prévia do plano da biblioteca: só leitura. `voltarHref`: a lista; `extra`: o que vem antes das refeições (no
 * paciente, as respostas de alergia); `acoes`: o que se faz com o plano. Nome e CRN de quem revisou não existem aqui.
 */
export function PreviaDoPlano({ previa: p, voltarHref, extra, acoes }: { previa: PreviaBiblioteca; voltarHref: string; extra?: ReactNode; acoes: ReactNode }) {
  const itens = p.refeicoes.flatMap((r) => r.itens.flatMap((i) => [i, ...i.substituicoes]));
  const citacoes = (Object.keys(FONTES) as FontePublica[]).filter((f) => itens.some((i) => i.fonte === f));
  return (
    <div className="space-y-4 break-words">
      <Link href={voltarHref} className="inline-flex min-h-11 items-center text-link underline">Voltar à biblioteca</Link>
      <header className="space-y-1">
        <h1 className="font-titulo text-2xl font-semibold">{p.titulo}</h1>
        <p>{p.descricao}</p>
        <p className="text-suave">{resumoDoPlano(p, p.refeicoes.length)}</p>
        <p className="font-medium">Contém: {p.contem.length ? p.contem.map((a) => ROTULOS.alergenico[a]).join(', ') : 'nenhum alergênico marcado neste plano'}</p>
      </header>
      {extra}
      {acoes}
      <p className="rounded-2xl border border-borda bg-cartao p-3">
        <strong>Total do dia:</strong> {macros(p.totais)}
      </p>
      {p.refeicoes.map((r, n) => (
        <section key={n} aria-labelledby={`refeicao-${n}`} className="space-y-2 rounded-2xl border border-borda bg-cartao p-3">
          <h2 id={`refeicao-${n}`} className="font-titulo text-lg font-semibold">
            {r.nome} <span className="text-sm font-normal text-suave">{r.horario}</span>
          </h2>
          {r.observacao && <p className="whitespace-pre-line">{r.observacao}</p>}
          <ul className="divide-y divide-linha">
            {r.itens.map((i, k) => (
              <li key={k} className="space-y-1 py-2">
                <Item i={i} />
                {i.substituicoes.length > 0 && (
                  <ul aria-label={`Substituições de ${i.nome}`} className="space-y-1 border-l-2 border-borda pl-3">
                    {i.substituicoes.map((s, j) => (
                      <li key={j}>
                        <span className="text-sm text-suave">ou</span>
                        <Item i={s} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm">Total: {macros(r.totais)}</p>
        </section>
      ))}
      {p.orientacoes && (
        <section aria-labelledby="orientacoes" className="space-y-1">
          <h2 id="orientacoes" className="font-titulo text-lg font-semibold">Orientações</h2>
          <p className="whitespace-pre-line">{p.orientacoes}</p>
        </section>
      )}
      <section aria-labelledby="fontes" className="space-y-1 text-sm">
        <h2 id="fontes" className="font-titulo text-lg font-semibold">Fontes</h2>
        <ul className="list-disc pl-5">
          {p.fontes.map((f) => <li key={f}>{f}</li>)}
        </ul>
        {citacoes.map((f) => <p key={f} className="text-suave">{textoDaCitacao(f)}</p>)}
      </section>
      <p className="text-sm text-suave">Preparado com apoio de IA e revisado por nutricionista em {formatarData(p.revisadoEm)}</p>
    </div>
  );
}
