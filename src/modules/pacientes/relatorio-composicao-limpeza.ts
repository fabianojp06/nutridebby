import { and, eq, notExists, sql } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { anthropometryFiles, iaTarefas, patients, storedFiles } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { apagarArquivo } from '@/modules/plataforma/armazenamento';

/**
 * Anonimização do titular (RN-352): os PDFs do relatório de composição (com o nome real do paciente) e as orientações
 * guardadas para o job são `avaliacao_laudo` SEM dono (nem `anthropometry_files` nem tarefa de IA). Saem aqui, na mesma
 * etapa dos outros arquivos da avaliação (lgpd.ts), cada um no seu `apagarArquivo`, com a conferência de "sem dono" refeita
 * no `naMesmaTransacao` com o paciente travado. Contexto `worker`. Idempotente.
 */
const semDono = (tx: Tx, caminho: string) =>
  tx
    .select({ id: storedFiles.id })
    .from(storedFiles)
    .where(
      and(
        eq(storedFiles.caminho, caminho),
        notExists(tx.select({ x: sql`1` }).from(anthropometryFiles).where(eq(anthropometryFiles.arquivoPath, storedFiles.caminho))),
        notExists(tx.select({ x: sql`1` }).from(iaTarefas).where(eq(iaTarefas.laudoPath, storedFiles.caminho))),
      ),
    )
    .then((r) => r.length > 0);

export async function apagarRelatoriosDeComposicao(ctx: TenantContext, patientId: string, deps: { db?: Db; dataDir?: string }): Promise<number> {
  if (ctx.role !== 'worker') throw new Error('apagarRelatoriosDeComposicao: só no contexto worker');
  const db = deps.db ?? getDb();
  const candidatos = await withTenant(
    ctx,
    async (tx) => {
      const todos = await tx.select({ caminho: storedFiles.caminho }).from(storedFiles).where(and(eq(storedFiles.patientId, patientId), eq(storedFiles.tipo, 'avaliacao_laudo')));
      const sem: string[] = [];
      for (const f of todos) if (await semDono(tx, f.caminho)) sem.push(f.caminho);
      return sem;
    },
    db,
  );
  let apagados = 0;
  for (const caminho of candidatos) {
    const ok = await apagarArquivo(ctx, { caminho }, {
      db,
      dataDir: deps.dataDir,
      removerAntesDoCommit: true,
      naMesmaTransacao: async (tx) => {
        await tx.select({ id: patients.id }).from(patients).where(eq(patients.id, patientId)).for('update');
        return semDono(tx, caminho);
      },
    });
    if (ok) apagados++;
  }
  return apagados;
}
