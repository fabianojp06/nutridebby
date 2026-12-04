import { Cartao } from '@/components/ui/cartao';
import type { MetricasSucesso } from '@/modules/plataforma/metricas-sucesso';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import type { PropsDoCartao } from './comum';

export function CartaoAppSemana({ dados: cs02 }: PropsDoCartao<MetricasSucesso['cs02']>) {
  const maxBarra = Math.max(1, ...cs02.porDia.map((d) => d.n));
  return (
    <Cartao id="app-semana" titulo={MSG_INICIO_CARTOES.appSemana}>
        <p>{`${cs02.abriram} de ${cs02.comConta} pacientes abriram o app nos últimos 7 dias`}</p>
        <div aria-hidden="true" className="mt-3 flex h-20 items-end gap-1">
          {cs02.porDia.map((d) => (
            <span key={d.dia} className="flex-1 rounded-t bg-marca" style={{ height: `${Math.max(4, (d.n / maxBarra) * 100)}%` }} />
          ))}
        </div>
      </Cartao>
  );
}
