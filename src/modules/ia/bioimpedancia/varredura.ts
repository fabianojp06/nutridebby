import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { iaTarefas, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { apagarArquivo, motivoDoErro } from '@/modules/plataforma/armazenamento';
import { encerrarImportacao, travarImportacao } from './conferencia';

/**
 * Plano 21B (RN-644, RN-660, RN-667, LB-D27): o relatório pendente que ficou sem uso é solto. Só lê `ia_tarefas` e
 * `stored_files` (nada das tabelas da avaliação: a guarda do grafo, RN-661). O `apagarArquivo` leva o ponteiro anulado no
 * `naMesmaTransacao`, com a ordem de travas única (paciente → tenant → tarefa).
 */
export const SOLTAR_RELATORIO_APOS_DIAS = 7;
const FINAIS = ['falhou', 'descartada', 'cancelada', 'expirada'] as const;

/** Dentro de withTenant: o caminho ainda está em `ia_tarefas.laudo_path`? (a rede de `avaliacao-arquivos.ts` usa, sem tocar a tabela da avaliação). */
export async function ponteiroDeTarefa(tx: Tx, caminho: string): Promise<boolean> {
  const [t] = await tx.select({ id: iaTarefas.id }).from(iaTarefas).where(eq(iaTarefas.laudoPath, caminho)).limit(1);
  return !!t;
}

/**
 * Solta o relatório de UM tenant (contexto `worker`; chamada na varredura `expirar-ia`, no fim de cada tenant): (a) tarefa em
 * situação final (`falhou`, `descartada`, `cancelada`, `expirada`) há mais de 7 dias; (b) tarefa em situação final de
 * titular bloqueado ou anonimizado, já. A `processando` de titular bloqueado fica (o worker a resolve). Um relatório com
 * erro não para os outros. Devolve quantos soltou.
 */
export async function soltarRelatoriosEncerrados(ctx: TenantContext, deps: { db?: Db; dataDir?: string; agora?: Date } = {}): Promise<number> {
  if (ctx.role !== 'worker') throw new Error('soltarRelatoriosEncerrados: só no contexto worker');
  const db = deps.db ?? getDb();
  const agora = deps.agora ?? new Date();
  const corte = new Date(agora.getTime() - SOLTAR_RELATORIO_APOS_DIAS * 24 * 3600_000);
  const candidatas = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({ id: iaTarefas.id, patientId: iaTarefas.patientId, caminho: iaTarefas.laudoPath })
        .from(iaTarefas)
        .innerJoin(patients, and(eq(patients.tenantId, iaTarefas.tenantId), eq(patients.id, iaTarefas.patientId)))
        .where(
          and(
            isNotNull(iaTarefas.laudoPath),
            inArray(iaTarefas.status, [...FINAIS]),
            or(
              sql`coalesce(${iaTarefas.encerradoEm}, ${iaTarefas.concluidoEm}, ${iaTarefas.updatedAt}) < ${corte.toISOString()}::timestamptz`,
              eq(patients.status, 'bloqueado'),
              isNotNull(patients.anonimizadoEm),
            ),
          ),
        ),
    db,
  );
  let soltos = 0;
  for (const c of candidatas) {
    try {
      const ok = await apagarArquivo(ctx, { caminho: c.caminho! }, {
        db,
        dataDir: deps.dataDir,
        naMesmaTransacao: async (tx) => {
          // paciente → tenant → tarefa (RN-664); sem carregarPacienteParaEscrita, que recusaria o bloqueado
          await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, c.patientId)).for('update');
          const t = await travarImportacao(tx, { tenantId: ctx.tenantId, patientId: c.patientId, tarefaId: c.id });
          if (!t || t.laudoPath !== c.caminho || !(FINAIS as readonly string[]).includes(t.status)) return false; // o ponteiro ou a situação mudou (outra execução, "Tentar de novo")
          await encerrarImportacao(tx, t, { agora, por: null });
          return true;
        },
      });
      if (ok) soltos++;
    } catch (err) {
      logger.error({ motivo: motivoDoErro(err), tenantId: ctx.tenantId, tarefaId: c.id }, 'falha ao soltar o relatório da balança');
    }
  }
  return soltos;
}
