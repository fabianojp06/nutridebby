'use client';

import { useActionState, useState } from 'react';
import { Campo } from '@/components/campo';
import { Botao } from '@/components/ui/botao';
import { semResetAutomatico } from '@/lib/form-sem-reset';
import type { CategoriaMeta } from '@/db/schema/questionarios-metas';
import { CATEGORIAS_META, COMO_FAZER_MAX, MSG_METAS, ROTULO_CATEGORIA, TITULO_META } from '@/modules/metas/constantes';
import type { FormMetaState } from './actions';

const P = MSG_METAS.painel;
const M = MSG_METAS.modelos;
const CLASSE_CAMPO = 'min-h-11 w-full rounded-xl border border-campo bg-cartao p-2 text-texto';
const descritoPor = (...ids: (string | false | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;

export type ModeloParaMeta = { id: string; titulo: string; comoFazer: string | null; categoria: CategoriaMeta };
export type ValoresDaMeta = { titulo: string; comoFazer: string; categoria: string; inicio: string; fim: string };
type Acao = (s: FormMetaState, fd: FormData) => Promise<FormMetaState>;

function Erro({ id, children }: { id: string; children?: string }) {
  return children ? <p id={id} role="alert" className="text-sm text-erro">{children}</p> : null;
}

/**
 * US-528: o formulário da meta — "Nova meta" (com "A partir de um modelo", que preenche os campos para ajustar antes de
 * adicionar) e "Editar" (no registro da meta; o início fica só leitura depois do primeiro registro). Controlado: o React 19
 * limpa campo não controlado depois da action. Cada erro fica junto do campo (`role="alert"`, `aria-describedby`).
 */
export function FormularioDaMeta({
  acao,
  prefixo,
  inicial,
  hoje,
  limiteInicio,
  modelos,
  inicioFixo = false,
  rotuloBotao,
}: {
  acao: Acao;
  prefixo: string;
  inicial: ValoresDaMeta;
  hoje: string;
  limiteInicio: string;
  modelos?: ModeloParaMeta[];
  inicioFixo?: boolean;
  rotuloBotao: string;
}) {
  const [state, action, pendente] = useActionState(acao, {});
  const [v, setV] = useState<ValoresDaMeta>(inicial);
  const [modeloId, setModeloId] = useState('');
  const e = state.erros ?? {};
  const id = (campo: string) => `${prefixo}-${campo}`;
  const muda = (campo: keyof ValoresDaMeta) => (ev: { target: { value: string } }) => setV((x) => ({ ...x, [campo]: ev.target.value }));
  const escolherModelo = (valor: string) => {
    setModeloId(valor);
    const m = modelos?.find((x) => x.id === valor);
    if (m) setV((x) => ({ ...x, titulo: m.titulo, comoFazer: m.comoFazer ?? '', categoria: m.categoria }));
  };
  return (
    <form ref={semResetAutomatico} action={action} className="max-w-2xl space-y-4" noValidate>
      {e.geral && <p role="alert" className="text-erro">{e.geral}</p>}
      {modelos && (
        <div className="space-y-1">
          <label htmlFor={id('modelo')} className="block font-medium">{P.aPartirDeModelo}</label>
          <select
            id={id('modelo')}
            name="modeloId"
            value={modeloId}
            onChange={(ev) => escolherModelo(ev.target.value)}
            aria-invalid={e.modeloId ? true : undefined}
            aria-describedby={descritoPor(e.modeloId && `${id('modelo')}-erro`)}
            className={CLASSE_CAMPO}
          >
            <option value="">{M.nenhum}</option>
            {modelos.map((m) => <option key={m.id} value={m.id}>{m.titulo}</option>)}
          </select>
          <Erro id={`${id('modelo')}-erro`}>{e.modeloId}</Erro>
        </div>
      )}
      <Campo id={id('titulo')} name="titulo" rotulo={M.meta} required maxLength={TITULO_META.max} value={v.titulo} onChange={muda('titulo')} erro={e.titulo} />
      <div className="space-y-1">
        <label htmlFor={id('como-fazer')} className="block font-medium">{M.comoFazer}</label>
        <textarea
          id={id('como-fazer')}
          name="comoFazer"
          rows={3}
          maxLength={COMO_FAZER_MAX}
          value={v.comoFazer}
          onChange={muda('comoFazer')}
          aria-invalid={e.comoFazer ? true : undefined}
          aria-describedby={descritoPor(e.comoFazer && `${id('como-fazer')}-erro`)}
          className={CLASSE_CAMPO}
        />
        <Erro id={`${id('como-fazer')}-erro`}>{e.comoFazer}</Erro>
      </div>
      <div className="space-y-1">
        <label htmlFor={id('categoria')} className="block font-medium">{M.categoria}</label>
        <select
          id={id('categoria')}
          name="categoria"
          required
          value={v.categoria}
          onChange={muda('categoria')}
          aria-invalid={e.categoria ? true : undefined}
          aria-describedby={descritoPor(e.categoria && `${id('categoria')}-erro`)}
          className={CLASSE_CAMPO}
        >
          <option value="">{M.escolhaCategoria}</option>
          {CATEGORIAS_META.map((c) => <option key={c} value={c}>{ROTULO_CATEGORIA[c]}</option>)}
        </select>
        <Erro id={`${id('categoria')}-erro`}>{e.categoria}</Erro>
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="min-w-48 flex-1">
          <Campo
            id={id('inicio')}
            name="inicio"
            type="date"
            rotulo={P.comecaEm}
            required
            value={v.inicio}
            onChange={muda('inicio')}
            readOnly={inicioFixo}
            min={inicioFixo ? undefined : hoje}
            max={inicioFixo ? undefined : limiteInicio}
            dica={inicioFixo ? P.inicioFixo : undefined}
            erro={e.inicio}
          />
        </div>
        <div className="min-w-48 flex-1">
          <Campo id={id('fim')} name="fim" type="date" rotulo={P.terminaEm} value={v.fim} onChange={muda('fim')} min={v.inicio || undefined} erro={e.fim} />
        </div>
      </div>
      <Botao type="submit" disabled={pendente}>{rotuloBotao}</Botao>
    </form>
  );
}

/**
 * US-528 "Nova meta" em `details`: a âncora `#nova-meta` fica no `summary` (focável); `AbrirPeloHash` abre o `details`
 * quando se chega por ela (o "Adicionar" do Início). Com 8 metas vigentes (cenário "Limite" da US-528, decisão #165 da T8d),
 * no lugar do formulário fica "Adicionar meta" visível e indisponível, com o motivo ao lado: `aria-disabled` (não
 * `disabled`, que tira o botão da ordem do Tab e derruba o foco no `<body>`), `type="button"` sem ação (nada é enviado) e
 * o motivo no `aria-describedby` (o leitor de tela o lê junto do botão).
 */
export function NovaMeta({ acao, modelos, hoje, limiteInicio, noLimite }: { acao: Acao; modelos: ModeloParaMeta[]; hoje: string; limiteInicio: string; noLimite: boolean }) {
  return (
    <details className="rounded-2xl border border-borda p-4" data-guia="metas-nova">
      <summary id="nova-meta" className="min-h-11 cursor-pointer content-center font-semibold">{P.nova}</summary>
      <div className="mt-3">
        {noLimite ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Botao type="button" aria-disabled="true" aria-describedby="nova-meta-limite" className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60">
              {P.adicionar}
            </Botao>
            <p id="nova-meta-limite">{P.limite}</p>
          </div>
        ) : (
          <FormularioDaMeta acao={acao} prefixo="nova-meta" inicial={{ titulo: '', comoFazer: '', categoria: '', inicio: hoje, fim: '' }} hoje={hoje} limiteInicio={limiteInicio} modelos={modelos} rotuloBotao={P.adicionar} />
        )}
      </div>
    </details>
  );
}
