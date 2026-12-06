'use client';

import { useActionState, useState } from 'react';
import { Botao } from '@/components/ui/botao';
import { semResetAutomatico } from '@/lib/form-sem-reset';
import { DIAS_ENVIO_AUTO, MSG_QUESTIONARIO } from '@/modules/questionarios/constantes';
import type { EnvioAutomaticoState } from './actions';

const A = MSG_QUESTIONARIO.automatico;
const DIAS = Array.from({ length: DIAS_ENVIO_AUTO.max - DIAS_ENVIO_AUTO.min + 1 }, (_, i) => DIAS_ENVIO_AUTO.min + i);
const CAMPO = 'w-full rounded-xl border border-campo bg-cartao p-2 text-texto';

type Props = {
  acao: (prev: EnvioAutomaticoState, formData: FormData) => Promise<EnvioAutomaticoState>;
  modelos: { id: string; nome: string }[];
  /** O que está gravado (o cartão abre com ele); desligado → o padrão (o primeiro da lista), "primeira" e 2 dias. */
  inicial: { ligado: boolean; modeloId: string; quando: 'primeira' | 'todas'; dias: number };
};

/**
 * US-522 (spec §6.2): o formulário do cartão "Envio automático". Controlado (o React 19 limpa campo não controlado depois
 * de erro da action); erro junto do campo, em `role="alert"`, ligado pelo `aria-describedby`.
 */
export function EnvioAutomaticoForm({ acao, modelos, inicial }: Props) {
  const [state, action, pendente] = useActionState<EnvioAutomaticoState, FormData>(acao, {});
  const [ligado, setLigado] = useState(inicial.ligado);
  const [modeloId, setModeloId] = useState(inicial.modeloId);
  const [quando, setQuando] = useState(inicial.quando);
  const [dias, setDias] = useState(String(inicial.dias));
  const e = state.erros ?? {};
  const descrito = (campo: string) => (e[campo] ? `automatico-${campo}-erro` : undefined);
  const erro = (campo: string) =>
    e[campo] ? (
      <p id={`automatico-${campo}-erro`} role="alert" className="text-sm text-erro">
        {e[campo]}
      </p>
    ) : null;
  return (
    <form ref={semResetAutomatico} action={action} className="space-y-4">
      <div className="flex min-h-11 items-center gap-2">
        <input id="automatico-ligado" name="ligado" value="sim" type="checkbox" checked={ligado} onChange={(ev) => setLigado(ev.target.checked)} className="size-5" aria-describedby="automatico-ligado-estado" />
        <label htmlFor="automatico-ligado" className="font-medium">{A.enviarSozinho}</label>
        <span id="automatico-ligado-estado" className="text-suave">{ligado ? A.ligado : A.desligado}</span>
      </div>
      <div className="space-y-1">
        <label htmlFor="automatico-modeloId" className="block font-medium">{A.questionario}</label>
        <select id="automatico-modeloId" name="modeloId" value={modeloId} onChange={(ev) => setModeloId(ev.target.value)} className={CAMPO}
          aria-invalid={e.modeloId ? true : undefined} aria-describedby={descrito('modeloId')}>
          {!modelos.some((m) => m.id === modeloId) && <option value="">{A.escolhaQuestionario}</option>}
          {modelos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
        </select>
        {erro('modeloId')}
      </div>
      <fieldset className="space-y-1" aria-describedby={descrito('quando')}>
        <legend className="font-medium">{A.quando}</legend>
        {(['primeira', 'todas'] as const).map((q) => (
          <div key={q} className="flex min-h-11 items-center gap-2">
            <input id={`automatico-quando-${q}`} type="radio" name="quando" value={q} checked={quando === q} onChange={() => setQuando(q)} className="size-5" />
            <label htmlFor={`automatico-quando-${q}`}>{A.opcoes[q]}</label>
          </div>
        ))}
        {erro('quando')}
      </fieldset>
      <div className="space-y-1">
        <label htmlFor="automatico-dias" className="block font-medium">{A.antecedencia}</label>
        <select id="automatico-dias" name="dias" value={dias} onChange={(ev) => setDias(ev.target.value)} className={CAMPO}
          aria-invalid={e.dias ? true : undefined} aria-describedby={descrito('dias')}>
          {DIAS.map((n) => <option key={n} value={n}>{A.dias(n)}</option>)}
        </select>
        {erro('dias')}
      </div>
      {e.geral && <p role="alert" className="text-erro">{e.geral}</p>}
      <Botao disabled={pendente}>{A.salvar}</Botao>
    </form>
  );
}
