import { desc, eq } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { anthropometry, patients } from '@/db/schema';
import { CIRCUNFERENCIAS_DO_APP, type Fase } from '@/modules/pacientes/antropometria-constantes';
import { faseDaAvaliacao, metodoDaAvaliacao } from '@/modules/pacientes/ferramentas-avaliacao';
import { auditRead } from '@/modules/plataforma/audit';

/**
 * Plano 21 (RN-345, AF-D41, AF-D74): o que o portal e a Jornada recebem de uma avaliação, já filtrado pela lista fechada.
 * `percGordura` só de dobras (a opção "Mostrar % de gordura ao paciente" continua no chamador); `pesoKg`/`imc` nulos com
 * peso ou altura estimados, com o peso oculto (RN-203) e — só o IMC — na gestante.
 */
export type AvaliacaoDoPortal = {
  id: string;
  data: string;
  createdAt: Date;
  consultationId: string | null;
  pesoKg: number | null;
  imc: number | null;
  percGordura: number | null;
  fase: Fase;
  circunferencias: Record<string, number>;
};

/** Só as circunferências de `CIRCUNFERENCIAS_DO_APP`, por id exato (nunca por prefixo), e só números. */
function circunferenciasDoApp(todas: Record<string, unknown> | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!todas) return out;
  for (const id of CIRCUNFERENCIAS_DO_APP) {
    const v = todas[id];
    if (typeof v === 'number' && Number.isFinite(v)) out[id] = v;
  }
  return out;
}

/**
 * A única leitura de `anthropometry` do portal e da Jornada: colunas explícitas, filtros no módulo; `semPeso` (RN-203) nem lê
 * peso e IMC. Bioimpedância, diâmetros, Weltman, dobras, densidade, gestação, observação e versões nunca são lidas.
 * Da mais recente para a mais antiga (data, created_at). Na transação de uma sessão de paciente (a RLS restringe às linhas
 * dele); `auditar` grava o `auditRead` de `antropometria` quando devolve linha — um por requisição (RN-367): quem chama
 * duas vezes na mesma requisição audita uma só.
 */
export async function avaliacoesParaOPortalNaTransacao(tx: Tx, patientId: string, o: { semPeso: boolean; auditar: boolean }): Promise<AvaliacaoDoPortal[]> {
  const base = {
    id: anthropometry.id,
    data: anthropometry.data,
    createdAt: anthropometry.createdAt,
    consultationId: anthropometry.consultationId,
    percGordura: anthropometry.percGordura,
    circunferencias: anthropometry.circunferencias,
    protocolo: anthropometry.protocolo,
    metodoComposicao: anthropometry.metodoComposicao,
    fase: anthropometry.fase,
    pesoEstimado: anthropometry.pesoEstimado,
    alturaEstimada: anthropometry.alturaEstimada,
  };
  const ordem = [desc(anthropometry.data), desc(anthropometry.createdAt)] as const;
  const linhas = o.semPeso
    ? (await tx.select(base).from(anthropometry).where(eq(anthropometry.patientId, patientId)).orderBy(...ordem)).map((a) => ({ ...a, pesoKg: null, imc: null }))
    : await tx.select({ ...base, pesoKg: anthropometry.pesoKg, imc: anthropometry.imc }).from(anthropometry).where(eq(anthropometry.patientId, patientId)).orderBy(...ordem);
  if (!linhas.length) return [];
  // o nascimento decide a fase das linhas legadas (RN-338); a gestante não recebe o IMC (RN-345)
  const [p] = await tx.select({ nascimento: patients.dataNascimento }).from(patients).where(eq(patients.id, patientId));
  const nascimento = p?.nascimento ?? null;
  if (o.auditar) await auditRead(tx, { entidade: 'antropometria', entidadeId: null, patientId });
  return linhas.map((a) => {
    const fase = faseDaAvaliacao(a, nascimento);
    const estimado = a.pesoEstimado || a.alturaEstimada;
    return {
      id: a.id,
      data: a.data,
      createdAt: a.createdAt,
      consultationId: a.consultationId,
      pesoKg: estimado ? null : a.pesoKg,
      imc: estimado || fase === 'gestante' ? null : a.imc,
      percGordura: metodoDaAvaliacao(a) === 'dobras' ? a.percGordura : null,
      fase,
      circunferencias: circunferenciasDoApp(a.circunferencias),
    };
  });
}
