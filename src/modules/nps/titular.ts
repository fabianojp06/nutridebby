import { and, asc, eq, exists, isNotNull, or, sql } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { npsEnvios, patients, type SituacaoNps } from '@/db/schema';

/**
 * PD-135 (RN-NPS-13, RN-NPS-14): a pesquisa de satisfação na LGPD do titular — a seção do `dados.json` (exportação, os dois
 * escopos, contexto `worker`) e o motivo (texto livre, não é prontuário) a nulo na exclusão atendida (sessão `nutri`, com o
 * titular já `bloqueado`), na anonimização e na rede da varredura (`worker`); a nota e as datas ficam. Molde `financeiro/titular.ts`: este arquivo é o único que a LGPD importa do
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
 * RN-NPS-13: na exclusão atendida (sessão `nutri`) e na anonimização (`worker`), DEPOIS do UPDATE que leva o titular a
 * `bloqueado` ou grava `anonimizado_em` (o gatilho nps_envios_regras só deixa anular o motivo com o titular assim): o motivo vai
 * a nulo; a linha fica (o NPS do período não muda).
 */
export async function apagarMotivosDoTitular(tx: Tx, patientId: string): Promise<void> {
  await tx.update(npsEnvios).set({ motivo: null }).where(and(eq(npsEnvios.patientId, patientId), isNotNull(npsEnvios.motivo)));
}

/**
 * A rede de cada varredura (contexto `worker`; imagem antiga no deploy, resposta gravada concorrente com o bloqueio): o motivo de
 * titular `bloqueado` ou anonimizado vai a nulo.
 */
export async function apagarMotivosDosBloqueadosEAnonimizados(tx: Tx): Promise<void> {
  await tx
    .update(npsEnvios)
    .set({ motivo: null })
    .where(
      and(
        isNotNull(npsEnvios.motivo),
        exists(tx.select({ x: sql`1` }).from(patients).where(and(eq(patients.tenantId, npsEnvios.tenantId), eq(patients.id, npsEnvios.patientId), or(eq(patients.status, 'bloqueado'), isNotNull(patients.anonimizadoEm))))),
      ),
    );
}
