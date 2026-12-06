import { CorpoGrandeError, CorpoLentoError, lerCorpoLimitado } from '@/lib/corpo';
import { mesmaOrigem } from '@/lib/mesma-origem';
import { requireApiNutri } from '@/lib/tenant-session';
import { MSG_ANTROPO } from '@/modules/pacientes/antropometria-constantes';
import {
  ARQUIVO_ENTRADA_MAX_BYTES,
  AvaliacaoArquivoError,
  AvaliacaoNaoEncontradaError,
  conversoesDaAvaliacao,
  ESPERA_DA_CONVERSAO_MS,
  incluirArquivoDaAvaliacao,
  type TipoDaLinha,
} from '@/modules/pacientes/avaliacao-arquivos';
import { idValido, PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { CotaEsgotadaError, MSG_COTA_ESGOTADA, TipoNaoPermitidoError } from '@/modules/plataforma/armazenamento';

export const dynamic = 'force-dynamic';

// O multipart leva, além do arquivo, o tipo, a posição, a concordância e as fronteiras (RN-347: 15 MB + 64 KB)
const LIMITE_CORPO = ARQUIVO_ENTRADA_MAX_BYTES + 64 * 1024;
const resposta = (status: number, corpo: unknown) => Response.json(corpo, { status, headers: { 'cache-control': 'no-store' } });
const NAO_ENCONTRADA = { erros: { geral: MSG_ANTROPO.arquivos.naoEncontrada } };
const GRANDE = { erros: { arquivo: MSG_ANTROPO.passaDe15Mb } };
const SUCESSO: Record<TipoDaLinha, string> = { foto: MSG_ANTROPO.fotoIncluida, anexo: MSG_ANTROPO.anexoIncluido, laudo_equipamento: MSG_ANTROPO.laudoAnexado };
const DE_TIPO: readonly string[] = [MSG_ANTROPO.fotoTipo, MSG_ANTROPO.anexoTipo, MSG_ANTROPO.imagemIlegivel];

/**
 * US-338 (RN-347, RNF-335): multipart (`arquivo`, `tipo` = foto | anexo | laudo_equipamento, `posicao`, `concordou`). A regra
 * é a de `incluirArquivoDaAvaliacao`; aqui, o transporte: origem antes da sessão, 413 pelo `content-length` antes de ler, no
 * máximo 2 conversões por processo (as outras esperam até 10 s e recebem 503), leitura limitada a 15 MB + 64 KB e sem cópia
 * extra do corpo. 200 · 400 · 401 · 403 · 404 · 408 · 409 (bloqueado) · 413 · 415 · 503 · 507 (cota). O nome do arquivo
 * enviado não é lido. Fora do proxy.ts, que não bufferiza /api.
 */
export async function POST(req: Request, { params }: RouteContext<'/api/painel/pacientes/[id]/avaliacoes/[avaliacaoId]/arquivos'>) {
  if (!mesmaOrigem(req)) return resposta(403, { erros: { geral: 'Acesso negado' } });
  const acesso = await requireApiNutri(req);
  if (!acesso.ok) return acesso.response;
  const { id, avaliacaoId } = await params;
  if (!idValido(id) || !idValido(avaliacaoId)) return resposta(404, NAO_ENCONTRADA); // fora do formato não chega ao banco
  if (Number(req.headers.get('content-length') ?? 0) > LIMITE_CORPO) return resposta(413, GRANDE);

  const sair = await conversoesDaAvaliacao.entrar(ESPERA_DA_CONVERSAO_MS);
  if (!sair) return resposta(503, { erros: { geral: MSG_ANTROPO.arquivos.muitosEnvios } });
  try {
    let form: FormData;
    try {
      const corpo = await lerCorpoLimitado(req, LIMITE_CORPO, { prazoMs: 60_000 });
      // sem cópia: a visão aponta para o mesmo buffer do corpo
      form = await new Response(new Uint8Array(corpo.buffer as ArrayBuffer, corpo.byteOffset, corpo.length), { headers: { 'content-type': req.headers.get('content-type') ?? '' } }).formData();
    } catch (e) {
      if (e instanceof CorpoGrandeError) return resposta(413, GRANDE);
      if (e instanceof CorpoLentoError) return resposta(408, { erros: { geral: 'O envio demorou demais. Tente de novo.' } });
      return resposta(400, { erros: { geral: MSG_ANTROPO.formulario } });
    }
    const arquivo = form.get('arquivo');
    const conteudo = arquivo instanceof Blob ? Buffer.from(await arquivo.arrayBuffer()) : Buffer.alloc(0);
    const tipo = form.get('tipo');
    try {
      const { id: arquivoId } = await incluirArquivoDaAvaliacao(acesso.ctx, id, avaliacaoId, {
        tipo: (typeof tipo === 'string' ? tipo : '') as TipoDaLinha,
        posicao: form.get('posicao'),
        concordou: form.get('concordou'),
        conteudo,
      });
      return resposta(200, { ok: true, id: arquivoId, mensagem: SUCESSO[tipo as TipoDaLinha] });
    } catch (e) {
      if (e instanceof AvaliacaoArquivoError) {
        const status = e.erros.arquivo === MSG_ANTROPO.passaDe15Mb ? 413 : e.erros.arquivo && DE_TIPO.includes(e.erros.arquivo) ? 415 : 400;
        return resposta(status, { erros: e.erros });
      }
      if (e instanceof TipoNaoPermitidoError) return resposta(415, { erros: { arquivo: MSG_ANTROPO.anexoTipo } });
      if (e instanceof PacienteNaoEncontradoError || e instanceof AvaliacaoNaoEncontradaError) return resposta(404, NAO_ENCONTRADA);
      if (e instanceof PacienteBloqueadoError) return resposta(409, { erros: { geral: e.message } });
      if (e instanceof CotaEsgotadaError) return resposta(507, { erros: { arquivo: MSG_COTA_ESGOTADA } });
      throw e;
    }
  } finally {
    sair();
  }
}
