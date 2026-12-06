import { Cartao } from '@/components/ui/cartao';
import type { ResumoDoDia } from '@/modules/agenda/inicio';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import { plural, type PropsDoCartao } from './comum';

export function CartaoHoje({ dados: hoje }: PropsDoCartao<ResumoDoDia['hoje']>) {
  return (
    <Cartao id="hoje" titulo={MSG_INICIO_CARTOES.hoje}>
        <p className="font-titulo text-4xl font-extrabold">{plural(hoje.total, 'consulta', 'consultas')}</p>
        <p className="text-suave">{`${plural(hoje.confirmadas, 'confirmada', 'confirmadas')} · ${plural(hoje.pedidosRemarcacao, 'pedido de remarcação', 'pedidos de remarcação')}`}</p>
      </Cartao>
  );
}
