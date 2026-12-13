import { and, eq, gte, sql } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { diaryEntries, metasRegistros } from '@/db/schema';
import { somarDias } from '@/modules/agenda/fuso';
import { auditRead } from '@/modules/plataforma/audit';
import { DIAS_DA_SEQUENCIA } from './progresso-dia-regras';

/**
 * Plano 16, RN-222 (Proposta B, tela Hoje): os dias, no calendário do consultório, em que o paciente tem pelo menos um registro
 * — no diário ou "Cumpri"/"Não cumpri" de uma meta —, de `DIAS_DA_SEQUENCIA` dias atrás até hoje. Só datas (nenhum texto de
 * saúde sai daqui), na transação do contexto do paciente COM conta (a RLS entrega só as linhas dele; `faixaDeHoje` a chama). Duas consultas indexadas (`diary_entries_paciente_idx`, `metas_registros_meta_idx`).
 */
export async function diasComRegistroNaTransacao(
  tx: Tx,
  patientId: string,
  fuso: string,
  hoje: string,
): Promise<string[]> {
  const inicio = somarDias(hoje, -DIAS_DA_SEQUENCIA);
  const doDiario = await tx.execute<{ dia: string }>(sql`
      select distinct to_char((${diaryEntries.dataHora} at time zone ${fuso})::date, 'YYYY-MM-DD') as dia
      from ${diaryEntries}
      where ${diaryEntries.patientId} = ${patientId}
        and ${diaryEntries.dataHora} >= ((${inicio}::date)::timestamp at time zone ${fuso})`);
  const dasMetas = await tx
    .selectDistinct({ dia: metasRegistros.dia })
    .from(metasRegistros)
    .where(and(eq(metasRegistros.patientId, patientId), gte(metasRegistros.dia, inicio)));
  // CLAUDE.md regra 8: devolve só datas, mas a leitura das tabelas de saúde também é registrada (uma vez por entidade)
  if (doDiario.rows.length)
    await auditRead(tx, { entidade: 'diario', entidadeId: null, patientId });
  if (dasMetas.length) await auditRead(tx, { entidade: 'metas', entidadeId: null, patientId });
  return [...new Set([...doDiario.rows.map((r) => r.dia), ...dasMetas.map((r) => r.dia)])].sort();
}
