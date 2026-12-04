import { Cartao } from '@/components/ui/cartao';
import { MSG_INICIO_CARTOES } from '@/modules/inicio/textos';
import type { PropsDoCartao } from './comum';

export function CartaoDocumentosAguardando({ dados: documentosAguardando }: PropsDoCartao<number>) {
  return (
    <Cartao id="documentos-aguardando" titulo={MSG_INICIO_CARTOES.documentosAguardando} data-guia="documentos-aguardando">
          <p>{documentosAguardando === 1 ? '1 documento aguardando assinatura' : `${documentosAguardando} documentos aguardando assinatura`}</p>
          <p className="text-sm text-suave">{'Abra o prontuário do paciente, aba "Documentos", para assinar e enviar.'}</p>
        </Cartao>
  );
}
