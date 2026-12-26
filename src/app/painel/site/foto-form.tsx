'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Carregando } from '@/components/ui/carregando';
import { FOTO_MAX_BYTES, MSG_SITE } from '@/modules/site/constantes';
import { useAnuncio } from './use-anuncio';

/**
 * Plano 28 (US-561, RN-568): a foto do site num formulário próprio, FORA do `<form>` do editor (um envio não leva o outro).
 * Envio por `fetch` do arquivo cru para /api/painel/site/foto. A região de status junto do cartão anuncia "Enviando…" e o
 * resultado ("Foto atualizada.", "Foto removida."); o erro fica no `alert` abaixo da ajuda (`useAnuncio`: repete o anúncio
 * do mesmo erro). Deu certo → `router.refresh()` (a foto nova, sem remontar o editor nem perder o que não foi salvo). Sem
 * foto, o círculo com as iniciais.
 */
const REMOVENDO = 'Removendo a foto…';

export function FotoDoSite({ url, alt, iniciais }: { url: string | null; alt: string; iniciais: string }) {
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  // o mesmo erro duas vezes seguidas ("A foto pode ter até 10 MB.") é anunciado de novo: `useAnuncio` esvazia e repõe
  const [erro, setErro] = useAnuncio();
  const [situacao, setSituacao] = useState('');
  const [enviando, setEnviando] = useState<'POST' | 'DELETE' | null>(null);

  async function pedir(metodo: 'POST' | 'DELETE', corpo?: File) {
    const falha = metodo === 'POST' ? MSG_SITE.fotoRede : MSG_SITE.fotoRemoverFalhou;
    setErro('');
    setSituacao(metodo === 'POST' ? MSG_SITE.enviando : REMOVENDO);
    setEnviando(metodo);
    try {
      const res = await fetch('/api/painel/site/foto', { method: metodo, body: corpo });
      if (!res.ok) {
        const r = (await res.json().catch(() => ({}))) as { erro?: string };
        setSituacao('');
        setErro(r.erro ?? falha);
        return;
      }
      setSituacao(metodo === 'POST' ? MSG_SITE.fotoAtualizada : MSG_SITE.fotoRemovida);
      router.refresh();
    } catch {
      setSituacao('');
      setErro(falha);
    } finally {
      setEnviando(null);
    }
  }

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const arquivo = entrada.current?.files?.[0];
    setSituacao('');
    if (!arquivo) {
      setErro(MSG_SITE.fotoEscolha);
      return entrada.current?.focus();
    }
    if (arquivo.size > FOTO_MAX_BYTES) return setErro(MSG_SITE.fotoGrande);
    await pedir('POST', arquivo);
    if (entrada.current) entrada.current.value = '';
  }

  return (
    <section aria-labelledby="foto-titulo" data-guia="site-foto" className="space-y-3 rounded-3xl border border-borda bg-cartao p-5">
      <h2 id="foto-titulo" className="font-titulo text-lg font-semibold">{MSG_SITE.foto}</h2>
      <div className="flex flex-wrap items-center gap-4">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- URL assinada de 5 min (signFileUrl), fora do otimizador
          <img src={url} alt={alt} width={120} height={120} className="h-[120px] w-[120px] rounded-full object-cover" />
        ) : (
          <span aria-hidden="true" className="flex h-[120px] w-[120px] items-center justify-center rounded-full bg-destaque font-titulo text-3xl font-semibold text-white">
            {iniciais}
          </span>
        )}
        <form method="post" onSubmit={enviar} className="space-y-2">
          <label htmlFor="site-foto" className="block font-medium">{url ? MSG_SITE.trocarFoto : MSG_SITE.enviarFoto}</label>
          <input ref={entrada} id="site-foto" name="foto" type="file" accept="image/jpeg,image/png" aria-describedby="site-foto-ajuda site-foto-erro" />
          <div className="flex flex-wrap gap-2">
            <button disabled={enviando !== null} aria-busy={enviando === 'POST'} data-carga-propria className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-destaque px-5 font-semibold text-white hover:brightness-95 disabled:opacity-60">
              {enviando === 'POST' ? (
                <>
                  <Carregando />
                  {MSG_SITE.enviando}
                </>
              ) : url ? MSG_SITE.trocarFoto : MSG_SITE.enviarFoto}
            </button>
            {url && (
              <button
                type="button"
                disabled={enviando !== null}
                aria-busy={enviando === 'DELETE'}
                data-carga-propria
                onClick={() => {
                  if (window.confirm(MSG_SITE.confirmarRemoverFoto)) void pedir('DELETE');
                }}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-campo bg-cartao px-5 font-semibold text-texto hover:bg-linha disabled:opacity-60"
              >
                {enviando === 'DELETE' ? (
                  <>
                    <Carregando />
                    {REMOVENDO}
                  </>
                ) : (
                  MSG_SITE.removerFoto
                )}
              </button>
            )}
          </div>
        </form>
      </div>
      <p role="status" className="inline-flex items-center gap-2 text-sm font-medium">
        {enviando ? <Carregando /> : null}
        {situacao}
      </p>
      <p id="site-foto-ajuda" className="text-sm text-suave">{MSG_SITE.fotoAjuda}</p>
      <p id="site-foto-erro" role="alert" className="text-sm text-erro">{erro}</p>
    </section>
  );
}
