/** Alimentos que a biblioteca pode usar, montados do texto dos seeds e do mapa de alergênicos. Sem banco e sem disco. */
import { lerCsv } from '@/lib/csv';
import type { Nutrientes100 } from '@/modules/alimentos/busca';
import { idTaco } from '@/modules/alimentos/taco';
import { idUsda } from '@/modules/alimentos/usda';
import type { MedidaCaseira } from '@/modules/plano-alimentar/tipos';
import { ALERGENICOS, type Alergenico, type Alimento } from './ficha';

/** Spec §3: da USDA, só o leite de vaca líquido (integral e desnatado). */
export const LEITES_USDA = [171265, 171269] as const;

/**
 * Alimentos da TACO de origem animal (ou com tempero pronto que a tabela não detalha) fora dos grupos "Carnes" e
 * "Pescados". Os de "Alimentos preparados" não entram aqui: a receita é desconhecida e o grupo inteiro é recusado em
 * plano vegetariano e vegano.
 */
const DE_ANIMAL_FORA_DO_GRUPO = new Set([
  39, // macarrão instantâneo (sachê de tempero)
  55, 56, // pastel de carne
  502, // geleia de mocotó
  504, 505, // maria mole (gelatina)
  515, // gelatina
]);

export type AlimentoDaBase = {
  id: string;
  nome: string;
  grupo: string;
  porCem: Nutrientes100;
  /** `null`/ausente = sem valor na tabela (a TACO não tem gordura saturada). */
  micros: { sodio_mg: number | null; gordura_saturada_g: number | null; colesterol_mg: number | null };
  medidas: MedidaCaseira[];
  /** `null` = o alimento não está no mapa: nunca presumir que não contém. */
  alergenicos: Alergenico[] | null;
  /** Carne, pescado ou outro derivado de animal abatido. */
  deAnimalAbatido: boolean;
};

export type BaseDeAlimentos = ReadonlyMap<string, AlimentoDaBase>;

export const chaveDoAlimento = (a: Alimento): string => `${a.fonte}:${a.ref}`;

const num = (s: string | undefined): number | null => (s === undefined || s === '' ? null : Number(s));

/** O grupo da TACO completa o mapa (nunca o reduz). */
const DO_GRUPO: Record<string, Alergenico> = { 'Leite e derivados': 'leite', 'Ovos e derivados': 'ovo' };

export function montarBase(textos: { taco: string; usda: string; medidas: string; alergenicos: Record<string, string[]> }): BaseDeAlimentos {
  const medidas = new Map<string, MedidaCaseira[]>();
  for (const m of lerCsv(textos.medidas)) {
    const chave = m.usda_id ? `usda:${m.usda_id}` : `taco:${m.taco_id}`;
    medidas.set(chave, [...(medidas.get(chave) ?? []), { nome: m.nome, plural: m.plural, gramas: Number(m.gramas) }]);
  }

  const base = new Map<string, AlimentoDaBase>();
  const incluir = (chave: string, id: string, l: Record<string, string>, deAnimalAbatido: boolean) => {
    const mapa = textos.alergenicos[chave];
    const doGrupo = DO_GRUPO[l.grupo];
    base.set(chave, {
      id,
      nome: l.nome,
      grupo: l.grupo,
      porCem: { kcal: num(l.kcal), proteinaG: num(l.proteina_g), carboidratoG: num(l.carboidrato_g), lipidioG: num(l.lipidio_g), fibraG: num(l.fibra_g) },
      micros: { sodio_mg: num(l.sodio_mg), gordura_saturada_g: num(l.gordura_saturada_g), colesterol_mg: num(l.colesterol_mg) },
      medidas: medidas.get(chave) ?? [],
      alergenicos: mapa ? ALERGENICOS.filter((a) => a === doGrupo || mapa.includes(a)) : null,
      deAnimalAbatido,
    });
  };
  for (const l of lerCsv(textos.taco)) {
    const n = Number(l.taco_id);
    const pescado = l.grupo === 'Pescados e frutos do mar';
    // o grupo não diz se é peixe ou crustáceo (a TACO não traz moluscos): quem diz é o mapa, que não pode omitir
    const mapa = textos.alergenicos[`taco:${n}`];
    if (pescado && mapa && !mapa.includes('peixe') && !mapa.includes('crustaceos')) {
      throw new Error(`alergenicos.json: taco:${n} é pescado e precisa de "peixe" ou "crustaceos"`);
    }
    incluir(`taco:${n}`, idTaco(n), l, l.grupo === 'Carnes e derivados' || pescado || DE_ANIMAL_FORA_DO_GRUPO.has(n));
  }
  for (const l of lerCsv(textos.usda)) {
    const n = Number(l.fdc_id);
    if ((LEITES_USDA as readonly number[]).includes(n)) incluir(`usda:${n}`, idUsda(n), l, false);
  }

  for (const [chave, lista] of Object.entries(textos.alergenicos)) {
    if (!base.has(chave)) throw new Error(`alergenicos.json: alimento desconhecido ou não permitido: ${chave}`);
    const invalido = lista.find((a) => !(ALERGENICOS as readonly string[]).includes(a));
    if (invalido) throw new Error(`alergenicos.json: alergênico desconhecido em ${chave}: ${invalido}`);
  }
  return base;
}
