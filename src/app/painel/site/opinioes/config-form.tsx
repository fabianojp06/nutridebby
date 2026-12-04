import { Botao } from '@/components/ui/botao';
import { MSG_OPINIOES } from '@/modules/site/constantes';
import type { ConfigDoPainel } from '@/modules/site/opinioes';
import { salvarConfigAction } from './actions';

const C = MSG_OPINIOES.config;

/**
 * Plano 28 (US-564, §7.3, SP-D49): as duas chaves no TOPO da tela, salvas por "Salvar configuração" (nada muda ao só marcar,
 * WCAG 3.2.2). O aviso "Antes de ligar: …" fica sempre visível com a chave desligada, também sem JavaScript; "Li o aviso" é
 * obrigatório para ligar as opiniões no site. Servidor puro: o formulário funciona sem JS.
 */
export function ConfigDasOpinioes({ config, filtro, valores }: { config: ConfigDoPainel; filtro: string; valores?: { pedir: boolean; noSite: boolean } }) {
  const pedir = valores?.pedir ?? config.ativas;
  const noSite = valores?.noSite ?? config.noSite;
  return (
    <section aria-labelledby="opinioes-config" data-guia="opinioes-config" className="space-y-3 rounded-3xl border border-borda bg-cartao p-5">
      <h2 id="opinioes-config" className="font-titulo text-lg font-semibold">
        {C.titulo}
      </h2>
      <form action={salvarConfigAction} className="space-y-3">
        <input type="hidden" name="situacao" value={filtro} />
        <div>
          <label htmlFor="opinioes-pedir" className="flex min-h-11 items-center gap-2">
            <input id="opinioes-pedir" name="pedir" type="checkbox" defaultChecked={pedir} aria-describedby="opinioes-pedir-ajuda" className="h-5 w-5" />
            <span>{C.pedir}</span>
          </label>
          <p id="opinioes-pedir-ajuda" className="text-sm text-suave">
            {C.explicacao}
          </p>
        </div>
        <div>
          <label htmlFor="opinioes-no-site" className="flex min-h-11 items-center gap-2">
            <input id="opinioes-no-site" name="noSite" type="checkbox" defaultChecked={noSite} aria-describedby="opinioes-aviso" className="h-5 w-5" />
            <span>{C.noSite}</span>
          </label>
          <p id="opinioes-aviso" className="rounded-2xl border border-aviso bg-aviso-fundo p-3 text-sm text-aviso">
            {C.aviso}
          </p>
          <label htmlFor="opinioes-li-aviso" className="flex min-h-11 items-center gap-2">
            <input id="opinioes-li-aviso" name="liAviso" type="checkbox" className="h-5 w-5" />
            <span>{C.liAviso}</span>
          </label>
        </div>
        <Botao type="submit">{C.salvar}</Botao>
      </form>
    </section>
  );
}
