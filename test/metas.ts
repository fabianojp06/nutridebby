import { sql } from 'drizzle-orm';
import type { Db } from '@/db/client';
import type { CategoriaMeta, LembreteSugerido, SituacaoMeta } from '@/db/schema';
import type { TenantDeTeste } from './pacientes';

/**
 * Plano 27 (T7b): uma meta gravada pelo contexto vazio do dono (`owner`: o gatilho metas_paciente_regras deixa o '' livre),
 * com o início e o fim que o teste quiser — também no passado, que `atribuirMeta` recusa (US-528). `situacao` diferente de
 * `ativa` vira um UPDATE depois do INSERT (o gatilho grava `encerrada_em`). Devolve o id.
 */
export async function metaNoBanco(
  owner: Db,
  T: TenantDeTeste,
  patientId: string,
  m: { inicio: string; fim?: string | null; titulo?: string; comoFazer?: string | null; categoria?: CategoriaMeta; lembreteSugerido?: LembreteSugerido | null; situacao?: SituacaoMeta },
): Promise<string> {
  const r = await owner.execute(sql`
    insert into metas_paciente (tenant_id, patient_id, titulo, como_fazer, categoria, lembrete_sugerido, inicio, fim, criado_por)
    values (${T.tenantId}, ${patientId}, ${m.titulo ?? 'Beber 2 L de água por dia'}, ${m.comoFazer ?? null}, ${m.categoria ?? 'agua'},
            ${m.lembreteSugerido ?? null}, ${m.inicio}, ${m.fim ?? null}, ${T.nutriId})
    returning id`);
  const id = String((r.rows[0] as { id: string }).id);
  if (m.situacao && m.situacao !== 'ativa') await owner.execute(sql`update metas_paciente set situacao = ${m.situacao} where id = ${id}`);
  return id;
}

/** O registro do dia (contexto vazio do dono: qualquer dia, sem o gatilho do paciente). */
export async function registroNoBanco(owner: Db, T: TenantDeTeste, patientId: string, metaId: string, dia: string, cumprida: boolean): Promise<void> {
  await owner.execute(sql`insert into metas_registros (tenant_id, patient_id, meta_id, dia, cumprida) values (${T.tenantId}, ${patientId}, ${metaId}, ${dia}, ${cumprida})`);
}
