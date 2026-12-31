import { MSG_VISOES as M } from '@/modules/agenda/constantes';
import { ROTULO_TIPO_CONSULTA, SELO_PRESENCA_A_REGISTRAR } from '@/modules/agenda/status';
import { MARCADOR_RETORNO_LIGADO, PEDIDOS_NA_AGENDA } from '@/modules/agenda/visoes';

/**
 * Plano 23 (RN-415, spec §7): as marcas da grade, só com os tokens que já existem (`bg-linha`, `aviso`, `ok`, nos dois
 * modos). A diferença entre elas é o texto: a cor só reforça (WCAG 1.4.1). Usadas pela legenda e pelos itens da grade.
 */
export const MARCA = {
  primeira: 'border-l-4 border-ok bg-ok-fundo',
  retorno: 'border-l-4 border-borda bg-linha',
  pedido: 'border-l-4 border-dashed border-aviso bg-aviso-fundo',
  presenca: 'border-l-4 border-aviso bg-aviso-fundo',
  bloqueio: 'border-l-4 border-aviso bg-aviso-fundo text-aviso',
  retornoPrevisto: 'border-l-4 border-dotted border-ok bg-cartao',
  aniversario: 'border-l-4 border-dotted border-aviso bg-cartao',
} as const;

/** O aviso do que pede ação (`AvisoDoItem`), igual na grade e na legenda. */
export const SINAL = 'mr-1 rounded border border-aviso bg-aviso-fundo px-1 text-xs font-semibold text-aviso';

const ITENS: { rotulo: string; marca?: string; sinal?: string }[] = [
  { rotulo: ROTULO_TIPO_CONSULTA.primeira, marca: MARCA.primeira },
  { rotulo: ROTULO_TIPO_CONSULTA.retorno, marca: MARCA.retorno },
  ...(PEDIDOS_NA_AGENDA ? [{ rotulo: M.pedidoAResponder, marca: MARCA.pedido, sinal: M.sinais.pedido }] : []),
  { rotulo: SELO_PRESENCA_A_REGISTRAR, marca: MARCA.presenca, sinal: M.sinais.presenca },
  { rotulo: M.pedidoParaRemarcar, sinal: M.sinais.remarcar },
  { rotulo: M.bloqueio, marca: MARCA.bloqueio },
  ...(MARCADOR_RETORNO_LIGADO ? [{ rotulo: M.retornoPrevisto, marca: MARCA.retornoPrevisto }] : []),
  { rotulo: M.aniversario, marca: MARCA.aniversario },
];

/** "Legenda" (título) com os mesmos rótulos, em texto, que os itens da grade mostram (US-405). */
export function LegendaDaAgenda() {
  return (
    <section aria-labelledby="titulo-legenda" data-guia="legenda-agenda" className="flex flex-wrap items-baseline gap-x-4 gap-y-2 text-sm text-suave">
      <h2 id="titulo-legenda" className="font-semibold text-texto">{M.legenda}</h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {ITENS.map((i) => (
          <li key={i.rotulo} className="flex items-center gap-2">
            {i.marca && <span aria-hidden="true" className={`inline-block h-4 w-5 rounded-sm ${i.marca}`} />}
            {i.sinal && <span aria-hidden="true" className={SINAL}>{i.sinal}</span>}
            <span>{i.rotulo}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
