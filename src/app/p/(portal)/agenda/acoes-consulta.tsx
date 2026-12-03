'use client';
import { useActionState, useEffect, useId, useState } from 'react';
import { Dialogo } from '@/components/dialogo';
import { Botao } from '@/components/ui/botao';
import { MSG_SOLICITACOES } from '@/modules/agenda/constantes';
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

const P = MSG_SOLICITACOES.portal;

/**
 * O formulário dentro da confirmação: "Voltar" e "Desistir do pedido" (o `<form>` dentro do diálogo, nunca o contrário). A
 * desistência não tem volta: o foco começa em "Voltar" (contrato do `Dialogo`, revisão da T8, I-2).
 */
export function FormularioDaDesistencia({ acao, aoVoltar, aoMudarPendente }: { acao: AcaoDaConsulta; aoVoltar: () => void; aoMudarPendente: (p: boolean) => void }) {
  const [s, desistir, pendente] = useActionState<AgendaState>(acao, {});
  useEffect(() => aoMudarPendente(pendente), [pendente, aoMudarPendente]);
  return (
    <form action={desistir} className="space-y-3">
      <Retorno s={s} />
      <div className="flex flex-wrap justify-end gap-3">
        <Botao type="button" variante="secundario" onClick={() => !pendente && aoVoltar()} aria-disabled={pendente || undefined} className="aria-disabled:opacity-60" data-foco-inicial="">Voltar</Botao>
        <Botao type="submit" variante="escuro" aria-disabled={pendente || undefined} className="aria-disabled:opacity-60" onClick={(e) => pendente && e.preventDefault()}>{P.desistir}</Botao>
      </div>
    </form>
  );
}

/**
 * Plano 23 (US-408, AG-D42): o pedido ainda aguardando — "Desistir do pedido" abre a confirmação "Desistir deste pedido?" no
 * `Dialogo` compartilhado (Plano 22). Confirmado, a action volta a "Minhas consultas" com "Pedido cancelado." (região fixa,
 * com o foco). Alvo de 44 px (portal).
 */
export function DesistirDoPedido({ acao }: { acao: AcaoDaConsulta }) {
  const [aberto, setAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const idBotao = useId();
  return (
    <div>
      <Botao id={idBotao} type="button" variante="secundario" aria-haspopup="dialog" onClick={() => setAberto(true)}>{P.desistir}</Botao>
      <Dialogo aberto={aberto} titulo={P.desistirConfirma} aoFechar={() => setAberto(false)} ocupado={ocupado} rodape={null} focoAoFechar={() => document.getElementById(idBotao)}>
        <FormularioDaDesistencia acao={acao} aoVoltar={() => setAberto(false)} aoMudarPendente={setOcupado} />
      </Dialogo>
    </div>
  );
}
