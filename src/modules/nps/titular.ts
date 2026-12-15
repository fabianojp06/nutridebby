import { and, asc, eq, exists, isNotNull, sql } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { npsEnvios, patients, type SituacaoNps } from '@/db/schema';

/**
 * PD-135 (RN-NPS-13, RN-NPS-14): a pesquisa de satisfação na LGPD do titular, no contexto `worker` — a seção do `dados.json`
 * (exportação, os dois escopos) e a anonimização (o motivo, texto livre, vai a nulo; a nota e as datas ficam, sem
 * identificar: o titular já está anonimizado). Molde `financeiro/titular.ts`: este arquivo é o único que a LGPD importa do
 * módulo (fora do grafo da IA, guarda em fora-da-ia.test.ts).
 */

export type PesquisaExportada = {
  situacao: SituacaoNps;
  enviadaEm: string;
  expiraEm: string;
  nota: number | null;
  motivo: string | null;
  respondidaEm: string | null;
  dispensadaEm: string | null;
};

/** RN-NPS-14: as pesquisas do titular, da mais antiga à mais nova (nenhum id interno, nenhuma consulta). */
export async function pesquisasParaExportacao(tx: Tx, patientId: string): Promise<PesquisaExportada[]> {
  const r = await tx.select().from(npsEnvios).where(eq(npsEnvios.patientId, patientId)).orderBy(asc(npsEnvios.enviadoEm), asc(npsEnvios.id));
  return r.map((e) => ({
    situacao: e.status,
    enviadaEm: e.enviadoEm.toISOString(),
    expiraEm: e.expiraEm.toISOString(),
    nota: e.nota,
    motivo: e.motivo,
    respondidaEm: e.respondidoEm?.toISOString() ?? null,
    dispensadaEm: e.dispensadoEm?.toISOString() ?? null,
  }));
}

/**
 * RN-NPS-13: na transação da anonimização, DEPOIS do UPDATE que grava `anonimizado_em` (o gatilho nps_envios_regras só deixa
 * o `worker` anular o motivo com o titular já anonimizado): o motivo vai a nulo; a linha fica (o NPS do período não muda).
 */
export async function anonimizarPesquisasDoTitular(tx: Tx, patientId: string): Promise<void> {
  await tx.update(npsEnvios).set({ motivo: null }).where(and(eq(npsEnvios.patientId, patientId), isNotNull(npsEnvios.motivo)));
}

/** A rede de cada varredura (imagem antiga no deploy, resposta concorrente): o motivo de titular já anonimizado vai a nulo. */
export async function anonimizarPesquisasDosAnonimizados(tx: Tx): Promise<void> {
  await tx
    .update(npsEnvios)
    .set({ motivo: null })
    .where(
      and(
        isNotNull(npsEnvios.motivo),
        exists(tx.select({ x: sql`1` }).from(patients).where(and(eq(patients.tenantId, npsEnvios.tenantId), eq(patients.id, npsEnvios.patientId), isNotNull(patients.anonimizadoEm)))),
      ),
    );
}
