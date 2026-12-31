import Link from 'next/link';
import type { ReactNode } from 'react';
import { FONTES, textoDaCitacao, type FontePublica } from '@/modules/alimentos/fontes';
import type { ItemDaPrevia, PreviaBiblioteca } from '@/modules/biblioteca/consulta';
import { ALERGENICOS, MSG_BIBLIOTECA, ROTULOS } from '@/modules/biblioteca/ficha';
import { formatarData } from '@/modules/pacientes/datas';
import { gTexto, kcalTexto, quantidadeDoItem, type Nutrientes } from '@/modules/plano-alimentar/calculo';
import { MSG_PLANO } from '@/modules/plano-alimentar/constantes';
import { resumoDoPlano } from './lista';

const NUTRIENTES: [keyof Nutrientes, string, (v: number) => string][] = [
  ['kcal', 'energia', (v) => `${kcalTexto(v)} kcal`],
  ['proteinaG', 'proteína', (v) => `Proteína ${gTexto(v)} g`],
  ['carboidratoG', 'carboidrato', (v) => `Carboidrato ${gTexto(v)} g`],
  ['lipidioG', 'lipídio', (v) => `Lipídio ${gTexto(v)} g`],
  ['fibraG', 'fibra', (v) => `Fibra ${gTexto(v)} g`],
];
const maiuscula = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * Totais de `itens` (só os principais). Nutriente que nenhum deles tem na tabela não vira 0; se só alguns não têm, fica a
 * soma dos outros com o aviso.
 */
function Totais({ rotulo, n, itens, className }: { rotulo: ReactNode; n: Nutrientes; itens: ItemDaPrevia[]; className: string }) {
  const faltam = (c: keyof Nutrientes) => itens.filter((i) => i.semValor.includes(c)).length;
  const linha = NUTRIENTES.map(([c, nome, valor]) => (faltam(c) === itens.length ? `${maiuscula(nome)}: sem valor na tabela` : valor(n[c]))).join(' · ');
  return (
    <div className={className}>
      <p>
        {rotulo} {linha}
      </p>
      {NUTRIENTES.filter(([c]) => faltam(c) > 0 && faltam(c) < itens.length).map(([c, nome]) => (
        <p key={c} className="text-suave">{`Alimento sem valor de ${nome} na tabela fica fora da soma.`}</p>
      ))}
    </div>
  );
}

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

const conferidos = ALERGENICOS.map((a) => ROTULOS.alergenico[a].toLowerCase()).join(', ');

/**
 * A prévia do plano da biblioteca: só leitura. `voltarHref`: a lista; `extra`: o que vem antes das refeições (no
 * paciente, as respostas de alergia); `acoes`: o que se faz com o plano; `nivelDoTitulo`: 2 quando a tela já tem h1.
 * Nome e CRN de quem revisou não existem aqui.
 */
export function PreviaDoPlano({
  previa: p,
  voltarHref,
  extra,
  acoes,
  nivelDoTitulo = 1,
}: {
  previa: PreviaBiblioteca;
  voltarHref: string;
  extra?: ReactNode;
  acoes: ReactNode;
  nivelDoTitulo?: 1 | 2;
}) {
  const Titulo = nivelDoTitulo === 1 ? 'h1' : 'h2';
  const Secao = nivelDoTitulo === 1 ? 'h2' : 'h3';
  const itens = p.refeicoes.flatMap((r) => r.itens.flatMap((i) => [i, ...i.substituicoes]));
  const citacoes = (Object.keys(FONTES) as FontePublica[]).filter((f) => itens.some((i) => i.fonte === f));
  return (
    <div className="space-y-4 break-words">
      <Link href={voltarHref} className="inline-flex min-h-11 items-center text-link underline">Voltar à biblioteca</Link>
      <header className="space-y-1">
        <Titulo className="font-titulo text-2xl font-semibold">{p.titulo}</Titulo>
        <p>{p.descricao}</p>
        <p className="text-suave">{resumoDoPlano(p, p.refeicoes.length)}</p>
        <p className="font-medium">
          {p.contem.length
            ? `Contém: ${p.contem.map((a) => ROTULOS.alergenico[a]).join(', ')}`
            : `Nenhum destes foi marcado nos itens e nas substituições: ${conferidos}. Outros alergênicos não são conferidos.`}
        </p>
      </header>
      {extra}
      <p className="font-medium">{MSG_BIBLIOTECA.adaptar}</p>
      {acoes}
      <Totais rotulo={<strong>Total do dia:</strong>} n={p.totais} itens={p.refeicoes.flatMap((r) => r.itens)} className="rounded-2xl border border-borda bg-cartao p-3" />
      {p.refeicoes.map((r, n) => (
        <section key={n} aria-labelledby={`refeicao-${n}`} className="space-y-2 rounded-2xl border border-borda bg-cartao p-3">
          <Secao id={`refeicao-${n}`} className="font-titulo text-lg font-semibold">
            {r.nome} <span className="text-sm font-normal text-suave">{r.horario}</span>
          </Secao>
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
          <Totais rotulo="Total:" n={r.totais} itens={r.itens} className="text-sm" />
        </section>
      ))}
      {p.orientacoes && (
        <section aria-labelledby="orientacoes" className="space-y-1">
          <Secao id="orientacoes" className="font-titulo text-lg font-semibold">Orientações</Secao>
          <p className="whitespace-pre-line">{p.orientacoes}</p>
        </section>
      )}
      <section aria-labelledby="fontes" className="space-y-1 text-sm">
        <Secao id="fontes" className="font-titulo text-lg font-semibold">Fontes</Secao>
        <ul className="list-disc pl-5">
          {p.fontes.map((f) => <li key={f}>{f}</li>)}
        </ul>
        {citacoes.map((f) => <p key={f} className="text-suave">{textoDaCitacao(f)}</p>)}
      </section>
      <p className="text-sm text-suave">Preparado com apoio de IA e revisado por nutricionista em {formatarData(p.revisadoEm)}</p>
    </div>
  );
}
