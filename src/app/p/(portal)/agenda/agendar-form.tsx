'use client';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import { Botao } from '@/components/ui/botao';
import { SeletorHorarios } from '@/components/seletor-horarios';
import type { HorarioVisivel, LocalVisivel } from '@/modules/agenda/horarios';
import type { AgendaState } from './actions';

const SETA = 'inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-campo bg-cartao text-texto hover:bg-linha';

const Seta = ({ d }: { d: string }) => (
  <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

/** A navegação entre semanas: `base` é a página (sem query); a semana e o local escolhido vão na URL. */
export type SemanaDoForm = { base: string; rotulo: string; anterior: string | null; proxima: string | null };

/**
 * Agendar e remarcar no portal. Plano 23 (US-403, I-13): a escolha do local (com mais de um) filtra os horários aqui mesmo;
 * `localInicial` é o `?local=` ou, na remarcação, o local da consulta. A troca de semana leva o local escolhido. Nunca a sala.
 */
export function AgendarForm({ acao, horarios, locais, localInicial, rotulo, semana }: { acao: (s: AgendaState, f: FormData) => Promise<AgendaState>; horarios: HorarioVisivel[]; locais: LocalVisivel[]; localInicial: string | null; rotulo: string; semana: SemanaDoForm }) {
  const [s, enviar, enviando] = useActionState<AgendaState, FormData>(acao, {});
  const [local, setLocal] = useState<string | null>(localInicial);
  const href = (data: string) => `${semana.base}?semana=${data}${local ? `&local=${encodeURIComponent(local)}` : ''}`;
  return (
    <div className="space-y-4">
      <nav aria-label="Semana" className="flex items-center justify-between gap-2">
        {semana.anterior ? <Link href={href(semana.anterior)} className={SETA}><Seta d="m10 3-5 5 5 5" /><span className="sr-only">Semana anterior</span></Link> : <span className="size-11 shrink-0" />}
        <span className="text-center font-semibold">{semana.rotulo}</span>
        {semana.proxima ? <Link href={href(semana.proxima)} className={SETA}><Seta d="m6 3 5 5-5 5" /><span className="sr-only">Próxima semana</span></Link> : <span className="size-11 shrink-0" />}
      </nav>
      <form action={enviar} className="space-y-3">
        <SeletorHorarios horarios={horarios} locais={locais} local={local} aoTrocarLocal={setLocal} erro={s.erro} />
        {s.ok && <p role="status" className="rounded-2xl border border-ok bg-ok-fundo p-3">{s.ok}</p>}
        <Botao disabled={enviando}>{rotulo}</Botao>
      </form>
    </div>
  );
}
