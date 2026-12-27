import Link from 'next/link';
import { Carregando } from '@/components/ui/carregando';
import { MSG_LAMINA, type IdDoModelo } from '@/modules/conteudo/lamina-modelos';
import type { EstadoDaLamina } from '@/modules/conteudo/lamina-pedido';
import { AtualizarLamina } from './atualizar-lamina';

const RECUSA: Partial<Record<EstadoDaLamina, string>> = { nao_coube: MSG_LAMINA.naoCoube, cota: MSG_LAMINA.cota, falhou: MSG_LAMINA.falhou };

/**
 * O aviso da lâmina na página do conteúdo (puro: testado com renderToStaticMarkup). "Gerando…" com a atualização automática;
 * não coube, cota ou falhou: a mensagem e o caminho de volta ao modelo (o rascunho ficou sem PDF — gere de novo ou exclua);
 * `pronta` (vindo da tela da lâmina) com o PDF: o aviso de conferir e publicar.
 */
export function AvisoDaLamina({ contentId, estado, modelo, pronta }: { contentId: string; estado: EstadoDaLamina; modelo: IdDoModelo | null; pronta: boolean }) {
  if (estado === 'gerando')
    return (
      <p role="status" className="inline-flex items-center gap-2 text-suave">
        <Carregando />
        {MSG_LAMINA.gerando}
        <AtualizarLamina contentId={contentId} />
      </p>
    );
  const recusa = RECUSA[estado];
  if (recusa)
    return (
      <div className="space-y-1">
        <p role="alert" className="text-erro">{`${MSG_LAMINA.rascunhoSemPdf} ${recusa}`}</p>
        {modelo ? (
          <Link href={`/painel/conteudos/laminas/${modelo}`} className="inline-flex min-h-11 items-center text-link underline">
            {MSG_LAMINA.voltarAoModelo}
          </Link>
        ) : null}
      </div>
    );
  return estado === 'pronto' && pronta ? <p role="status">{MSG_LAMINA.pronta}</p> : null;
}
