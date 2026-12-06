import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { iaTarefas, storedFiles } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { tarefaNoBanco } from './ia';

/**
 * Plano 21B: um relatório da balança pendente criado direto no banco, com o papel do app (o pedido real só nasce no PR 2,
 * T6): o arquivo `avaliacao_laudo` (e, com `dataDir`, o arquivo no disco) e a tarefa `leitura_bioimpedancia` que o guarda.
 * Só relatório fictício (PDF mínimo). `ctx` é a sessão da nutricionista do tenant.
 */
export const PDF_RELATORIO = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 0x20)]);

export async function relatorioPendente(
  db: Db,
  ctx: TenantContext,
  patientId: string,
  o: { dataDir?: string; conteudo?: Buffer; status?: (typeof iaTarefas.$inferInsert)['status']; enviadoEm?: Date; extra?: Partial<typeof iaTarefas.$inferInsert>; ext?: 'pdf' | 'jpg' | 'png' } = {},
): Promise<{ tarefaId: string; caminho: string }> {
  const ext = o.ext ?? 'pdf';
  const caminho = `${ctx.tenantId}/avaliacao_laudo/${randomUUID()}.${ext}`;
  await withTenant(
    ctx,
    (tx) =>
      tx.insert(storedFiles).values({ tenantId: ctx.tenantId, tipo: 'avaliacao_laudo', caminho, bytes: (o.conteudo ?? PDF_RELATORIO).length, mime: ext === 'pdf' ? 'application/pdf' : `image/${ext === 'jpg' ? 'jpeg' : 'png'}`, patientId }),
    db,
  );
  if (o.dataDir) {
    await mkdir(path.dirname(path.join(o.dataDir, caminho)), { recursive: true });
    await writeFile(path.join(o.dataDir, caminho), o.conteudo ?? PDF_RELATORIO);
  }
  const tarefaId = await tarefaNoBanco(db, ctx, patientId, null, {
    tipo: 'leitura_bioimpedancia',
    status: o.status ?? 'na_fila',
    laudoPath: caminho,
    ...(o.enviadoEm ? { enviadoEm: o.enviadoEm } : {}),
    ...o.extra,
  } as never);
  return { tarefaId, caminho };
}

export const tarefaDe = async (db: Db, ctx: TenantContext, id: string) => (await withTenant(ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, id)), db))[0];
export const arquivoExiste = async (db: Db, ctx: TenantContext, caminho: string) =>
  (await withTenant(ctx, (tx) => tx.select({ id: storedFiles.id }).from(storedFiles).where(eq(storedFiles.caminho, caminho)), db)).length > 0;
