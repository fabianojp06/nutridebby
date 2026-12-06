import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import type { Consulta } from '@/modules/agenda/consultas';
import { formatarQuando } from '@/modules/agenda/fuso';
import { TITULOS_DAS_NOVIDADES } from '@/modules/agenda/inicio';
import { MSG_PRESENCA, textoTaxa } from '@/modules/agenda/presenca';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import type { DadosDaAgenda } from '@/modules/inicio/cartoes';
import type { PropsDoCartao } from './comum';

export function CartaoAgendaResumo({ dados: { indicadores, pendentes, novidades: nov }, fuso }: PropsDoCartao<DadosDaAgenda>) {
  const novidades = (Object.keys(TITULOS_DAS_NOVIDADES) as (keyof typeof TITULOS_DAS_NOVIDADES)[]).map((k): [string, Consulta[]] => [TITULOS_DAS_NOVIDADES[k], nov[k]]);
  return (
    <Cartao id="agenda-resumo" titulo={MSG_INICIO_CARTOES.agendaResumo}>
        <p>{`Consultas do mês: ${indicadores.consultasMes}`}</p>
        <p>{`Taxa de faltas do mês: ${textoTaxa(indicadores.taxaMes, indicadores.faltasMes, indicadores.iniciadasMes)}`}</p>
        <p>{`Mês anterior: ${textoTaxa(indicadores.taxaMesAnterior)}`}</p>
        {pendentes > 0 && <p><Link href="/painel/agenda/pendencias" className="underline">{MSG_PRESENCA.pendencias(pendentes)}</Link></p>}
        {novidades.map(([titulo, lista]) =>
          lista.length ? (
            <div key={titulo} className="mt-2">
              <h3 className="font-medium">{titulo}</h3>
              <ul className="list-disc pl-5 text-sm">
                {lista.map((c) => <li key={c.id}><Link href={`/painel/agenda/consultas/${c.id}`} className="underline">{`${c.paciente} — ${formatarQuando(c.inicio, fuso)}`}</Link></li>)}
              </ul>
            </div>
          ) : null,
        )}
      </Cartao>
  );
}
