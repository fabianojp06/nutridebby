import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { requireApiNutri } from '@/lib/tenant-session';
import { arquivoParaBaixar } from '@/modules/assinatura/exportacao-completa';

export const dynamic = 'force-dynamic';

const naoEncontrado = () => new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });

/**
 * E2-06: o download de um arquivo da exportação completa do consultório. Só a sessão `nutri` (com o DPA pendente, como a
 * página; em "só exportar" a sessão deixa passar esta rota). O `exportar` vai ao audit_log antes do envio; qualquer outro
 * caso (id inválido, pedido de outro consultório, não pronto ou vencido, nome fora da lista, ZIP de paciente anonimizado)
 * é 404, sem auditoria.
 */
export async function GET(req: Request, { params }: RouteContext<'/api/painel/exportacao-completa/[id]/[arquivo]'>) {
  const auth = await requireApiNutri(req, { permitirDpaPendente: true });
  if (!auth.ok) return auth.response;
  const { id, arquivo } = await params;
  const alvo = await arquivoParaBaixar(auth.ctx, id, arquivo);
  if (!alvo) return naoEncontrado();
  return new Response(Readable.toWeb(createReadStream(alvo.caminho)) as ReadableStream, {
    headers: {
      'content-type': alvo.tipo,
      'content-length': String(alvo.bytes),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'content-disposition': `attachment; filename="${alvo.nome}"`,
      'referrer-policy': 'no-referrer',
    },
  });
}
