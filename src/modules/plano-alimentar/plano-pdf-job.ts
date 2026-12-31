import { readFile } from 'node:fs/promises';
import { and, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { Db, Tx } from '@/db/client';
import { mealPlans, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { CotaEsgotadaError, resolverCaminho, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { COR_PADRAO } from '@/modules/plataforma/marca-constantes';
import { buscarTenant, listarTenantsParaVarredura, tenantEmUso } from '@/modules/plataforma/tenant-status';
import { lerPlanoNaTransacao } from './carregar';
import type { PlanoCompleto } from './tipos';
import { renderizarPlano } from './plano-pdf';

/** Só o worker importa este arquivo (@react-pdf/renderer fica fora do grafo do Next). */
export type DadosJobPdf = { tenantId: string; planId: string };
export type DepsJobPdf = { db: Db; dataDir: string; now?: Date; ultimaTentativa: boolean; renderizar?: typeof renderizarPlano };

class JaProntoError extends Error {}
/**
 * O paciente foi bloqueado (pedido de exclusão atendido) ou anonimizado (US-018) antes da gravação: o PDF novo não é
 * gravado. Gerar é um tratamento novo do dado de quem pediu a exclusão; o prontuário dele fica só para consulta
 * (o PDF que já existia continua para download até a anonimização, que o apaga).
 */
class TitularComExclusaoError extends Error {}

type PlanoParaPdf = { plano: PlanoCompleto; paciente: string; patientId: string };
type DepsPdf = Pick<DepsJobPdf, 'db' | 'dataDir' | 'renderizar'>;

/** O plano publicado ou arquivado e o nome do paciente, na transação de quem chama. */
async function lerParaPdf(tx: Tx, planId: string, patientId: string): Promise<PlanoParaPdf | null> {
  const [pac] = await tx.select({ nome: patients.nome }).from(patients).where(eq(patients.id, patientId));
  // o worker não é usuário: a leitura não vira "ler" no histórico de acessos; a publicação já foi auditada
  const plano = await lerPlanoNaTransacao(tx, planId, { auditar: false });
  return plano && pac ? { plano, paciente: pac.nome, patientId } : null;
}

/** O PDF com a marca atual do consultório e a data da publicação. */
async function renderizarDoTenant(lido: PlanoParaPdf, tenantId: string, deps: DepsPdf, now: Date): Promise<Buffer> {
  const tenant = (await buscarTenant(deps.db, tenantId))!;
  const logo = tenant.logoPath ? await readFile(resolverCaminho(deps.dataDir, tenant.logoPath)).catch(() => null) : null;
  return (deps.renderizar ?? renderizarPlano)({
    plano: lido.plano,
    nutricionista: { nome: tenant.nomeExibicao, crn: tenant.crn },
    paciente: lido.paciente,
    data: formatarData(hojeNoFuso(tenant.fuso, lido.plano.publicadoEm ? new Date(lido.plano.publicadoEm) : now)),
    cor: tenant.corPrimaria ?? COR_PADRAO,
    logo,
  });
}

/**
 * Regra 9: grava o arquivo e aponta o plano na mesma transação (`apontar`; falso → nada é gravado, `JaProntoError`).
 * Trava o paciente antes do plano (mesma ordem da publicação) e desiste se o bloqueio ou a anonimização chegou antes; a
 * anonimização, por sua vez, confere os anexos com o paciente travado (lgpd.ts).
 */
async function gravarPdfDoPlano(ctx: TenantContext, patientId: string, pdf: Buffer, apontar: (tx: Tx, caminho: string) => Promise<boolean>, deps: DepsPdf): Promise<void> {
  await salvarArquivo(
    ctx,
    {
      tipo: 'plano_pdf',
      conteudo: pdf,
      permitidos: ['pdf'],
      patientId,
      antesDaReserva: async (tx) => {
        const [pac] = await tx
          .select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm })
          .from(patients)
          .where(eq(patients.id, patientId))
          .for('update');
        if (!pac || pac.status === 'bloqueado' || pac.anonimizadoEm) throw new TitularComExclusaoError();
      },
      registrar: async (tx, arq) => {
        if (!(await apontar(tx, arq.caminho))) throw new JaProntoError();
      },
    },
    { db: deps.db, dataDir: deps.dataDir },
  );
}

/**
 * US-026 "Geração na publicação": lê o plano publicado (valores congelados, D10), gera o PDF com a marca
 * (D14) e grava pdf_path + pdf_status = 'pronto' no `registrar` de salvarArquivo (CLAUDE.md regra 9).
 * Idempotente: só age com pdf_status = 'pendente'. Cota esgotada ou última tentativa → 'falhou'.
 * Ordem de travas, a mesma da publicação: paciente (`antesDaReserva`) → tenant (cota) → plano (`registrar`).
 */
export async function gerarPdfDoPlano(data: DadosJobPdf, deps: DepsJobPdf): Promise<'pronto' | 'ignorado' | 'falhou'> {
  const { db } = deps;
  const now = deps.now ?? new Date();
  const ctx: TenantContext = { tenantId: data.tenantId, role: 'worker' };
  const marcarFalhou = (extra: { pdfRefazer?: null } = {}) =>
    withTenant(ctx, (tx) => tx.update(mealPlans).set({ pdfStatus: 'falhou', updatedAt: now, ...extra }).where(and(eq(mealPlans.id, data.planId), eq(mealPlans.pdfStatus, 'pendente'))), db);
  if (!(await tenantEmUso(db, data.tenantId))) {
    await marcarFalhou();
    return 'ignorado';
  }
  const lido = await withTenant(
    ctx,
    async (tx) => {
      const [p] = await tx
        .select({ id: mealPlans.id, patientId: mealPlans.patientId })
        .from(mealPlans)
        .where(and(eq(mealPlans.id, data.planId), eq(mealPlans.pdfStatus, 'pendente'), inArray(mealPlans.status, ['publicado', 'arquivado'])));
      return p?.patientId ? lerParaPdf(tx, p.id, p.patientId) : null;
    },
    db,
  );
  if (!lido) return 'ignorado';
  try {
    const pdf = await renderizarDoTenant(lido, data.tenantId, deps, now);
    await gravarPdfDoPlano(
      ctx,
      lido.patientId,
      pdf,
      async (tx, caminho) => {
        const r = await tx
          .update(mealPlans)
          .set({ pdfPath: caminho, pdfStatus: 'pronto', pdfRefazer: null, updatedAt: now }) // gerado agora, já com o selo
          .where(and(eq(mealPlans.id, data.planId), eq(mealPlans.pdfStatus, 'pendente')))
          .returning({ id: mealPlans.id });
        return r.length > 0;
      },
      deps,
    );
    return 'pronto';
  } catch (e) {
    if (e instanceof JaProntoError) return 'ignorado';
    if (e instanceof TitularComExclusaoError) {
      await marcarFalhou({ pdfRefazer: null }); // BB-17: não se gera mais PDF dele, então não há o que refazer
      return 'ignorado';
    }
    if (e instanceof CotaEsgotadaError || deps.ultimaTentativa) {
      logger.warn({ planId: data.planId, tenantId: data.tenantId, motivo: e instanceof CotaEsgotadaError ? 'cota' : 'erro' }, 'PDF do plano não gerado');
      await marcarFalhou();
      return 'falhou';
    }
    throw e; // pg-boss tenta de novo
  }
}

/** As tentativas do job terminam em minutos (filas `plano-pdf` e `plano-pdf-2`: 3 tentativas, 30 s de espera com backoff, 120 s cada). */
export const PDF_PENDENTE_MAX_MS = 3600_000;

/**
 * Rede de segurança do "Seu PDF está sendo preparado" (como `expirarExportacoesVencidas` na exportação):
 * o worker que cai na última tentativa, o job que expira ou um erro de banco antes do `try` deixariam o plano
 * em 'pendente' para sempre, sem botão de nova tentativa. Pendente há mais de 1 h vira 'falhou' e o painel
 * oferece "Gerar o PDF de novo". Rodada periódica pelo worker (fila `expirar-plano-pdf`, de 15 em 15 min).
 * A idade conta do pedido do PDF (`pdf_pedido_em`), não do `updated_at`, que outras gravações renovam (arquivar a
 * versão anterior na publicação); plano pendente de antes da coluna, sem a data, mede pelo `updated_at`.
 * Um tenant com erro não para os outros. Devolve quantos planos viraram 'falhou'.
 */
export async function expirarPdfsPendentes(db: Db, now: Date, idadeMinMs = PDF_PENDENTE_MAX_MS): Promise<number> {
  const limite = new Date(now.getTime() - idadeMinMs);
  let expirados = 0;
  for (const t of await listarTenantsParaVarredura(db)) {
    try {
      const r = await withTenant(
        { tenantId: t.id, role: 'worker' },
        (tx) =>
          tx
            .update(mealPlans)
            .set({ pdfStatus: 'falhou', updatedAt: now })
            .where(and(eq(mealPlans.pdfStatus, 'pendente'), lt(sql`coalesce(${mealPlans.pdfPedidoEm}, ${mealPlans.updatedAt})`, limite)))
            .returning({ id: mealPlans.id }),
        db,
      );
      expirados += r.length;
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err), tenantId: t.id }, 'falha ao expirar PDFs de plano pendentes');
    }
  }
  if (expirados) logger.warn({ planos: expirados }, 'PDFs de plano pendentes há mais de 1 h marcados como falhou');
  return expirados;
}

/** BB-17: quantos PDFs antigos uma rodada refaz, no total dos consultórios (um por vez). */
export const PDF_REFAZER_POR_RODADA = 20;
export type DepsRefazerPdf = { dataDir: string; now?: Date; renderizar?: typeof renderizarPlano; limite?: number };
type ARefazer = { tenantId: string; planId: string; patientId: string; publicado: boolean };

/**
 * BB-17: refaz o PDF `pronto` que foi gerado sem o selo de IA (`pdf_refazer > 0`, marcado pela migration de dados). O antigo
 * continua servindo o download até a troca, e continua guardado depois dela (apagar pede OK do dono; a anonimização o
 * apaga). Nada muda além de `pdf_path` e `pdf_refazer`, e ninguém é avisado. Publicados antes dos arquivados; consultório
 * fora de uso espera sem gastar tentativa; um erro não para os outros. Rodada do worker (fila `refazer-plano-pdf`).
 */
export async function refazerPdfsDePlano(db: Db, deps: DepsRefazerPdf): Promise<{ refeitos: number; falhas: number }> {
  const limite = deps.limite ?? PDF_REFAZER_POR_RODADA;
  const fila: ARefazer[] = [];
  for (const t of await listarTenantsParaVarredura(db)) {
    try {
      const linhas = await withTenant(
        { tenantId: t.id, role: 'worker' },
        (tx) =>
          tx
            .select({ planId: mealPlans.id, patientId: mealPlans.patientId, status: mealPlans.status })
            .from(mealPlans)
            .where(and(gt(mealPlans.pdfRefazer, 0), eq(mealPlans.pdfStatus, 'pronto'), inArray(mealPlans.status, ['publicado', 'arquivado'])))
            .orderBy(desc(mealPlans.status), mealPlans.id) // 'publicado' antes de 'arquivado'
            .limit(limite),
        db,
      );
      if (!linhas.length || !(await tenantEmUso(db, t.id))) continue;
      for (const l of linhas) fila.push({ tenantId: t.id, planId: l.planId, patientId: l.patientId!, publicado: l.status === 'publicado' });
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err), tenantId: t.id }, 'falha ao listar os PDFs de plano a refazer');
    }
  }
  const r = { refeitos: 0, falhas: 0 };
  for (const item of fila.sort((a, b) => Number(b.publicado) - Number(a.publicado)).slice(0, limite)) {
    const feito = await refazerUm(item, { ...deps, db });
    if (feito === 'refeito') r.refeitos++;
    if (feito === 'falhou') r.falhas++;
  }
  if (r.refeitos || r.falhas) logger.info(r, 'PDFs de plano refeitos com o selo de IA');
  return r;
}

/** Só o código (ENOSPC, 23514…) ou o tipo do erro: a mensagem poderia levar dado de paciente ao log. */
function codigoDoErro(e: unknown): string {
  const causa = e instanceof Error && e.cause ? e.cause : e;
  const { code, name } = (causa ?? {}) as { code?: unknown; name?: unknown };
  return typeof code === 'string' ? code : typeof name === 'string' ? name : 'desconhecido';
}

async function refazerUm({ tenantId, planId, patientId }: ARefazer, deps: DepsRefazerPdf & { db: Db }): Promise<'refeito' | 'ignorado' | 'falhou'> {
  const ctx: TenantContext = { tenantId, role: 'worker' };
  const desistir = () => withTenant(ctx, (tx) => tx.update(mealPlans).set({ pdfRefazer: null }).where(eq(mealPlans.id, planId)), deps.db);
  let restam: number | null = null;
  try {
    // A tentativa é gasta e gravada ANTES de gerar: a queda do processo no meio não vira laço sem fim
    const gasto = await withTenant(
      ctx,
      async (tx) => {
        const [pac] = await tx.select({ status: patients.status, anonimizadoEm: patients.anonimizadoEm }).from(patients).where(eq(patients.id, patientId));
        // bloqueado ou anonimizado (US-018): não se gera PDF novo, e não há mais o que refazer
        if (!pac || pac.status === 'bloqueado' || pac.anonimizadoEm) {
          await tx.update(mealPlans).set({ pdfRefazer: null }).where(eq(mealPlans.id, planId));
          return null;
        }
        const [p] = await tx
          .update(mealPlans)
          .set({ pdfRefazer: sql`${mealPlans.pdfRefazer} - 1` })
          .where(and(eq(mealPlans.id, planId), gt(mealPlans.pdfRefazer, 0), eq(mealPlans.pdfStatus, 'pronto')))
          .returning({ antigo: mealPlans.pdfPath, restam: mealPlans.pdfRefazer });
        return p ?? null;
      },
      deps.db,
    );
    if (!gasto) return 'ignorado';
    restam = gasto.restam;
    const lido = await withTenant(ctx, (tx) => lerParaPdf(tx, planId, patientId), deps.db);
    if (!lido) throw new Error('plano não lido');
    const pdf = await renderizarDoTenant(lido, tenantId, deps, deps.now ?? new Date());
    await gravarPdfDoPlano(
      ctx,
      patientId,
      pdf,
      async (tx, caminho) => {
        const r = await tx
          .update(mealPlans)
          .set({ pdfPath: caminho, pdfRefazer: null }) // status, pedido e datas ficam
          .where(and(eq(mealPlans.id, planId), eq(mealPlans.pdfStatus, 'pronto'), gasto.antigo === null ? isNull(mealPlans.pdfPath) : eq(mealPlans.pdfPath, gasto.antigo)))
          .returning({ id: mealPlans.id });
        return r.length > 0;
      },
      deps,
    );
    return 'refeito';
  } catch (e) {
    if (e instanceof JaProntoError) return 'ignorado'; // o plano mudou no meio: a próxima rodada vê como ficou
    if (e instanceof TitularComExclusaoError) {
      // falhou ao limpar: a próxima rodada vê o bloqueio e limpa; os outros planos desta rodada seguem
      await desistir().catch(() => logger.warn({ planId, tenantId }, 'PDF do plano a refazer não foi limpo'));
      return 'ignorado';
    }
    logger.warn({ planId, tenantId, motivo: e instanceof CotaEsgotadaError ? 'cota' : 'erro', codigo: codigoDoErro(e) }, 'PDF do plano não refeito: o anterior continua');
    if (restam === 0) logger.warn({ planId, tenantId }, 'PDF do plano ficou sem o selo de IA: tentativas esgotadas');
    return 'falhou';
  }
}
