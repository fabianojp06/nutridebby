import { and, eq, isNotNull } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { anthropometryFiles, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { apagarArquivo, motivoDoErro } from '@/modules/plataforma/armazenamento';

/**
 * Plano 21 (RN-352, AF-D19): as fotos e os anexos (e o laudo do equipamento) das avaliações físicas do titular, na
 * anonimização — molde de apagarTermosDeAutorizacao (lgpd.ts). Cada arquivo no seu apagarArquivo, com o `rm` antes do commit
 * e a linha de anthropometry_files apagada no naMesmaTransacao (FK `NO ACTION` para stored_files: por isso fora de
 * anexosDoPaciente, cujo laço não apaga a linha). Contexto `worker`, titular bloqueado com a guarda vencida ou já anonimizado:
 * quem confere é o gatilho anthropometry_files_sem_apagar (AF-D62); sem carregarPacienteParaEscrita, que recusaria o
 * bloqueado. A linha que já saiu (outra execução) não apaga o arquivo de novo (`false`). Idempotente.
 */
export async function apagarArquivosDasAvaliacoes(ctx: TenantContext, patientId: string, deps: { db?: Db; dataDir?: string }): Promise<number> {
  if (ctx.role !== 'worker') throw new Error('apagarArquivosDasAvaliacoes: só no contexto worker');
  const db = deps.db ?? getDb();
  const arquivos = await withTenant(
    ctx,
    (tx) => tx.select({ id: anthropometryFiles.id, caminho: anthropometryFiles.arquivoPath }).from(anthropometryFiles).where(eq(anthropometryFiles.patientId, patientId)),
    db,
  );
  let apagados = 0;
  for (const f of arquivos) {
    const ok = await apagarArquivo(ctx, { caminho: f.caminho }, {
      db,
      dataDir: deps.dataDir,
      removerAntesDoCommit: true,
      naMesmaTransacao: async (tx) =>
        (
          await tx
            .delete(anthropometryFiles)
            .where(and(eq(anthropometryFiles.id, f.id), eq(anthropometryFiles.patientId, patientId), eq(anthropometryFiles.arquivoPath, f.caminho)))
            .returning({ id: anthropometryFiles.id })
        ).length > 0,
    });
    if (ok) apagados++;
  }
  return apagados;
}

/** Com o paciente travado (depois do UPDATE da anonimização): um arquivo de avaliação gravado depois da lista desfaz tudo. */
export async function arquivosDeAvaliacaoRestantes(tx: Tx, patientId: string): Promise<boolean> {
  const [f] = await tx.select({ id: anthropometryFiles.id }).from(anthropometryFiles).where(eq(anthropometryFiles.patientId, patientId)).limit(1);
  return !!f;
}

/**
 * Rede de segurança da varredura diária (RN-352, R-346; molde de apagarFotosDosBloqueados): paciente já anonimizado que ainda
 * tenha linha em anthropometry_files — resíduo de uma volta atrás para imagem anterior ao PR 1, cuja anonimização não conhecia
 * os arquivos da avaliação — perde os arquivos e as linhas. O bloqueado ainda na guarda fica com os dele (prontuário). Erro
 * só no log, com o código (a mensagem de disco leva o caminho, RNF-11); um paciente com erro não para os outros.
 */
export async function apagarArquivosDosAnonimizados(ctx: TenantContext, db: Db, deps: { dataDir?: string }): Promise<void> {
  const falhou = (err: unknown) =>
    logger.error({ motivo: motivoDoErro(err), tenantId: ctx.tenantId }, 'falha ao apagar arquivos da avaliação física de paciente anonimizado');
  let comArquivo: { id: string }[];
  try {
    comArquivo = await withTenant(
      ctx,
      (tx) =>
        tx
          .selectDistinct({ id: patients.id })
          .from(patients)
          .innerJoin(anthropometryFiles, and(eq(anthropometryFiles.tenantId, patients.tenantId), eq(anthropometryFiles.patientId, patients.id)))
          .where(isNotNull(patients.anonimizadoEm)),
      db,
    );
  } catch (err) {
    return falhou(err);
  }
  for (const { id } of comArquivo) {
    try {
      await apagarArquivosDasAvaliacoes(ctx, id, { db, dataDir: deps.dataDir });
    } catch (err) {
      falhou(err);
    }
  }
}
