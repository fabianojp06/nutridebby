import { readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { contents } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { CotaEsgotadaError, motivoDoErro, resolverCaminho } from '@/modules/plataforma/armazenamento';
import { COR_PADRAO } from '@/modules/plataforma/marca-constantes';
import { buscarTenant, tenantIsActive } from '@/modules/plataforma/tenant-status';
import { trocarPdf } from './arquivos';
import { PDF_MAX_BYTES } from './constantes';
import { ArquivoJaPresenteError, ConteudoNaoEncontradoError } from './erros';
import { modeloPorId } from './lamina-modelos';
import { renderizarLamina } from './lamina-pdf';
import type { DadosDoJobLamina, ResultadoDoJobLamina } from './lamina-pedido';
import { validarLamina } from './lamina-validacao';

/**
 * Lâminas com a marca (PD-136, fase 1): o worker desenha a folha A4 e a anexa à orientação como o PDF dela, pelo
 * `trocarPdf` (regra 9: `salvarArquivo` com o ponteiro gravado na mesma transação; tipo `orientacao_pdf`, ≤ 10 MB). Só o
 * worker importa este arquivo (@react-pdf fora do grafo do Next). O resultado do job (`output`) leva só o estado; o log, só
 * ids e o código do erro — nunca o texto da lâmina (regra 3).
 *
 * Desfechos: `pronto`; `nao_coube` (nem com a letra mínima: a tela pede para encurtar); `cota` (sem espaço); `ignorado`
 * (consultório suspenso, conteúdo apagado ou que já ganhou um PDF da nutricionista, que não é trocado); `falhou` (payload
 * inválido, PDF acima de 10 MB ou erro na última tentativa). Outro erro relança: o pg-boss tenta de novo.
 */
export type DepsJobLamina = { db: Db; dataDir: string; ultimaTentativa: boolean; renderizar?: typeof renderizarLamina };

export async function gerarLamina(data: DadosDoJobLamina, deps: DepsJobLamina): Promise<ResultadoDoJobLamina> {
  const { db } = deps;
  const ctx: TenantContext = { tenantId: data.tenantId, role: 'worker' };
  if (!(await tenantIsActive(db, data.tenantId))) return { estado: 'ignorado' };
  // defesa: o payload vem do banco do pg-boss; passa pela mesma validação do pedido
  const modelo = modeloPorId(data.lamina?.modelo);
  const blocos = Object.fromEntries((Array.isArray(data.lamina?.blocos) ? data.lamina.blocos : []).map((b) => [b.id, b.valor]));
  const v = modelo ? validarLamina(modelo, { blocos }) : null;
  if (!v?.ok) return { estado: 'falhou' };
  const [c] = await withTenant(ctx, (tx) => tx.select({ tipo: contents.tipo, pdfPath: contents.pdfPath }).from(contents).where(eq(contents.id, data.contentId)), db);
  if (!c || c.tipo !== 'orientacao' || c.pdfPath) return { estado: 'ignorado' };
  const tenant = await buscarTenant(db, data.tenantId);
  if (!tenant) return { estado: 'ignorado' };
  try {
    const logo = tenant.logoPath ? await readFile(resolverCaminho(deps.dataDir, tenant.logoPath)).catch(() => null) : null;
    const r = await (deps.renderizar ?? renderizarLamina)({
      lamina: v.lamina,
      marca: { nome: tenant.nomeExibicao, nutricionista: tenant.nomeProfissional ?? null, crn: tenant.crn, cor: tenant.corPrimaria ?? COR_PADRAO, logo },
    });
    if (!r) return { estado: 'nao_coube' };
    if (r.pdf.length > PDF_MAX_BYTES) return { estado: 'falhou' };
    await trocarPdf(ctx, data.contentId, r.pdf, { db, dataDir: deps.dataDir, soSemArquivo: true });
    return { estado: 'pronto' };
  } catch (e) {
    if (e instanceof ConteudoNaoEncontradoError || e instanceof ArquivoJaPresenteError) return { estado: 'ignorado' };
    if (e instanceof CotaEsgotadaError) return { estado: 'cota' };
    if (deps.ultimaTentativa) {
      logger.warn({ tenantId: data.tenantId, contentId: data.contentId, motivo: motivoDoErro(e) }, 'lâmina com a marca não gerada');
      return { estado: 'falhou' };
    }
    throw e; // pg-boss tenta de novo
  }
}
