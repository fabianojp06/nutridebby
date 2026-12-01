'use client';
import { useActionState } from 'react';
import type { AgendaState } from './actions';

/** A action de botão da consulta, já ligada ao id na página (SUS-128: ver `consulta/[token]/acoes.tsx`). */
type AcaoDaConsulta = (anterior: AgendaState) => Promise<AgendaState>;

const Retorno = ({ s }: { s: AgendaState }) => (s.erro ? <p role="alert" className="text-erro">{s.erro}</p> : s.ok ? <p role="status" className="rounded bg-ok-fundo p-3">{s.ok}</p> : null);

/** US-033 / US-035 no PWA: confirmar; dentro do prazo, cancelar; fora dele, só avisar a nutricionista (RN-04). */
export function AcoesConsulta({ acoes, confirmada, podeAlterar, pedidoRemarcacao }: {
  acoes: { confirmar: AcaoDaConsulta; cancelar: AcaoDaConsulta; avisar: AcaoDaConsulta };
  confirmada: boolean;
  podeAlterar: boolean;
  pedidoRemarcacao: boolean;
}) {
  const [conf, confirmar, confirmando] = useActionState<AgendaState>(acoes.confirmar, {});
  const [canc, cancelar, cancelando] = useActionState<AgendaState>(acoes.cancelar, {});
  const [avis, avisar, avisando] = useActionState<AgendaState>(acoes.avisar, {});
  return (
    <div className="space-y-3">
      {!confirmada && (
        <form action={confirmar}>
          <button disabled={confirmando} className="min-h-11 rounded-xl bg-destaque px-4 font-semibold text-white">Confirmar presença</button>
        </form>
      )}
      <Retorno s={conf} />
      {podeAlterar ? (
        <form action={cancelar} onSubmit={(e) => { if (!window.confirm('Cancelar esta consulta?')) e.preventDefault(); }}>
          <button disabled={cancelando} className="min-h-11 rounded-xl border border-borda bg-cartao px-4">Cancelar consulta</button>
        </form>
      ) : (
        <>
          <p>Para alterar, fale com sua nutricionista.</p>
          {!pedidoRemarcacao && (
            <form action={avisar}>
              <button disabled={avisando} className="min-h-11 rounded-xl border border-borda bg-cartao px-4">Avisar que preciso remarcar</button>
            </form>
          )}
        </>
      )}
      <Retorno s={canc} />
      <Retorno s={avis} />
    </div>
  );
}
