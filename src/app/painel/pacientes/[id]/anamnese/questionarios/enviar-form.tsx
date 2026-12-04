'use client';

import { useActionState, useState } from 'react';
import { Botao } from '@/components/ui/botao';
import { semResetAutomatico } from '@/lib/form-sem-reset';
import { MSG_ENVIO as M } from '@/modules/questionarios/constantes';
import type { EnviarState } from './actions';

type Props = {
  acao: (prev: EnviarState, formData: FormData) => Promise<EnviarState>;
  modelos: { id: string; nome: string }[];
  selecionado: string | null;
  /** As consultas do seletor (a ficha); null no bloco da consulta (a consulta é a da página). */
  consultas: { id: string; rotulo: string }[] | null;
  /** Prefixo dos ids (a ficha e o bloco da consulta podem estar em telas diferentes; nunca na mesma). */
  prefixo: string;
};

/**
 * US-521 (§6.2): "Enviar questionário" — "Questionário" e, na ficha, "Consulta" (as futuras deste paciente e "Sem consulta
 * ligada"). Controlado: o React 19 limpa o campo não controlado depois de um erro da action. Erro junto do campo
 * (`aria-describedby`, `role="alert"`); o geral (situação do paciente) no topo.
 */
export function EnviarForm({ acao, modelos, selecionado, consultas, prefixo }: Props) {
  const [estado, enviar, pendente] = useActionState(acao, {});
  const [modeloId, setModeloId] = useState(selecionado ?? '');
  const [appointmentId, setAppointmentId] = useState(consultas?.[0]?.id ?? '');
  const e = estado.erros ?? {};
  const id = (campo: string) => `${prefixo}-${campo}`;
  return (
    <form ref={semResetAutomatico} action={enviar} className="space-y-3" noValidate>
      {e.geral && (
        <p role="alert" className="rounded-2xl border border-erro bg-erro-fundo p-3 text-erro">
          {e.geral}
        </p>
      )}
      <div className="flex flex-wrap items-start gap-3">
        <div className="space-y-1">
          <label htmlFor={id('modelo')} className="block font-medium">{M.questionario}</label>
          <select
            id={id('modelo')}
            name="modeloId"
            value={modeloId}
            onChange={(ev) => setModeloId(ev.target.value)}
            aria-invalid={e.modeloId ? true : undefined}
            aria-describedby={e.modeloId ? id('modelo-erro') : undefined}
            className="min-h-11 max-w-full rounded-xl border border-campo bg-cartao p-2 text-texto"
          >
            {modelos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
          </select>
          {e.modeloId && <p id={id('modelo-erro')} role="alert" className="text-sm text-erro">{e.modeloId}</p>}
        </div>
        {consultas && (
          <div className="space-y-1">
            <label htmlFor={id('consulta')} className="block font-medium">{M.consulta}</label>
            <select
              id={id('consulta')}
              name="appointmentId"
              value={appointmentId}
              onChange={(ev) => setAppointmentId(ev.target.value)}
              aria-invalid={e.appointmentId ? true : undefined}
              aria-describedby={e.appointmentId ? id('consulta-erro') : undefined}
              className="min-h-11 max-w-full rounded-xl border border-campo bg-cartao p-2 text-texto"
            >
              {consultas.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
              <option value="">{M.semConsulta}</option>
            </select>
            {e.appointmentId && <p id={id('consulta-erro')} role="alert" className="text-sm text-erro">{e.appointmentId}</p>}
          </div>
        )}
      </div>
      {!consultas && e.appointmentId && <p role="alert" className="text-sm text-erro">{e.appointmentId}</p>}
      <Botao disabled={pendente}>{M.botao}</Botao>
    </form>
  );
}
