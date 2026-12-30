import { stat } from 'node:fs/promises';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { fromDrizzle, type PgBoss } from 'pg-boss';
import { getDb, type Db, type Tx } from '@/db/client';
import { exportacoesConsultorio, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { getEnv } from '@/env';
import { getBoss } from '@/jobs/boss';
import { idValido } from '@/modules/pacientes/base';
import { resolverCaminho } from '@/modules/plataforma/armazenamento';
import { recordAudit } from '@/modules/plataforma/audit';
import { getAcessoDoConsultorio } from '@/modules/plataforma/tenant-status';

/**
 * E2-06 (spec §9, "só exportar"): a exportação completa do consultório, do lado do app — o pedido, a última exportação
 * para a página e o arquivo do download. A geração (ZIPs e planilhas) fica no worker, em `exportacao-completa-job.ts`,
 * que este arquivo nunca importa (o PDF do prontuário fica fora do grafo do Next, guarda em pacientes/exportacao.test.ts).
 */

/** Os arquivos ficam disponíveis por 7 dias (o texto da página e do e-mail). */
export const EXPORTACAO_COMPLETA_VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;
/** Pendente há mais que isto: o pedido novo não reaproveita (o job pode ter se perdido). */
export const EXPORTACAO_COMPLETA_PENDENTE_MAX_MS = 30 * 60 * 1000;
/** Pendente há mais que isto = perdida (3 tentativas de até 1 h + espera): a varredura a marca "falhou". */
export const EXPORTACAO_COMPLETA_PERDIDA_MS = 2 * 60 * 60 * 1000;

export const FILA_DA_EXPORTACAO_COMPLETA = 'exportacao-consultorio';

export class ExportacaoIndisponivelError extends Error {
  override name = 'ExportacaoIndisponivelError';
}

export type ArquivoDaExportacao = { nome: string; bytes: number; patientId?: string };
export type StatusDaExportacaoCompleta = 'pendente' | 'pronta' | 'falhou' | 'expirada';
export type UltimaExportacaoCompleta = {
  id: string;
  status: StatusDaExportacaoCompleta;
  arquivos: ArquivoDaExportacao[] | null;
  expiraEm: Date | null;
};

export const nomeDoZip = (patientId: string) => `paciente-${patientId}.zip`;
/** Relativo ao DATA_DIR. */
export const pastaDaExportacao = (tenantId: string, exportacaoId: string) => `exportacoes-consultorio/${tenantId}/${exportacaoId}`;

function soNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('exportação completa: só a sessão nutri');
}

/**
 * "Gerar a exportação completa": o pedido `pendente` e o job `exportacao-consultorio` na mesma transação. Recusa com o
 * acesso fechado (suspensa, encerrada, dados eliminados). Uma pendente com menos de 30 min é reaproveitada (duplo clique
 * não gera duas); a mais velha fica para a varredura (a sessão `nutri` não muda a linha, gatilho 0172).
 */
export async function pedirExportacaoCompleta(
  ctx: TenantContext,
  deps: { db?: Db; boss?: PgBoss; now?: Date } = {},
): Promise<string> {
  soNutri(ctx);
  const solicitadoPor = ctx.actorUserId;
  if (!solicitadoPor) throw new Error('exportação completa: sessão sem usuária');
  const db = deps.db ?? getDb();
  const now = deps.now ?? new Date();
  const acesso = await getAcessoDoConsultorio(db, ctx.tenantId);
  if (acesso === null || acesso === 'fechado') throw new ExportacaoIndisponivelError();
  const boss = deps.boss ?? (await getBoss());
  return withTenant(
    ctx,
    async (tx) => {
      // duas abas ao mesmo tempo: uma espera a outra e reaproveita o pedido dela
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('exportacao_consultorio'), hashtext(${ctx.tenantId}))`);
      const [pendente] = await tx
        .select({ id: exportacoesConsultorio.id, createdAt: exportacoesConsultorio.createdAt })
        .from(exportacoesConsultorio)
        .where(eq(exportacoesConsultorio.status, 'pendente'))
        .orderBy(desc(exportacoesConsultorio.createdAt))
        .limit(1);
      if (pendente && now.getTime() - pendente.createdAt.getTime() <= EXPORTACAO_COMPLETA_PENDENTE_MAX_MS) return pendente.id;
      const [e] = await tx
        .insert(exportacoesConsultorio)
        .values({ tenantId: ctx.tenantId, solicitadoPor, createdAt: now, updatedAt: now })
        .returning({ id: exportacoesConsultorio.id });
      const job = await boss.send(FILA_DA_EXPORTACAO_COMPLETA, { tenantId: ctx.tenantId, exportacaoId: e.id }, { db: fromDrizzle(tx, sql) });
      if (!job) throw new Error('A fila recusou a exportação completa');
      return e.id;
    },
    db,
  );
}

/** O status que a página mostra: a pendente perdida é "falhou" e a pronta vencida, "expirada", antes da varredura. */
function statusVisto(e: { status: string; createdAt: Date; expiraEm: Date | null }, now: Date): StatusDaExportacaoCompleta {
  if (e.status === 'pendente' && now.getTime() - e.createdAt.getTime() > EXPORTACAO_COMPLETA_PERDIDA_MS) return 'falhou';
  if (e.status === 'pronta' && (!e.expiraEm || e.expiraEm <= now)) return 'expirada';
  return e.status as StatusDaExportacaoCompleta;
}

/** A exportação mais recente do consultório (null = nenhuma), para a página. */
export async function ultimaExportacaoCompleta(
  ctx: TenantContext,
  deps: { db?: Db; now?: Date } = {},
): Promise<UltimaExportacaoCompleta | null> {
  soNutri(ctx);
  const now = deps.now ?? new Date();
  const [e] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select()
        .from(exportacoesConsultorio)
        .orderBy(desc(exportacoesConsultorio.createdAt), desc(exportacoesConsultorio.id))
        .limit(1),
    deps.db ?? getDb(),
  );
  if (!e) return null;
  const status = statusVisto(e, now);
  return { id: e.id, status, arquivos: status === 'pronta' ? e.arquivos : null, expiraEm: e.expiraEm };
}

/**
 * E2-09 (revisão, rev2 nº2): algum paciente do consultório foi anonimizado depois de a exportação ficar pronta? As
 * planilhas (agenda, financeiro) e os ZIPs têm o nome e os dados de antes: a exportação inteira deixa de valer (o download
 * recusa e a varredura diária a expira). Só ids, na transação do chamador (withTenant). Sem `prontaEm`, falha fechada.
 */
export async function anonimizadoDepoisDaExportacao(tx: Tx, prontaEm: Date | null): Promise<boolean> {
  if (!prontaEm) return true;
  const [p] = await tx.select({ id: patients.id }).from(patients).where(gt(patients.anonimizadoEm, prontaEm)).limit(1);
  return !!p;
}

/** A condição SQL da varredura: a pronta que tem paciente anonimizado depois de `pronta_em` (a mesma regra). */
export const comAnonimizadoDepois = sql`exists (select 1 from patients p where p.tenant_id = ${exportacoesConsultorio.tenantId} and p.anonimizado_em > ${exportacoesConsultorio.prontaEm})`;

export type ArquivoParaBaixar = { caminho: string; nome: string; bytes: number; tipo: 'application/zip' | 'text/csv; charset=utf-8' };

/**
 * O arquivo do download, já com o `exportar` no audit_log (entidade `exportacao_consultorio`, o paciente do ZIP; nulo nas
 * planilhas). null (a rota responde 404, sem auditoria): id inválido, pedido de outro consultório (RLS), não pronto ou
 * vencido, nome fora da lista do pedido, ZIP de paciente anonimizado depois da geração (E2-09: qualquer arquivo, com
 * qualquer paciente do consultório anonimizado depois de `pronta_em`), arquivo sumido do disco ou o acesso do
 * consultório fechado.
 */
export async function arquivoParaBaixar(
  ctx: TenantContext,
  exportacaoId: string,
  arquivo: string,
  deps: { db?: Db; dataDir?: string; now?: Date } = {},
): Promise<ArquivoParaBaixar | null> {
  soNutri(ctx);
  if (!idValido(exportacaoId)) return null;
  const db = deps.db ?? getDb();
  const now = deps.now ?? new Date();
  const dataDir = deps.dataDir ?? getEnv().DATA_DIR;
  const acesso = await getAcessoDoConsultorio(db, ctx.tenantId);
  if (acesso === null || acesso === 'fechado') return null;
  return withTenant(
    ctx,
    async (tx) => {
      const [e] = await tx
        .select()
        .from(exportacoesConsultorio)
        .where(and(eq(exportacoesConsultorio.id, exportacaoId), eq(exportacoesConsultorio.status, 'pronta')));
      if (!e || statusVisto(e, now) !== 'pronta') return null;
      // só um nome exatamente igual a um da lista: nada do pedido vira caminho
      const item = (e.arquivos ?? []).find((a) => a.nome === arquivo);
      if (!item) return null;
      if (await anonimizadoDepoisDaExportacao(tx, e.prontaEm)) return null;
      if (item.patientId) {
        const [p] = await tx.select({ anonimizadoEm: patients.anonimizadoEm }).from(patients).where(eq(patients.id, item.patientId));
        if (!p || p.anonimizadoEm) return null;
      }
      let caminho: string;
      try {
        caminho = resolverCaminho(dataDir, `${pastaDaExportacao(ctx.tenantId, e.id)}/${item.nome}`);
      } catch {
        return null;
      }
      const info = await stat(caminho).catch(() => null);
      if (!info?.isFile()) return null;
      await recordAudit(tx, { acao: 'exportar', entidade: 'exportacao_consultorio', entidadeId: e.id, patientId: item.patientId ?? null });
      return { caminho, nome: item.nome, bytes: info.size, tipo: item.nome.endsWith('.zip') ? 'application/zip' : 'text/csv; charset=utf-8' };
    },
    db,
  );
}
