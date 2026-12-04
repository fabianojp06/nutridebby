import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import { MSG_SOLICITACOES } from '@/modules/agenda/constantes';
import type { PropsDoCartao } from './comum';

export function CartaoSolicitacoes({ dados: solicitacoes }: PropsDoCartao<number>) {
  return (
    <Cartao id="solicitacoes" titulo={MSG_SOLICITACOES.aba(solicitacoes)} className="border-aviso!">
          <p><Link href="/painel/agenda/solicitacoes" className="inline-flex min-h-11 items-center underline">Responder em Solicitações</Link></p>
        </Cartao>
  );
}
