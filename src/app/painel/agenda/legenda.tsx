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

type Sinal = 'pedido' | 'presenca' | 'remarcar';
const DESENHO: Record<Sinal, string> = {
  pedido: 'M4 4a2 2 0 1 1 3 1.7c-.7.4-1 .8-1 1.6M6 9.9v.1', // ?
  presenca: 'M6 1.8v5.2M6 9.9v.1', // !
  remarcar: 'M10 6a4 4 0 1 1-1.2-2.8M10 1.5v2.3H7.7', // seta em volta
};

/** O sinal curto do que pede ação. Em SVG, não em texto: um caractere só fica em "incomplete" no contraste do axe. */
export function SinalCurto({ sinal }: { sinal: Sinal }) {
  return (
    <span aria-hidden="true" data-sinal={sinal} className={`${SINAL} inline-flex h-4 items-center align-text-bottom`}>
      <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={DESENHO[sinal]} /></svg>
    </span>
  );
}

const ITENS: { rotulo: string; marca?: string; sinal?: Sinal }[] = [
  { rotulo: ROTULO_TIPO_CONSULTA.primeira, marca: MARCA.primeira },
  { rotulo: ROTULO_TIPO_CONSULTA.retorno, marca: MARCA.retorno },
  ...(PEDIDOS_NA_AGENDA ? [{ rotulo: M.pedidoAResponder, marca: MARCA.pedido, sinal: 'pedido' as const }] : []),
  { rotulo: SELO_PRESENCA_A_REGISTRAR, marca: MARCA.presenca, sinal: 'presenca' as const },
  { rotulo: M.pedidoParaRemarcar, sinal: 'remarcar' as const },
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
            {i.sinal && <SinalCurto sinal={i.sinal} />}
            <span>{i.rotulo}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
