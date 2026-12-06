'use client';

import { useState } from 'react';
import { MSG_SITE } from '@/modules/site/constantes';
import { useAnuncio } from './use-anuncio';

/**
 * Plano 28 (US-562): "Endereço: {url}" (selecionável) e "Copiar endereço", com o resultado da cópia anunciado — também na
 * segunda cópia seguida ("Endereço copiado." duas vezes: `useAnuncio` esvazia a região e repõe o texto).
 */
export function EnderecoDoSite({ url }: { url: string }) {
  const [texto, anunciar] = useAnuncio();
  const [falhou, setFalhou] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setFalhou(false);
      anunciar(MSG_SITE.enderecoCopiado);
    } catch {
      setFalhou(true);
      anunciar(MSG_SITE.copiaFalhou);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className="min-w-0 break-words [overflow-wrap:anywhere]">
        {MSG_SITE.endereco} <span className="select-all font-medium">{url}</span>
      </p>
      <button type="button" onClick={copiar} className="inline-flex min-h-11 items-center rounded-full border border-campo bg-cartao px-4 font-medium text-texto hover:bg-linha">
        {MSG_SITE.copiarEndereco}
      </button>
      <p role="status" className={falhou ? 'w-full text-sm text-erro' : 'w-full text-sm text-suave'}>
        {texto}
      </p>
    </div>
  );
}
