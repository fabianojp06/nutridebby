import { readFile } from 'node:fs/promises';
import { and, eq, lt, sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { anamnesisTemplates, formulariosImpressao, storedFiles } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { apagarArquivo, CotaEsgotadaError, motivoDoErro, resolverCaminho, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { COR_PADRAO } from '@/modules/plataforma/marca-constantes';
import { listarTenantsParaVarredura, tenantIsActive } from '@/modules/plataforma/tenant-status';
import { ARQUIVADO_MAX_MS, ORFAO_MAX_MS, PENDENTE_MAX_MS } from './constantes';
import { folhaDeAvaliacao } from './folha-avaliacao';
import { renderizarFormulario, type EntradaDoPdf } from './formulario-pdf';
import { chaveAtual, marcaNaTransacao, modeloDoFormulario, nomeDoFormulario } from './formularios';

/**
 * Plano 29 (RN-623, RN-627, TN-D40): geração, expiração e limpeza do PDF do formulário em branco. Só o worker importa este
 * arquivo (@react-pdf/renderer fora do grafo do Next; guarda em exportacao.test.ts, RN-639). O log leva só ids, contagens e
 * códigos — nunca o nome do modelo, as perguntas nem a mensagem de um erro (regra 3).
 */
export type DadosJobFormulario = { tenantId: string; formularioId: string };
export type DepsJobFormulario = { db: Db; dataDir: string; ultimaTentativa: boolean; renderizar?: (e: EntradaDoPdf) => Promise<Buffer> };

/** O pedido mudou (outra chave, outra situação) entre a primeira leitura e o `registrar`: nada é gravado. */
class PedidoMudouError extends Error {}

const ctxDoWorker = (tenantId: string): TenantContext => ({ tenantId, role: 'worker' });
const nomeDoErro = (err: unknown) => (err instanceof Error ? err.name : 'erro');

/**
 * Apaga o `formulario_pdf` se nenhuma linha de `formularios_impressao` aponta para ele (conferido na transação do
 * `apagarArquivo`; a FK `NO ACTION` é a última defesa). Sempre fora de outra transação: `apagarArquivo` abre o próprio
 * `withTenant` (TN-D40). Falha só no log: a rede `limparFormulariosOrfaos` apaga depois.
 */
async function apagarSeSolto(ctx: TenantContext, caminho: string, deps: { db: Db; dataDir: string }): Promise<boolean> {
  try {
    return await apagarArquivo(ctx, { caminho }, {
      db: deps.db,
      dataDir: deps.dataDir,
      naMesmaTransacao: async (tx) =>
        (await tx.select({ id: formulariosImpressao.id }).from(formulariosImpressao).where(eq(formulariosImpressao.pdfPath, caminho)).limit(1)).length === 0,
    });
  } catch (err) {
    logger.warn({ tenantId: ctx.tenantId, motivo: motivoDoErro(err), erro: nomeDoErro(err) }, 'PDF de formulário anterior não apagado (fica para a limpeza)');
    return false;
  }
}

/**
 * RN-623 (TN-D40), nesta ordem: (1) numa transação curta, a linha (só `pendente`), o modelo (usável) e a marca — modelo que
 * deixou de ser usável → `falhou`; chave diferente da do pedido (o modelo ou a marca mudaram) → sai, o pedido novo gera;
 * (2) renderiza fora da transação; (3) `salvarArquivo` com `substitui` = o ponteiro lido (a cota confere pela diferença) e o
 * `registrar` que trava a linha, confere a chave e o `pendente`, guarda o `pdf_path` lido SOB A TRAVA e grava só o ponteiro
 * novo; (4) depois do commit, o anterior lido sob a trava sai por `apagarArquivo` com a conferência — e o da primeira leitura
 * também, se for outro (o ponteiro trocou no meio: o arquivo do meio não espera a rede de 1 h). Nunca `apagarArquivo`
 * dentro do `registrar`: a segunda conexão esperaria a trava da primeira (FK e cota) e a primeira esperaria a segunda no JS —
 * um impasse que o PostgreSQL não detecta. Cota esgotada → `sem_cota`; outro erro na última tentativa → `falhou`.
 */
export async function gerarFormularioPdf(d: DadosJobFormulario, deps: DepsJobFormulario): Promise<'pronto' | 'ignorado' | 'falhou' | 'sem_cota'> {
  const { db } = deps;
  const ctx = ctxDoWorker(d.tenantId);
  const marcar = (status: 'falhou' | 'sem_cota', chave?: string) =>
    withTenant(
      ctx,
      (tx) =>
        tx
          .update(formulariosImpressao)
          .set({ status, updatedAt: new Date() })
          .where(and(eq(formulariosImpressao.id, d.formularioId), eq(formulariosImpressao.status, 'pendente'), chave === undefined ? undefined : eq(formulariosImpressao.chave, chave))),
      db,
    );
  if (!(await tenantIsActive(db, d.tenantId))) {
    await marcar('falhou');
    return 'ignorado';
  }
  const lido = await withTenant(
    ctx,
    async (tx) => {
      const [l] = await tx
        .select({ tipo: formulariosImpressao.tipo, modeloId: formulariosImpressao.modeloId, chave: formulariosImpressao.chave, status: formulariosImpressao.status, pdfPath: formulariosImpressao.pdfPath })
        .from(formulariosImpressao)
        .where(eq(formulariosImpressao.id, d.formularioId));
      if (!l || l.status !== 'pendente') return null;
      const alvo = await modeloDoFormulario(tx, l.tipo, l.modeloId);
      if (!alvo) return { l, alvo: null } as const;
      const marca = await marcaNaTransacao(tx, d.tenantId);
      return { l, alvo, marca, chave: chaveAtual(alvo.modelo, marca) } as const;
    },
    db,
  );
  if (!lido) return 'ignorado';
  const { l } = lido;
  if (!lido.alvo) {
    await marcar('falhou', l.chave);
    return 'falhou';
  }
  if (lido.chave !== l.chave) return 'ignorado';
  try {
    const { alvo, marca } = lido;
    const logo = marca.logoPath ? await readFile(resolverCaminho(deps.dataDir, marca.logoPath)).catch(() => null) : null;
    const pdf = await (deps.renderizar ?? renderizarFormulario)({
      // sem nome profissional, "Nutricionista: ________": nunca o nome do consultório (Res. CFN 594/2017, art. 8º, I; revisão de normas da T6)
      marca: { nome: marca.nomeExibicao, nutricionista: marca.nomeProfissional || null, crn: marca.crn, logo, cor: marca.corPrimaria ?? COR_PADRAO },
      titulo: nomeDoFormulario(l.tipo, alvo.modelo?.nome ?? null),
      conteudo: alvo.modelo ? { tipo: 'perguntas', perguntas: alvo.modelo.schema.perguntas } : { tipo: 'folha', folha: folhaDeAvaliacao() },
    });
    let anterior: string | null = null;
    await salvarArquivo(
      ctx,
      {
        tipo: 'formulario_pdf',
        conteudo: pdf,
        permitidos: ['pdf'],
        substitui: l.pdfPath ?? undefined,
        // a linha-dona é travada aqui, depois da reserva do tenant (o inverso de armazenamento.ts: dono → tenant): vale só
        // porque nenhum caminho trava formularios_impressao e depois tenants em modo conflitante; quem criar um, trave a
        // linha no antesDaReserva (revisor-rls, T6)
        registrar: async (tx, a) => {
          const [atual] = await tx
            .select({ chave: formulariosImpressao.chave, status: formulariosImpressao.status, pdfPath: formulariosImpressao.pdfPath })
            .from(formulariosImpressao)
            .where(eq(formulariosImpressao.id, d.formularioId))
            .for('update');
          if (!atual || atual.status !== 'pendente' || atual.chave !== l.chave) throw new PedidoMudouError();
          anterior = atual.pdfPath;
          const agora = new Date();
          await tx.update(formulariosImpressao).set({ pdfPath: a.caminho, status: 'pronto', geradoEm: agora, updatedAt: agora }).where(eq(formulariosImpressao.id, d.formularioId));
        },
      },
      { db, dataDir: deps.dataDir },
    );
    for (const caminho of new Set([anterior, l.pdfPath])) if (caminho) await apagarSeSolto(ctx, caminho, deps);
    return 'pronto';
  } catch (err) {
    if (err instanceof PedidoMudouError) return 'ignorado';
    const cota = err instanceof CotaEsgotadaError;
    if (!cota && !deps.ultimaTentativa) throw err; // pg-boss tenta de novo (o erro sai do worker só com a fila e o código)
    logger.warn({ formularioId: d.formularioId, tenantId: d.tenantId, motivo: cota ? 'cota' : nomeDoErro(err) }, 'PDF do formulário não gerado');
    await marcar(cota ? 'sem_cota' : 'falhou', l.chave);
    return cota ? 'sem_cota' : 'falhou';
  }
}

/**
 * RN-623: rede do "Gerando o PDF…" — o worker que cai na última tentativa ou o job que expira deixariam o pedido pendente
 * para sempre. Pendente há mais de 30 min (pelo `pedido_em`, do relógio do banco) → `falhou` ("Tentar de novo"). Percorre
 * os tenants (`withTenant` `worker` por tenant: sem tenant, a RLS devolveria 0 linhas); um tenant com erro não para os outros.
 */
export async function expirarFormulariosPendentes(db: Db, agora: Date): Promise<number> {
  const limite = new Date(agora.getTime() - PENDENTE_MAX_MS);
  let n = 0;
  for (const t of await listarTenantsParaVarredura(db)) {
    try {
      const r = await withTenant(
        ctxDoWorker(t.id),
        (tx) =>
          tx
            .update(formulariosImpressao)
            .set({ status: 'falhou', updatedAt: agora })
            .where(and(eq(formulariosImpressao.status, 'pendente'), lt(formulariosImpressao.pedidoEm, limite)))
            .returning({ id: formulariosImpressao.id }),
        db,
      );
      n += r.length;
    } catch (err) {
      logger.error({ err: nomeDoErro(err), tenantId: t.id }, 'falha ao expirar PDFs de formulário pendentes');
    }
  }
  if (n) logger.warn({ formularios: n }, 'PDFs de formulário pendentes há mais de 30 min marcados como falhou');
  return n;
}

/**
 * RN-627, por tenant (`withTenant` `worker`; um tenant com erro só vai ao log): (a) a linha de modelo arquivado há mais de
 * 30 dias sai numa transação — o ponteiro sai com ela (anular `pdf_path` de uma linha `pronto` violaria
 * `formularios_impressao_pdf`, e o gatilho não deixa o `worker` fazer isso) — e depois o PDF, por `apagarArquivo` com a
 * conferência; (b) todo `formulario_pdf` do tenant sem linha apontando, criado há mais de 1 hora (sobra de uma troca
 * interrompida), por `apagarArquivo` com a conferência. Devolve quantas linhas e órfãos saíram.
 */
export async function limparFormulariosOrfaos(db: Db, agora: Date, deps: { dataDir: string }): Promise<number> {
  const arquivadoAntes = new Date(agora.getTime() - ARQUIVADO_MAX_MS);
  const criadoAntes = new Date(agora.getTime() - ORFAO_MAX_MS);
  const semLinha = sql`not exists (select 1 from ${formulariosImpressao} f where f.tenant_id = ${storedFiles.tenantId} and f.pdf_path = ${storedFiles.caminho})`;
  let n = 0;
  for (const t of await listarTenantsParaVarredura(db)) {
    const ctx = ctxDoWorker(t.id);
    try {
      const velhas = await withTenant(
        ctx,
        (tx) =>
          tx
            .select({ id: formulariosImpressao.id })
            .from(formulariosImpressao)
            .innerJoin(anamnesisTemplates, and(eq(anamnesisTemplates.tenantId, formulariosImpressao.tenantId), eq(anamnesisTemplates.id, formulariosImpressao.modeloId)))
            .where(lt(anamnesisTemplates.arquivadoEm, arquivadoAntes)),
        db,
      );
      for (const v of velhas) {
        const [apagada] = await withTenant(
          ctx,
          (tx) => tx.delete(formulariosImpressao).where(eq(formulariosImpressao.id, v.id)).returning({ pdfPath: formulariosImpressao.pdfPath }),
          db,
        );
        if (!apagada) continue;
        n++;
        if (apagada.pdfPath) await apagarSeSolto(ctx, apagada.pdfPath, { db, dataDir: deps.dataDir });
      }
      const orfaos = await withTenant(
        ctx,
        (tx) =>
          tx
            .select({ caminho: storedFiles.caminho })
            .from(storedFiles)
            .where(and(eq(storedFiles.tipo, 'formulario_pdf'), lt(storedFiles.createdAt, criadoAntes), semLinha)),
        db,
      );
      for (const o of orfaos) if (await apagarSeSolto(ctx, o.caminho, { db, dataDir: deps.dataDir })) n++;
    } catch (err) {
      logger.error({ err: nomeDoErro(err), tenantId: t.id }, 'falha ao limpar PDFs de formulário');
    }
  }
  return n;
}
