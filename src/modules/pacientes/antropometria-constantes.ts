/**
 * PF-B1/F8: constantes sem nenhum import, para o formulário `'use client'` da antropometria
 * importá-las sem puxar `antropometria.ts` (pg, env, auditoria) para o navegador.
 */

export const CIRCUNFERENCIAS = [
  { id: 'braco', rotulo: 'Braço' },
  { id: 'cintura', rotulo: 'Cintura' },
  { id: 'abdome', rotulo: 'Abdome' },
  { id: 'quadril', rotulo: 'Quadril' },
  { id: 'coxa', rotulo: 'Coxa' },
  { id: 'panturrilha', rotulo: 'Panturrilha' },
] as const;
export type CircunferenciaId = (typeof CIRCUNFERENCIAS)[number]['id'];

export const MSG_ANTROPO = {
  data: 'Informe a data da avaliação',
  futuro: 'A data não pode ser no futuro',
  antesDoNascimento: 'A data não pode ser anterior à data de nascimento',
  peso: 'Peso deve estar entre 1 e 400 kg',
  altura: 'Altura deve estar entre 30 e 250 cm',
  circunferencia: 'Circunferência deve estar entre 5 e 300 cm',
  dobra: 'Dobra deve estar entre 1 e 100 mm',
  dobrasFaltando: (n: number) => `Preencha as ${n} dobras para calcular o % de gordura`,
} as const;

/**
 * Plano 21 (spec §9.3, RN-342, AF-D57): as 20 colunas clínicas de `anthropometry` que a versão guarda (o OLD, em
 * `anthropometry_versoes.dados`). `coluna` = nome no banco (o gatilho e as chaves de `dados`); `campo` = chave do Drizzle
 * (a linha travada pelo serviço). São todas as colunas menos as fixas (`id`, `tenant_id`, `patient_id`, `consultation_id`,
 * `created_at`) e as técnicas (`updated_at`, `imc`, gerada) — teste em `src/db/avaliacao-fisica-schema.test.ts`. O gatilho
 * `anthropometry_colunas_fixas` detecta a mudança por diferença, não por esta lista: coluna nova fora daqui também exige versão.
 */
export const COLUNAS_DA_VERSAO: readonly { coluna: string; campo: string }[] = [
  { coluna: 'data', campo: 'data' },
  { coluna: 'peso_kg', campo: 'pesoKg' },
  { coluna: 'altura_cm', campo: 'alturaCm' },
  { coluna: 'circunferencias', campo: 'circunferencias' },
  { coluna: 'dobras_mm', campo: 'dobrasMm' },
  { coluna: 'protocolo', campo: 'protocolo' },
  { coluna: 'densidade', campo: 'densidade' },
  { coluna: 'perc_gordura', campo: 'percGordura' },
  { coluna: 'metodo_composicao', campo: 'metodoComposicao' },
  { coluna: 'fase', campo: 'fase' },
  { coluna: 'idade_gestacional_dias', campo: 'idadeGestacionalDias' },
  { coluna: 'peso_pre_gestacional_kg', campo: 'pesoPreGestacionalKg' },
  { coluna: 'diametros_cm', campo: 'diametrosCm' },
  { coluna: 'bioimpedancia', campo: 'bioimpedancia' },
  { coluna: 'weltman_cm', campo: 'weltmanCm' },
  { coluna: 'altura_joelho_cm', campo: 'alturaJoelhoCm' },
  { coluna: 'altura_estimada', campo: 'alturaEstimada' },
  { coluna: 'peso_estimado', campo: 'pesoEstimado' },
  { coluna: 'observacao', campo: 'observacao' },
  { coluna: 'versao_formulas', campo: 'versaoFormulas' },
];
