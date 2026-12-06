import { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import { detectarTipo } from '@/lib/file-type';
import { paraJpegSemMetadados } from '@/lib/jpeg';
import { logger } from '@/lib/logger';
import { LIMITE_PAGINAS } from './constantes';
import type { SaidaDoPdf } from './preparar-pdf-thread';
import type { ArquivoPreparado } from './provedor';

/**
 * Plano 11 (A-D7 = (a), RN-110): o laudo inteiro, sem metadados, pronto para ir inline em base64. Só o worker importa
 * (pdf-lib e sharp fora do grafo do Next; guarda em guardas.test.ts). Nada aqui é gravado em disco (regra 9: o arquivo
 * só é LIDO, pelo caminho do exame); o resultado vive em memória até a chamada. RNF-101/A-03: o PDF é lido numa thread
 * com o heap e os fluxos descomprimidos limitados (preparar-pdf-thread.ts), e a imagem passa pelo tamanho antes de ser
 * decodificada — um arquivo pequeno não pode levar o worker compartilhado de 512 MB ao OOM.
 */
export const LADO_MAX_IMAGEM = 2576; // maior lado da alta resolução dos modelos 4.7+ (spec §5.4)
export const LIMITE_PEDIDO_BYTES = 32 * 1024 * 1024; // limite da API direta para o pedido inteiro (padrão; o provedor em uso manda, D4)
const MARGEM_DO_PEDIDO = 512 * 1024; // instruções, schema e o JSON em volta do base64
/**
 * RNF-101/A-03 (worker de 512 MB, compartilhado com as outras filas): teto do heap da thread que lê o PDF. Um PDF de
 * 20 MB bem-comportado usa poucos MB de heap (os fluxos ficam fora dele, em ArrayBuffers); a bomba (objeto enorme
 * comprimido) estoura aqui e vira arquivo_invalido, sem derrubar o processo.
 */
const HEAP_MAX_PDF_MB = 64;
const TEMPO_MAX_PDF_MS = 60_000;
/** Mesmo teto de pixels do resto do repositório (capa, logo, foto do diário, digitalizada). */
export const MAX_PIXELS_IMAGEM = 40_000_000;
/**
 * JPEG progressivo e PNG entrelaçado não são lidos em faixas: a imagem inteira (no JPEG, os coeficientes, 2 bytes por
 * amostra) fica na memória nativa do libvips, fora do alcance do heap. Teto do que essa leitura ocupa (largura ×
 * altura × canais × bytes por amostra): 48 MB = 8 M px num JPEG RGB progressivo, 16 M px num PNG RGB entrelaçado.
 * Medido no teste do RNF-101 (o pior caso, JPEG 4:4:4 e CMYK, fica abaixo dos 160 MB).
 */
export const MAX_BYTES_IMAGEM_ENTRELACADA = 48 * 1024 * 1024;
const BYTES_POR_AMOSTRA: Partial<Record<string, number>> = { uchar: 1, char: 1, ushort: 2, short: 2, uint: 4, int: 4, float: 4, double: 8 };

export class PreparoError extends Error {
  override name = 'PreparoError';
  constructor(readonly motivo: 'arquivo_invalido' | 'laudo_longo' | 'relatorio_longo' | 'pdf_com_senha') {
    super(`preparo do laudo: ${motivo}`);
  }
}

const cabeNoPedido = (bytes: number, limite: number) => Math.ceil(bytes / 3) * 4 + MARGEM_DO_PEDIDO <= limite;

/**
 * D4 (Plano 14A): o limite do pedido é do provedor em uso (32 MB na API direta, 20 MB no Bedrock — ≈ 14 MB de arquivo
 * preparado, R-116). Acima dele, `arquivo_invalido` aqui, ANTES do portão: nada sai e nada é marcado como saído.
 */
export async function prepararLaudo(conteudo: Buffer, o: { limitePedidoBytes?: number; maxPaginas?: number } = {}): Promise<ArquivoPreparado> {
  const limite = o.limitePedidoBytes ?? LIMITE_PEDIDO_BYTES;
  const tipo = conteudo.length ? detectarTipo(conteudo) : null;
  if (tipo?.ext === 'pdf') return prepararPdf(conteudo, limite, o.maxPaginas);
  if (tipo?.ext === 'jpg' || tipo?.ext === 'png') return prepararImagem(conteudo, limite);
  throw new PreparoError('arquivo_invalido');
}

/** Minor 6 da revisão final: o motivo técnico da recusa fica no log, só o nome do erro (regra 3: nada do laudo). */
function registrarRecusa(etapa: 'pdf' | 'thread' | 'imagem', erro: unknown): void {
  const nome = typeof erro === 'string' ? erro : erro instanceof Error ? ((erro as NodeJS.ErrnoException).code ?? erro.name) : 'erro';
  logger.warn({ etapa, erro: nome.slice(0, 60) }, 'laudo recusado no preparo para a IA');
}

async function prepararPdf(conteudo: Buffer, limite: number, maxPaginas?: number): Promise<ArquivoPreparado> {
  const saida = await lerPdfNaThread(conteudo, maxPaginas ?? LIMITE_PAGINAS);
  if ('motivo' in saida) {
    if (saida.erro) registrarRecusa('pdf', saida.erro);
    // Plano 21B: com limite de páginas próprio (o relatório da balança, 2), o motivo é o do relatório
    throw new PreparoError(saida.motivo === 'laudo_longo' && maxPaginas !== undefined ? 'relatorio_longo' : saida.motivo);
  }
  if (!cabeNoPedido(saida.bytes.length, limite)) throw new PreparoError('arquivo_invalido');
  return { tipo: 'pdf', base64: Buffer.from(saida.bytes.buffer, saida.bytes.byteOffset, saida.bytes.byteLength).toString('base64'), paginas: saida.paginas };
}

/**
 * Lê e regrava o PDF em preparar-pdf-thread.ts, com o heap limitado e um prazo. Estouro do heap
 * (ERR_WORKER_OUT_OF_MEMORY), erro, saída sem resposta ou prazo vencido → arquivo_invalido. `execArgv: []`: a thread
 * não herda o `--import tsx` do worker; o Node 24 carrega o .ts apagando os tipos.
 */
function lerPdfNaThread(conteudo: Buffer, limitePaginas: number): Promise<SaidaDoPdf> {
  return new Promise((resolve, reject) => {
    let respondeu = false;
    const invalido = (motivo: unknown) => {
      if (respondeu) return;
      respondeu = true;
      registrarRecusa('thread', motivo);
      reject(new PreparoError('arquivo_invalido'));
    };
    let thread: Worker;
    try {
      thread = new Worker(new URL('./preparar-pdf-thread.ts', import.meta.url), {
        workerData: { pdf: conteudo, limitePaginas }, // copiado para a thread (o Buffer pode ser do pool)
        execArgv: [],
        env: {}, // a thread não precisa do ambiente (credenciais) do worker
        resourceLimits: { maxOldGenerationSizeMb: HEAP_MAX_PDF_MB, maxYoungGenerationSizeMb: 16 },
        stdout: true,
        stderr: true, // nada da thread vai para o log: pode citar o conteúdo do laudo
      });
    } catch (e) {
      return invalido(e);
    }
    thread.stdout.resume(); // descartados, sem acumular
    thread.stderr.resume();
    const prazo = setTimeout(() => {
      invalido('prazo');
      void thread.terminate();
    }, TEMPO_MAX_PDF_MS);
    thread.once('message', (saida: SaidaDoPdf) => {
      clearTimeout(prazo);
      respondeu = true;
      resolve(saida);
      void thread.terminate();
    });
    thread.once('error', (e) => {
      clearTimeout(prazo);
      invalido(e); // ERR_WORKER_OUT_OF_MEMORY: o PDF pediu mais heap que o teto
    });
    thread.once('exit', () => {
      clearTimeout(prazo);
      invalido('saiu_sem_resposta'); // sem efeito se a resposta (ou o erro) já veio
    });
  });
}

async function prepararImagem(conteudo: Buffer, limite: number): Promise<ArquivoPreparado> {
  let jpeg: Buffer;
  try {
    const m = await sharp(conteudo, { failOn: 'error', limitInputPixels: MAX_PIXELS_IMAGEM }).metadata();
    if (!m.width || !m.height || m.width * m.height > MAX_PIXELS_IMAGEM) throw new PreparoError('arquivo_invalido');
    const bytesPorAmostra = m.format === 'jpeg' ? 2 : (BYTES_POR_AMOSTRA[m.depth ?? ''] ?? 8);
    const bytesDaLeituraInteira = m.width * m.height * (m.channels ?? 4) * bytesPorAmostra;
    if (m.isProgressive && bytesDaLeituraInteira > MAX_BYTES_IMAGEM_ENTRELACADA) throw new PreparoError('arquivo_invalido');
    // rotate() sem argumento = gira pela orientação EXIF; o JPEG novo sai sem nenhum metadado (src/lib/jpeg.ts)
    jpeg = await paraJpegSemMetadados(sharp(conteudo, { failOn: 'error', limitInputPixels: MAX_PIXELS_IMAGEM }).rotate(), LADO_MAX_IMAGEM);
  } catch (e) {
    if (!(e instanceof PreparoError)) registrarRecusa('imagem', e);
    throw new PreparoError('arquivo_invalido');
  }
  if (!cabeNoPedido(jpeg.length, limite)) throw new PreparoError('arquivo_invalido');
  return { tipo: 'imagem', base64: jpeg.toString('base64') };
}
