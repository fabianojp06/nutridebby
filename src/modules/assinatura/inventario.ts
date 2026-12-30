/**
 * Planos e Cobrança, Entrega 2 (E2-07; Decisão 9): o inventário da conta encerrada — o que seria eliminado, só em
 * contagens. Nada aqui apaga: a eliminação dos dados entra numa entrega própria.
 *
 * Roda no `tx` do contexto `worker` do próprio consultório (o motor, na transação da entrada em `encerrada`): a RLS
 * limita cada contagem ao consultório da sessão, e o filtro por `tenant_id` repete a regra. Só `count(*)` e a soma dos
 * bytes: nenhum nome, nenhum dado de paciente sai daqui (regra 3 do CLAUDE.md).
 */
import { sql } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import type { Inventario } from '@/email/types';

export type { Inventario };

export async function inventarioDoConsultorio(tx: Tx): Promise<Inventario> {
  const r = await tx.execute<{ pacientes: string; consultas: string; arquivos: string; bytes: string; lancamentos: string }>(sql`
    select (select count(*) from patients where tenant_id = app_current_tenant()) as pacientes,
           (select count(*) from appointments where tenant_id = app_current_tenant()) as consultas,
           (select count(*) from stored_files where tenant_id = app_current_tenant()) as arquivos,
           (select coalesce(sum(bytes), 0) from stored_files where tenant_id = app_current_tenant()) as bytes,
           (select count(*) from fin_lancamentos where tenant_id = app_current_tenant()) as lancamentos`);
  const x = r.rows[0];
  return { pacientes: Number(x.pacientes), consultas: Number(x.consultas), arquivos: Number(x.arquivos), bytes: Number(x.bytes), lancamentos: Number(x.lancamentos) };
}
