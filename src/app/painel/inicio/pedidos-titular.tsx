import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import { formatarData } from '@/modules/pacientes/datas';
import type { PedidoDoTitularAberto } from '@/modules/pacientes/lgpd';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import type { PropsDoCartao } from './comum';

export function CartaoPedidosDoTitular({ dados: pedidos }: PropsDoCartao<PedidoDoTitularAberto[]>) {
  return (
    <Cartao id="pedidos-titular" titulo={MSG_INICIO_CARTOES.pedidosTitular} className="border-aviso!">
          <ul className="list-disc pl-5 text-sm">
            {pedidos.map((x) => (
              <li key={`${x.patientId}-${x.tipo}`}>
                <Link href={`/painel/pacientes/${x.patientId}/privacidade`} className="underline">
                  {x.tipo === 'exclusao' ? `Pedido de exclusão de ${x.nome}` : `Pedido de dados de ${x.nome}`}
                </Link>
                {` · prazo ${formatarData(x.prazo)}`}
              </li>
            ))}
          </ul>
        </Cartao>
  );
}
