import { Cartao } from '@/components/ui/cartao';
import { formatarDecimal } from '@/lib/numero';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import { DIAS_CS01, type MetricasSucesso } from '@/modules/plataforma/metricas-sucesso';
import { pct, type PropsDoCartao } from './comum';

export function CartaoCriterios({ dados: cs }: PropsDoCartao<Pick<MetricasSucesso, 'cs01' | 'cs03'>>) {
  return (
    <Cartao id="criterios" titulo={MSG_INICIO_CARTOES.criterios}>
        <ul className="space-y-1">
          <li>{`Atendimentos registrados: ${cs.cs01.comAtendimento} de ${cs.cs01.realizadas} consultas realizadas (${pct(cs.cs01.comAtendimento, cs.cs01.realizadas)})`}</li>
          {cs.cs01.desde && <li>{`Dias desde o início: ${Math.min(cs.cs01.dias, DIAS_CS01)} de ${DIAS_CS01}`}</li>}
          {cs.cs03.base !== null && <li>{`Taxa de faltas antes do sistema: ${formatarDecimal(cs.cs03.base, 1)}%`}</li>}
        </ul>
      </Cartao>
  );
}
