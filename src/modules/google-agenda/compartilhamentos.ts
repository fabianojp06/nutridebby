import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { appointments, auditLog, googleAgendaEventos } from '@/db/schema';

/**
 * Plano 29 (RN-631, LGPD art. 18, VII): o que foi compartilhado com terceiros, para o `dados.json` do titular — nomeia a empresa
 * e descreve tudo o que foi. Só existe com envio ao Google COM o nome dele: `google_agenda_eventos` com `com_nome` para uma
 * consulta dele, ou um `exportar` de `google_agenda` no `audit_log` com o `patient_id` dele (o registro da RN-632 sobrevive à
 * desconexão, que apaga os eventos). Sem isso, devolve `null` e a chave fica fora do arquivo. Roda no job da exportação (`worker`).
 */
export type Compartilhamento = { destino: string; dados: string };

export const COMPARTILHAMENTO_GOOGLE: Compartilhamento = {
  destino: 'Google (agenda da conta Google da nutricionista)',
  dados: 'dia, hora, local, primeiro nome e inicial do sobrenome das consultas',
};

export async function compartilhamentosDoTitular(tx: Tx, patientId: string): Promise<Compartilhamento[] | null> {
  const [nosEventos] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(googleAgendaEventos)
    .where(
      and(
        eq(googleAgendaEventos.origem, 'consulta'),
        eq(googleAgendaEventos.comNome, true),
        inArray(googleAgendaEventos.origemId, tx.select({ id: appointments.id }).from(appointments).where(eq(appointments.patientId, patientId))),
      ),
    );
  if ((nosEventos?.n ?? 0) > 0) return [COMPARTILHAMENTO_GOOGLE];
  const [noHistorico] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(and(eq(auditLog.entidade, 'google_agenda'), eq(auditLog.acao, 'exportar'), eq(auditLog.patientId, patientId)));
  return (noHistorico?.n ?? 0) > 0 ? [COMPARTILHAMENTO_GOOGLE] : null;
}

