'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { classeDoBotao } from '@/components/ui/botao';
import { MSG_SITE } from '@/modules/site/constantes';
import { ID_DO_EDITOR } from './ids';

/**
 * Plano 28 (US-562, SP-D45, §7.1): "Publicar site" fica no topo, fora do `<form>` do editor (`form=`), e o editor avisa
 * aqui quando está enviando — os dois botões do topo ficam desabilitados até a resposta (contra o duplo clique).
 */
const Enviando = createContext(false);
const MarcarEnvio = createContext<(enviando: boolean) => void>(() => {});

export function ProvedorDoEditor({ children }: { children: ReactNode }) {
  const [enviando, setEnviando] = useState(false);
  return (
    <MarcarEnvio value={setEnviando}>
      <Enviando value={enviando}>{children}</Enviando>
    </MarcarEnvio>
  );
}

/** O editor (`editor-form.tsx`) informa o `pending` do `useActionState`. */
export function useInformarEnvio(enviando: boolean) {
  const marcar = useContext(MarcarEnvio);
  useEffect(() => {
    marcar(enviando);
    return () => marcar(false);
  }, [marcar, enviando]);
}

/**
 * O botão padrão do editor vem antes de "Publicar site" na ordem do documento: o envio implícito (Enter num campo de
 * texto) clica no primeiro botão de envio do formulário em ordem de árvore, contando os de fora com `form=` (HTML,
 * "implicit submission" e "default button") — sem ele, Enter publicava. Oculto (`hidden`: o envio implícito não depende
 * de o botão aparecer), fora do Tab e da árvore de acessibilidade; desabilitado enquanto envia (Enter não reenvia).
 */
export function BotaoPublicar() {
  const enviando = useContext(Enviando);
  return (
    <>
      <button type="submit" form={ID_DO_EDITOR} name="intencao" value="salvar" hidden tabIndex={-1} aria-hidden="true" disabled={enviando} />
      <button type="submit" form={ID_DO_EDITOR} name="intencao" value="publicar" disabled={enviando} className={classeDoBotao()}>
        {MSG_SITE.publicar}
      </button>
    </>
  );
}
