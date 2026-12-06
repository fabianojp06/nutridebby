import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { iaTarefas, storedFiles, tenants, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { reservar } from '@/modules/ia/cota';
import { reservaDaLeituraBia } from '@/modules/ia/precos';
import { AUTORIZACAO_IA_USOS_1_2 } from '@/modules/ia/textos-legais';
import { autorizacaoNoBanco, IA_TESTE, iaPronta, tarefaNoBanco } from './ia';
import { novoPaciente, novoTenant } from './pacientes';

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

// ---------------------------------------------------------------------------------------------------------------------
// Plano 21B (PR 2): cenas do pedido, da conferência e da gravação

/** Consultório com a IA pronta (aditivo 1.3 por padrão), paciente adulto com a autorização 1.2 (ou a escolhida) e a linha do tenant. */
export async function cenaDeBia(
  db: Db,
  o: { aditivo?: string; autorizacao?: '1.2' | '1.1' | 'nenhuma'; nascimento?: string; cotaUsd?: number } = {},
): Promise<{ T: Awaited<ReturnType<typeof novoTenant>>; p: PatientRow; tenant: TenantRow }> {
  const T = await novoTenant(db);
  await iaPronta(db, T.tenantId, { aditivo: o.aditivo ?? '1.3', cotaUsd: o.cotaUsd });
  const p = await novoPaciente(db, T.ctx, { dataNascimento: o.nascimento ?? '1990-01-01' });
  if (o.autorizacao !== 'nenhuma') await autorizacaoNoBanco(db, T.tenantId, p.id, o.autorizacao === '1.1' ? {} : { versao: '1.2', usos: [...AUTORIZACAO_IA_USOS_1_2] });
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, T.tenantId));
  return { T, p, tenant };
}

/** A reserva de cota da tarefa (como o pedido faz): sem ela, o estorno e o acerto não têm o que tratar. */
export async function reservaDaTarefa(db: Db, ctx: TenantContext, tarefaId: string, microUsd = reservaDaLeituraBia('claude-opus-5-5', 'us', 'pdf')): Promise<void> {
  await withTenant(ctx, (tx) => reservar(tx, { tenantId: ctx.tenantId, tarefaId, tipo: 'leitura_bioimpedancia', modelo: 'claude-opus-5-5', promptVersao: 'teste', microUsd, agora: new Date(), tetoGlobalMicroUsd: IA_TESTE.tetoGlobalMicroUsd }), db);
  await withTenant(ctx, (tx) => tx.update(iaTarefas).set({ reservaMicroUsd: microUsd }).where(eq(iaTarefas.id, tarefaId)), db);
}
