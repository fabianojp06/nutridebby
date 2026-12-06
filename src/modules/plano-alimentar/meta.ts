import { getDb, type Db } from '@/db/client';
import type { TenantContext } from '@/db/tenant';
import { formatarDataNoFuso } from '@/modules/pacientes/datas';
import { kcal, nomeDaFormula } from '@/modules/pacientes/formulas';
import { listarCalculos, medidasRecentes, MSG_GASTO } from '@/modules/pacientes/gasto-energetico';

/** Plano 21 (AF-D52): `pesoEstimado` para o editor marcar "(estimado)" junto do peso dos g/kg (RN-340). */
export type ContextoPaciente = { pesoKg: number | null; pesoEstimado: boolean; calculos: { id: string; rotulo: string; kcal: number }[] };

/** RN-364 / AF-D29: o objetivo só é oferecido dentro do CHECK `meta_kcal` do editor (Plano 19); fora disso, o GET. */
const META_MIN = 500;
const META_MAX = 10000;

/**
 * Peso para g/kg (D15) e cálculos para "Usar como meta do plano" (RN-364). Com o objetivo gravado entre 500 e 10.000 kcal,
 * oferece a energia para o objetivo ("estimativa"); senão, o GET, como antes. O nome com o ano vem da fonte única
 * (`nomeDaFormula`); kcal inteiros sem separador de milhar (AF-D72). O contrato `{ id, kcal, rotulo }` não muda (CS-334).
 * As duas leituras já são auditadas.
 */
export async function contextoDoPaciente(ctx: TenantContext, patientId: string, fuso: string, db: Db = getDb()): Promise<ContextoPaciente> {
  const [{ pesoKg, pesoEstimado }, calculos] = await Promise.all([medidasRecentes(ctx, patientId, db), listarCalculos(ctx, patientId, db)]);
  return {
    pesoKg,
    pesoEstimado,
    calculos: calculos.map((c) => {
      const formula = nomeDaFormula(c.formula);
      const data = formatarDataNoFuso(c.createdAt, fuso); // data no fuso do tenant (RN-06)
      const objetivo = c.energiaObjetivo === null ? null : kcal(c.energiaObjetivo);
      if (objetivo !== null && objetivo >= META_MIN && objetivo <= META_MAX) return { id: c.id, kcal: objetivo, rotulo: MSG_GASTO.opcaoObjetivo(formula, data, objetivo) };
      return { id: c.id, kcal: kcal(c.get), rotulo: MSG_GASTO.opcaoGet(formula, data, kcal(c.get)) };
    }),
  };
}
