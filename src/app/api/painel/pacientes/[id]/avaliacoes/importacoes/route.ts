import { getEnv } from '@/env';
import { CorpoGrandeError, CorpoLentoError, lerCorpoLimitado } from '@/lib/corpo';
import { mesmaOrigem } from '@/lib/mesma-origem';
import { requireApiNutri } from '@/lib/tenant-session';
import { MSG_IA } from '@/modules/ia/constantes';
import { leituraBiaLiberada } from '@/modules/ia/bioimpedancia/liberacao';
import { importarRelatorio } from '@/modules/ia/bioimpedancia/pedido';
import { configIA } from '@/modules/ia/modo';
import { PedidoIaError } from '@/modules/ia/tarefas';
import { TEXTO_FORA_DO_PLANO_API } from '@/modules/planos/catalogo';
import { podeUsar, RecursoForaDoPlano } from '@/modules/planos/recursos';
import { MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import { ARQUIVO_ENTRADA_MAX_BYTES, AvaliacaoArquivoError, conversoesDaAvaliacao, converterRelatorioDaBalanca, ESPERA_DA_CONVERSAO_MS } from '@/modules/pacientes/avaliacao-arquivos';
import { idValido, PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { CotaEsgotadaError, MSG_COTA_ESGOTADA, TipoNaoPermitidoError } from '@/modules/plataforma/armazenamento';

export const dynamic = 'force-dynamic';

const LIMITE_CORPO = ARQUIVO_ENTRADA_MAX_BYTES + 64 * 1024;
const resposta = (status: number, corpo: unknown) => Response.json(corpo, { status, headers: { 'cache-control': 'no-store' } });
const erro = (status: number, mensagem: string) => resposta(status, { erros: { geral: mensagem } });
const NAO_ENCONTRADA = 'Paciente não encontrado';

/**
 * Plano 21B (T6, US-640, RN-641 a RN-643, I-2): o upload do relatório da balança — multipart `arquivo`. O transporte é o da
 * rota de arquivos da avaliação: origem antes da sessão, 413 pelo `content-length` e pela leitura limitada (15 MB + 64 KB),
 * semáforo de 2 conversões com espera de 10 s (503), e a CONVERSÃO do JPEG/PNG aqui, na vaga do semáforo (a rota fica fora da
 * guarda de grafo da RN-351; `pedido.ts` não). A regra é a de `importarRelatorio`. 200 · 400 · 401 · 403 · 404 · 409 · 413 ·
 * 415 · 429 · 503 · 507. O nome do arquivo enviado não é lido nem gravado (RN-643). Nada do relatório em log.
 */
export async function POST(req: Request, { params }: RouteContext<'/api/painel/pacientes/[id]/avaliacoes/importacoes'>) {
  if (!mesmaOrigem(req)) return resposta(403, { erros: { geral: 'Acesso negado' } });
  const acesso = await requireApiNutri(req);
  if (!acesso.ok) return acesso.response;
  // Planos e Cobrança (E1-03): fora do plano, 403 antes de ler o corpo
  if (!podeUsar(acesso.tenant, 'ia_leitura_laudos')) return resposta(403, { erro: TEXTO_FORA_DO_PLANO_API });
  // função desligada: nada de ler o corpo nem converter (o mesmo 409 "indisponível" do `importarRelatorio`)
  if (!leituraBiaLiberada()) return erro(409, MSG_IA.indisponivel);
  const { id } = await params;
  if (!idValido(id)) return erro(404, NAO_ENCONTRADA);
  if (Number(req.headers.get('content-length') ?? 0) > LIMITE_CORPO) return erro(413, MSG_LEITURA_BIA.entradaGrande);

  const sair = await conversoesDaAvaliacao.entrar(ESPERA_DA_CONVERSAO_MS);
  if (!sair) return erro(503, MSG_LEITURA_BIA.muitosEnvios);
  try {
    let form: FormData;
    try {
      const corpo = await lerCorpoLimitado(req, LIMITE_CORPO, { prazoMs: 60_000 });
      form = await new Response(new Uint8Array(corpo.buffer as ArrayBuffer, corpo.byteOffset, corpo.length), { headers: { 'content-type': req.headers.get('content-type') ?? '' } }).formData();
    } catch (e) {
      if (e instanceof CorpoGrandeError) return erro(413, MSG_LEITURA_BIA.entradaGrande);
      if (e instanceof CorpoLentoError) return erro(408, 'O envio demorou demais. Tente de novo.');
      return erro(400, MSG_LEITURA_BIA.semArquivo);
    }
    const arquivo = form.get('arquivo');
    const bruto = arquivo instanceof Blob ? Buffer.from(await arquivo.arrayBuffer()) : Buffer.alloc(0);
    if (!bruto.length) return erro(400, MSG_LEITURA_BIA.semArquivo);
    if (bruto.length > ARQUIVO_ENTRADA_MAX_BYTES) return erro(413, MSG_LEITURA_BIA.entradaGrande);
    try {
      const convertido = await converterRelatorioDaBalanca(bruto);
      const r = await importarRelatorio(acesso.ctx, acesso.tenant, id, { conteudo: convertido.conteudo, formato: convertido.formato }, { ia: configIA(getEnv()) });
      return resposta(200, { ok: true, tarefaId: r.tarefaId });
    } catch (e) {
      if (e instanceof AvaliacaoArquivoError || e instanceof TipoNaoPermitidoError) return erro(415, MSG_LEITURA_BIA.tipoInvalido);
      if (e instanceof PedidoIaError) {
        const m = e.mensagem;
        if (m === MSG_LEITURA_BIA.tipoInvalido) return erro(415, m);
        if (m === MSG_LEITURA_BIA.grandeDemais) return erro(413, m);
        if (m === MSG_IA.muitosPedidos || m === MSG_IA.cotaAcabou) return erro(429, m);
        return erro(409, m); // já pendente, menor de idade, sem autorização, IA indisponível, aditivo
      }
      if (e instanceof RecursoForaDoPlano) return resposta(403, { erro: TEXTO_FORA_DO_PLANO_API }); // o plano mudou depois da cópia da sessão
      if (e instanceof PacienteNaoEncontradoError) return erro(404, NAO_ENCONTRADA);
      if (e instanceof PacienteBloqueadoError) return erro(409, e.message);
      if (e instanceof CotaEsgotadaError) return erro(507, MSG_COTA_ESGOTADA);
      throw e;
    }
  } finally {
    sair();
  }
}
