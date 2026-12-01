'use client';

import { useActionState, useState } from 'react';
import { SeletorHorarios } from '@/components/seletor-horarios';
import { MSG_AGENDA } from '@/modules/agenda/constantes';
import type { HorarioVisivel, Modalidade } from '@/modules/agenda/horarios';
import type { AcaoLinkState } from './actions';

/** A action de botão do link, já ligada ao token. */
type AcaoDoLink = (anterior: AcaoLinkState) => Promise<AcaoLinkState>;

type Props = {
  /**
   * SUS-128: as actions já ligadas ao token, NA PÁGINA (servidor). Um `.bind` aqui, no render, criava a cada render uma
   * referência com uma promessa `bound` nova: sem JS, quando a action devolve um estado (ex.: horário inválido no
   * "Remarcar"), o SSR do postback confere a assinatura por essa promessa, suspende e refaz o render — sem fim (CPU cheia
   * mesmo depois de o cliente desistir).
   */
  acoes: { confirmar: AcaoDoLink; cancelar: AcaoDoLink; avisar: AcaoDoLink; remarcar: (anterior: AcaoLinkState, dados: FormData) => Promise<AcaoLinkState> };
  ativa: boolean;
  confirmada: boolean;
  podeAlterar: boolean;
  pedidoRemarcacao: boolean;
  modalidade: Modalidade;
  temOnline: boolean;
  horarios: HorarioVisivel[];
};

function Retorno({ s }: { s: AcaoLinkState }) {
  if (s.erro) return <p role="alert" className="text-red-700">{s.erro}</p>;
  if (s.ok) return <p role="status" className="rounded bg-emerald-50 p-3">{s.ok}</p>;
  return null;
}

/**
 * Ações do link da consulta (US-033, US-035). Fica montado mesmo quando a consulta deixa de estar ativa: depois de
 * cancelar ou remarcar, a página se refaz (a consulta do link passa a "cancelada") e o retorno continua na tela.
 */
export function AcoesConsulta({ acoes, ativa, confirmada, podeAlterar, pedidoRemarcacao, modalidade, temOnline, horarios }: Props) {
  const [conf, confirmar, confirmando] = useActionState<AcaoLinkState>(acoes.confirmar, {});
  const [canc, cancelar, cancelando] = useActionState<AcaoLinkState>(acoes.cancelar, {});
  const [avis, avisar, avisando] = useActionState<AcaoLinkState>(acoes.avisar, {});
  const [rem, remarcar, remarcando] = useActionState<AcaoLinkState, FormData>(acoes.remarcar, {});
  // sem link padrão de chamada, só há horário presencial (US-031). SUS-108: o rádio vai com `defaultChecked` do estado (o
  // React o atualiza a cada renderização): o reset automático do formulário depois da action mantém a modalidade escolhida,
  // a mesma que filtra os horários; `checked` controlado voltava à da montagem.
  const [mod, setMod] = useState<Modalidade>(temOnline ? modalidade : 'presencial');
  if (!ativa) {
    return (
      <div className="space-y-3">
        <Retorno s={conf} />
        <Retorno s={rem} />
        <Retorno s={canc} />
        <Retorno s={avis} />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {!confirmada && (
        <form action={confirmar}>
          <button disabled={confirmando} className="rounded bg-emerald-700 px-4 py-2 text-white">Confirmar presença</button>
        </form>
      )}
      <Retorno s={conf} />
      {podeAlterar ? (
        <>
          <section aria-labelledby="remarcar" className="space-y-3">
            <h2 id="remarcar" className="text-lg font-semibold">Remarcar</h2>
            <form action={remarcar} className="space-y-3">
              {temOnline ? (
                <fieldset className="space-y-1">
                  <legend className="font-medium">Modalidade</legend>
                  {(['presencial', 'online'] as const).map((m) => (
                    <div key={m} className="flex items-center gap-2">
                      <input id={`mod-${m}`} type="radio" name="modalidade" value={m} defaultChecked={mod === m} onChange={() => setMod(m)} />
                      <label htmlFor={`mod-${m}`}>{m === 'presencial' ? 'Presencial' : 'Online'}</label>
                    </div>
                  ))}
                </fieldset>
              ) : (
                <input type="hidden" name="modalidade" value="presencial" />
              )}
              <p className="font-medium">Escolha um novo horário</p>
              <SeletorHorarios horarios={horarios} modalidade={mod} erro={rem.erroHorario} />
              <button disabled={remarcando} className="rounded border px-4 py-2">Remarcar para este horário</button>
            </form>
            <Retorno s={rem} />
          </section>
          <form action={cancelar} onSubmit={(e) => { if (!window.confirm('Cancelar esta consulta?')) e.preventDefault(); }}>
            <button disabled={cancelando} className="underline">Cancelar consulta</button>
          </form>
          <Retorno s={canc} />
        </>
      ) : (
        <>
          <p role="status">{MSG_AGENDA.foraDoPrazo}</p>
          {!pedidoRemarcacao && (
            <form action={avisar}>
              <button disabled={avisando} className="underline">Avisar que preciso remarcar</button>
            </form>
          )}
          <Retorno s={avis} />
        </>
      )}
    </div>
  );
}
