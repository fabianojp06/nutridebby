import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import { MSG_OPINIOES } from '@/modules/site/constantes';

/**
 * Plano 28 (T8, RN-584, SP-D77): o cartão "Opiniões novas" do Início. `dados` = o número de opiniões `nova` (o `ler` do registro
 * devolve `null` com zero, e o cartão nem monta). Aparece com o pedido de opinião ligado ou não: a opinião nova pode ter
 * chegado antes de a chave ser desligada. Componente de `src/app/painel/inicio/` para o `MAPA_DE_CARTOES` (RN-583).
 */
export function CartaoOpinioesNovas({ dados: novas }: { dados: number }) {
  return (
    <Cartao id="opinioes-novas" titulo={MSG_OPINIOES.inicio.titulo}>
      <p>{MSG_OPINIOES.inicio.contagem(novas)}</p>
      <p>
        <Link href="/painel/site/opinioes" className="inline-flex min-h-11 items-center underline">
          {MSG_OPINIOES.inicio.ver}
        </Link>
      </p>
    </Cartao>
  );
}
