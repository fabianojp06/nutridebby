import Link from 'next/link';
import { Cartao } from '@/components/ui/cartao';
import { MSG_INICIO_OUTROS } from '@/modules/inicio/textos';

/**
 * Plano 28 (T10c, RN-585, SP-D55): o cartão "Mensagens" do Início. `dados` = só o número de conversas com mensagem do paciente
 * não lida (nunca nome nem texto de mensagem). Componente de `src/app/painel/inicio/` para o `MAPA_DE_CARTOES` (RN-583).
 */
export function CartaoMensagens({ dados: naoLidas }: { dados: number }) {
  const t = MSG_INICIO_OUTROS.mensagens;
  return (
    <Cartao id="mensagens" titulo={t.titulo}>
      <p>{t.contagem(naoLidas)}</p>
      <p>
        <Link href="/painel/mensagens" className="inline-flex min-h-11 items-center underline">
          {t.abrir}
        </Link>
      </p>
    </Cartao>
  );
}
