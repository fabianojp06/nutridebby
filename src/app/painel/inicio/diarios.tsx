import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import { plural, type PropsDoCartao } from './comum';

export function CartaoDiarios({ dados: naoVistos }: PropsDoCartao<number>) {
  return (
    <Cartao id="diarios" titulo={MSG_INICIO_CARTOES.diarios} className="border-transparent! bg-[#f3b660]! text-[#2c1c05]! [--nd-foco:#2c1c05]">
        <p className="font-titulo text-4xl font-extrabold">{plural(naoVistos, 'registro novo', 'registros novos')}</p>
        <Link href="/painel/diarios" className="underline">Abrir Diários</Link>
      </Cartao>
  );
}
