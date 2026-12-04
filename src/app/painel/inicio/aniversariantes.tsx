import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import { MSG_ANIVERSARIO } from '@/modules/agenda/constantes';
import type { PropsDoCartao } from './comum';

export function CartaoAniversariantes({ dados: aniversariantesHoje }: PropsDoCartao<number>) {
  return (
    <Cartao id="aniversariantes" titulo={MSG_ANIVERSARIO.inicio(aniversariantesHoje)}>
          <p><Link href="/painel/agenda/aniversariantes" className="inline-flex min-h-11 items-center underline">{MSG_ANIVERSARIO.abrir}</Link></p>
        </Cartao>
  );
}
