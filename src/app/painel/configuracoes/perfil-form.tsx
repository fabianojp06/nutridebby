'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { Campo } from '@/components/campo';
import type { TenantRow } from '@/db/schema';
import { COR_PADRAO, FUSOS_BRASIL } from '@/modules/plataforma/marca-constantes';
import { salvarPerfilAction, type PerfilState } from '../actions';

export function PerfilForm({ tenant }: { tenant: TenantRow }) {
  const [state, action, pendente] = useActionState<PerfilState, FormData>(salvarPerfilAction, {});
  const e = state.erros ?? {};
  // T10-R2/PF-N9: em erro, `state.valores` manda inteiro — inclusive campo opcional limpo de
  // propósito (endereço) — nunca cai de volta no valor salvo por causa de string vazia.
  const v = state.valores;
  return (
    <form action={action} className="space-y-4">
      <Campo id="nomeExibicao" rotulo="Nome de exibição" required defaultValue={v ? v.nomeExibicao : tenant.nomeExibicao} erro={e.nomeExibicao} />
      {/* Plano 23 (spec §6.2): sem CRN, a dica (ligada por aria-describedby) avisa que ele vai no cabeçalho da página de agendamento */}
      <Campo id="crn" rotulo="CRN" required defaultValue={v ? v.crn : (tenant.crn ?? '')} erro={e.crn}
        dica={`Ex.: CRN-3 12345 (provisória ou secundária: CRN-3 12345-P ou -S)${tenant.crn ? '' : '. Informe o CRN: ele aparece na página de agendamento.'}`} />
      <Campo id="corPrimaria" rotulo="Cor principal" required defaultValue={v ? v.corPrimaria : (tenant.corPrimaria ?? COR_PADRAO)} erro={e.corPrimaria}
        dica="Formato #RRGGBB. O texto sobre a cor é branco, então ela precisa de contraste de pelo menos 4,5:1." />
      <Campo id="enderecoConsultorio" rotulo="Endereço profissional (documentos)" defaultValue={v ? v.enderecoConsultorio : (tenant.enderecoConsultorio ?? '')} erro={e.enderecoConsultorio}
        dica="Vai no cabeçalho dos documentos assinados. O endereço de cada local fica em Locais de atendimento." />
      {/* Plano 23 (AG-D7): o link padrão saiu do Perfil; a sala de cada local de videoconferência fica em Locais */}
      <p className="text-sm">
        <Link href="/painel/agenda/locais" className="text-link underline">O link da videoconferência agora fica em Locais de atendimento.</Link>
      </p>
      <Campo id="antecedenciaMinH" rotulo="Antecedência mínima para agendar (horas)" inputMode="numeric" defaultValue={v ? v.antecedenciaMinH : String(tenant.antecedenciaMinH)} erro={e.antecedenciaMinH} />
      <Campo id="cancelamentoMinH" rotulo="Cancelar ou remarcar até (horas antes)" inputMode="numeric" defaultValue={v ? v.cancelamentoMinH : String(tenant.cancelamentoMinH)} erro={e.cancelamentoMinH} />
      <div className="space-y-1">
        <label htmlFor="fuso" className="block font-medium">Fuso horário</label>
        <select id="fuso" name="fuso" defaultValue={v ? v.fuso : tenant.fuso} aria-invalid={e.fuso ? true : undefined} aria-describedby={e.fuso ? 'fuso-erro' : undefined} className="w-full rounded-xl border border-campo bg-cartao p-2 text-texto">
          {FUSOS_BRASIL.map((f) => <option key={f} value={f}>{f.replace('America/', '').replace('_', ' ')}</option>)}
        </select>
        {e.fuso && <p id="fuso-erro" role="alert" className="text-sm text-erro">{e.fuso}</p>}
      </div>
      <div className="flex items-center gap-2">
        <input id="agendamentoPublicoAtivo" name="agendamentoPublicoAtivo" type="checkbox" defaultChecked={v ? v.agendamentoPublicoAtivo === 'on' : tenant.agendamentoPublicoAtivo} />
        <label htmlFor="agendamentoPublicoAtivo">Permitir agendamento pela página pública</label>
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <input id="mostrarPercGorduraPaciente" name="mostrarPercGorduraPaciente" type="checkbox" aria-describedby="mostrarPercGorduraPaciente-dica" defaultChecked={v ? v.mostrarPercGorduraPaciente === 'on' : tenant.mostrarPercGorduraPaciente} />
          <label htmlFor="mostrarPercGorduraPaciente">Mostrar % de gordura ao paciente</label>
        </div>
        <p id="mostrarPercGorduraPaciente-dica" className="text-sm text-suave">Mesmo desligada, a cópia dos dados que o paciente pede inclui todas as medidas (LGPD, art. 18, II).</p>
      </div>
      {state.ok && <p role="status">Perfil salvo.</p>}
      <button disabled={pendente} className="inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95">Salvar perfil</button>
    </form>
  );
}
