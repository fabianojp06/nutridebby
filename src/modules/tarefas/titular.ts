import { asc, eq } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { tarefas } from '@/db/schema';

/**
 * Uma tarefa do titular no `dados.json` (Plano 29, RN-612): o título, os detalhes, o prazo ('AAAA-MM-DD') e as datas de
 * criação e conclusão em ISO 8601. Nunca quem criou nem quem concluiu (dado da equipe, não do titular).
 */
export type TarefaExportada = { titulo: string; detalhes: string | null; prazo: string | null; criadaEm: string; concluidaEm: string | null };

/**
 * RN-612: as tarefas do paciente para a exportação (escopos titular e equipe), da mais antiga à mais nova — também as do
 * titular bloqueado (guardadas, TN-D41). Roda no job da exportação (contexto `worker`, sem a exigência da sessão `nutri`):
 * `tarefas` é staff_only, por isso a inclusão explícita em `montarDados`.
 */
export async function tarefasParaExportacao(tx: Tx, patientId: string): Promise<TarefaExportada[]> {
  const linhas = await tx
    .select({ titulo: tarefas.titulo, detalhes: tarefas.detalhes, prazo: tarefas.prazo, criadaEm: tarefas.createdAt, concluidaEm: tarefas.concluidaEm })
    .from(tarefas)
    .where(eq(tarefas.patientId, patientId))
    .orderBy(asc(tarefas.createdAt), asc(tarefas.id));
  return linhas.map((t) => ({
    titulo: t.titulo,
    detalhes: t.detalhes,
    prazo: t.prazo,
    criadaEm: t.criadaEm.toISOString(),
    concluidaEm: t.concluidaEm?.toISOString() ?? null,
  }));
}
