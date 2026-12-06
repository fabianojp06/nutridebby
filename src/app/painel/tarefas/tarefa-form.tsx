'use client';

import { useActionState, useEffect, useRef } from 'react';
import { Campo } from '@/components/campo';
import { focarPrimeiroErro } from '@/components/focar-primeiro-erro';
import { Botao } from '@/components/ui/botao';
import { DETALHES_MAX, MSG_TAREFAS, TITULO_MAX } from '@/modules/tarefas/constantes';
import { criarTarefaAction, salvarTarefaAction, type TarefaState } from './actions';

const M = MSG_TAREFAS;
/** A opção "sem paciente" do seletor (fora da §6.2, como a do Financeiro: aguarda a aprovação do dono com os textos novos). */
const SEM_PACIENTE = 'Nenhum';
const CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';

type Valores = { titulo: string; detalhes: string; prazo: string; paciente: string };

/** As ajudas e o erro de um campo, ligados por aria-describedby (a ajuda primeiro, como no `Campo`). */
const descricao = (id: string, erro?: string) => [`${id}-dica`, erro ? `${id}-erro` : null].filter(Boolean).join(' ');

/**
 * US-600/US-601 (§7, D8 do Plano 18): o formulário da tarefa, em página. `noValidate`: as mensagens são as do módulo, junto do
 * campo (`role="alert"`, aria-describedby), com o foco no primeiro erro. Os limites estão na ajuda de cada campo (o
 * `maxLength` corta a digitação; a ajuda evita o corte sem aviso, RN-601). Campos não controlados: depois de um erro o
 * formulário remonta (`key`) com o que foi digitado — no React 19 os campos voltam ao padrão depois da action (SUS-108). O
 * paciente vai no campo `paciente` (contrato do módulo).
 */
export function TarefaForm({ id, inicial, pacientes }: { id?: string; inicial: Valores; pacientes: { id: string; nome: string }[] }) {
  const [state, action, pendente] = useActionState<TarefaState, FormData>(id ? salvarTarefaAction : criarTarefaAction, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.erros) focarPrimeiroErro(form.current);
  }, [state]);
  const v: Valores = { ...inicial, ...state.valores };
  const e = state.erros ?? {};
  return (
    <form ref={form} key={state.envio} action={action} noValidate className="max-w-2xl space-y-4 rounded-3xl border border-borda bg-cartao p-5">
      {id && <input type="hidden" name="id" value={id} />}
      {e.geral && (
        <p role="alert" tabIndex={-1} className="text-sm text-erro">
          {e.geral}
        </p>
      )}
      <div className="space-y-1">
        <label htmlFor="titulo" className="block font-medium">
          {M.campoTitulo}
        </label>
        <input
          id="titulo"
          name="titulo"
          maxLength={TITULO_MAX}
          autoComplete="off"
          aria-invalid={e.titulo ? true : undefined}
          aria-describedby={['titulo-dica', 'titulo-paciente-dica', e.titulo ? 'titulo-erro' : null].filter(Boolean).join(' ')}
          className={CAMPO}
          defaultValue={v.titulo}
        />
        <p id="titulo-dica" className="text-sm text-suave">
          {M.ajudaTitulo}
        </p>
        <p id="titulo-paciente-dica" className="text-sm text-suave">
          {M.ajudaTituloPaciente}
        </p>
        {e.titulo && (
          <p id="titulo-erro" role="alert" className="text-sm text-erro">
            {e.titulo}
          </p>
        )}
      </div>
      <div className="space-y-1">
        <label htmlFor="detalhes" className="block font-medium">
          {M.campoDetalhes}
        </label>
        <textarea
          id="detalhes"
          name="detalhes"
          rows={5}
          maxLength={DETALHES_MAX}
          aria-invalid={e.detalhes ? true : undefined}
          aria-describedby={descricao('detalhes', e.detalhes)}
          className={CAMPO}
          defaultValue={v.detalhes}
        />
        <p id="detalhes-dica" className="text-sm text-suave">
          {M.ajudaDetalhes}
        </p>
        {e.detalhes && (
          <p id="detalhes-erro" role="alert" className="text-sm text-erro">
            {e.detalhes}
          </p>
        )}
      </div>
      <div className="sm:max-w-xs">
        <Campo id="prazo" rotulo={M.campoPrazo} type="date" erro={e.prazo} defaultValue={v.prazo} />
      </div>
      <div className="space-y-1">
        <label htmlFor="paciente" className="block font-medium">
          {M.campoPaciente}
        </label>
        <select
          id="paciente"
          name="paciente"
          aria-invalid={e.paciente ? true : undefined}
          aria-describedby={descricao('paciente', e.paciente)}
          className={CAMPO}
          defaultValue={v.paciente}
        >
          <option value="">{SEM_PACIENTE}</option>
          {pacientes.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </select>
        <p id="paciente-dica" className="text-sm text-suave">
          {M.ajudaPaciente}
        </p>
        {e.paciente && (
          <p id="paciente-erro" role="alert" className="text-sm text-erro">
            {e.paciente}
          </p>
        )}
      </div>
      <Botao type="submit" disabled={pendente}>
        {M.salvar}
      </Botao>
    </form>
  );
}
