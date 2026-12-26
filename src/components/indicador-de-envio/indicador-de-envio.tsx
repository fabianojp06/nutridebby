'use client';

import { useEffect, useRef } from 'react';
import { botaoDoEnvio, desmarcar, ehEnvioDeAcao, JANELA_MS, LIMITE_MS, marcar } from './logica';

/**
 * Indicador de envio, montado UMA vez no layout raiz (26/12/2026): quando uma ação de formulário começa de verdade, o botão que a
 * disparou ganha `data-enviando` (o CSS desenha o arco girando) e `aria-busy`, e uma região viva sem papel de `status` (para não
 * duplicar as das telas) avisa "Aguarde…" ao leitor de tela. "De verdade" = o evento `formdata`, que o navegador só dispara quando o
 * envio segue (um "Cancelar" numa confirmação, ou a validação do navegador, não chegam lá). O fim vem de um de três sinais: o
 * botão volta a ficar habilitado (a tela já o apaga enquanto espera), o formulário é limpo pelo React ao fim da ação, ou o limite de
 * segurança. Um botão que já desenha o próprio indicador (`data-carga-propria`) fica de fora.
 */
export function IndicadorDeEnvio() {
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let ultimo: { form: HTMLFormElement; botao: HTMLButtonElement | null; em: number } | null = null;
    const ativos = new Map<HTMLButtonElement, () => void>();

    const atualizarAviso = () => {
      if (aviso.current) aviso.current.textContent = ativos.size ? 'Aguarde…' : '';
    };
    const iniciar = (botao: HTMLButtonElement, form: HTMLFormElement) => {
      if (ativos.has(botao)) return;
      marcar(botao);
      let visto = false; // o botão chegou a ficar desabilitado
      const observador = new MutationObserver(() => {
        if (botao.disabled) visto = true;
        else if (visto) terminar();
      });
      observador.observe(botao, { attributes: true, attributeFilter: ['disabled'] });
      const aoLimpar = () => terminar();
      form.addEventListener('reset', aoLimpar);
      const limite = window.setTimeout(terminar, LIMITE_MS);
      function terminar() {
        observador.disconnect();
        form.removeEventListener('reset', aoLimpar);
        window.clearTimeout(limite);
        desmarcar(botao);
        ativos.delete(botao);
        atualizarAviso();
      }
      ativos.set(botao, terminar);
      atualizarAviso();
    };

    const aoEnviar = (e: SubmitEvent) => {
      if (!(e.target instanceof HTMLFormElement)) return;
      ultimo = { form: e.target, botao: e.submitter instanceof HTMLButtonElement ? e.submitter : null, em: Date.now() };
    };
    const aoMontarDados = (e: Event) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || !ultimo || ultimo.form !== form || Date.now() - ultimo.em > JANELA_MS) return;
      const { botao } = ultimo;
      ultimo = null;
      if (!ehEnvioDeAcao(form)) return;
      const alvo = botaoDoEnvio(botao, form.querySelector<HTMLButtonElement>('button[type="submit"], button:not([type])'));
      if (alvo) iniciar(alvo, form);
    };

    document.addEventListener('submit', aoEnviar, true);
    document.addEventListener('formdata', aoMontarDados, true);
    return () => {
      document.removeEventListener('submit', aoEnviar, true);
      document.removeEventListener('formdata', aoMontarDados, true);
      for (const terminar of [...ativos.values()]) terminar();
    };
  }, []);
  return <div ref={aviso} aria-live="polite" className="sr-only" />;
}
