'use client';

import { useActionState } from 'react';
import type { ConsultaState } from '../../actions';

/**
 * US-037: dois botões, cada um com a sua ação ligada no servidor (consulta e situação). Plano 26 (RN-509): `soFaltou` — a
 * recepção só registra "Faltou" (o botão "Realizada" nem é desenhado).
 */
export function PresencaForm({ realizada, faltou, soFaltou = false }: { realizada?: () => Promise<ConsultaState>; faltou: () => Promise<ConsultaState>; soFaltou?: boolean }) {
  const [sr, acaoRealizada, pr] = useActionState<ConsultaState>(realizada ?? (async () => ({})), {});
  const [sf, acaoFaltou, pf] = useActionState<ConsultaState>(faltou, {});
  const erro = sr.erros?.geral ?? sf.erros?.geral;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {!soFaltou && <form action={acaoRealizada}><button disabled={pr || pf} className="rounded-full border border-campo bg-cartao px-3 py-1.5 text-texto">Realizada</button></form>}
      <form action={acaoFaltou}><button disabled={pr || pf} className="rounded-full border border-campo bg-cartao px-3 py-1.5 text-texto">Faltou</button></form>
      {erro && <p role="alert" className="text-erro">{erro}</p>}
    </div>
  );
}
