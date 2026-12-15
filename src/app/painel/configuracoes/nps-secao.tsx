import { Aviso } from '@/components/ui/aviso';
import { Botao } from '@/components/ui/botao';
import { MSG_NPS } from '@/modules/nps/constantes';
import { definirNpsAction } from './actions';

const T = MSG_NPS.configuracao;

/**
 * PD-135 (RN-NPS-01): "Enviar pesquisa de satisfação (NPS)" — nasce desligado (opt-in), com a explicação curta ligada à caixa
 * (`aria-describedby`). O retorno ("…salva.") vem da URL (`?nps=salva`) e aparece logo abaixo do título (a âncora leva a ele).
 */
export function NpsSecao({ ligado, salva }: { ligado: boolean; salva: boolean }) {
  return (
    <section data-guia="nps-config" aria-labelledby="nps-titulo" className="max-w-lg space-y-3 rounded-3xl border border-borda bg-cartao p-5">
      <h2 id="nps-titulo" className="font-titulo text-lg font-semibold">
        {T.titulo}
      </h2>
      {salva && <Aviso tipo="ok">{T.salva}</Aviso>}
      <form action={definirNpsAction} className="space-y-3">
        <div className="flex min-h-11 items-center gap-3">
          <input id="enviarNps" name="enviarNps" type="checkbox" value="on" defaultChecked={ligado} aria-describedby="nps-explicacao" className="h-5 w-5" />
          <label htmlFor="enviarNps">{T.rotulo}</label>
        </div>
        <p id="nps-explicacao" className="text-sm text-suave">
          {T.explicacao}
        </p>
        <Botao variante="secundario">{T.salvar}</Botao>
      </form>
    </section>
  );
}
