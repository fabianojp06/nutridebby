'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { useStatusSalvamento } from '@/app/painel/planos/editor/salvamento-contexto';
import { Carregando } from '@/components/ui/carregando';
import type { AcaoPlanoState } from './actions';

/**
 * `exigirSalvo`: dentro do editor, fica desabilitado enquanto o salvamento automático não terminou
 * (o status "Salvando…", "Alterações não salvas" ou o erro já está na linha do editor).
 * `nome`: nome acessível quando o mesmo rótulo se repete numa lista (começa pelo `rotulo`, WCAG 2.5.3; Plano 17).
 * `emAndamento`: o texto do botão enquanto a ação roda ("Criando o plano…"), com o indicador girando; sem ele, o rótulo fica e só
 * o indicador aparece. A região `status` está sempre montada (vazia) para o leitor de tela anunciar o início.
 */
export function BotaoAcao({ acao, rotulo, nome, confirmar, principal = true, exigirSalvo = false, emAndamento }: { acao: (s: AcaoPlanoState) => Promise<AcaoPlanoState>; rotulo: string; nome?: string; confirmar?: string; principal?: boolean; exigirSalvo?: boolean; emAndamento?: string }) {
  const [state, action, pendente] = useActionState(acao, {});
  const salvamento = useStatusSalvamento();
  const aguardando = exigirSalvo && salvamento !== 'salvo';
  return (
    <form action={action} onSubmit={(e) => { if (confirmar && !window.confirm(confirmar)) e.preventDefault(); }} className="space-y-1">
      <button disabled={pendente || aguardando} data-carga-propria aria-busy={pendente || undefined} aria-label={nome} className={`${principal ? 'inline-flex min-h-11 items-center justify-center rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95' : 'inline-flex min-h-11 items-center justify-center rounded-full border border-campo bg-cartao px-5 text-texto hover:bg-linha'} gap-2 disabled:opacity-50`}>{pendente ? <><Carregando />{emAndamento ?? rotulo}</> : rotulo}</button>
      <span aria-live="polite" className="sr-only">{pendente ? (emAndamento ?? rotulo) : ''}</span>
      {aguardando && salvamento !== 'salvando' && <p className="text-sm text-suave">Só dá para continuar com as alterações salvas.</p>}
      {state.erro && <p role="alert" className="text-sm text-erro">{state.erro}</p>}
      {state.continuar && <Link href={state.continuar.href} className="inline-flex min-h-11 items-center text-link underline">{state.continuar.rotulo}</Link>}
    </form>
  );
}
