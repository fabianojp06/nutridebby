import { describe, expect, it } from 'vitest';
import { comItem } from '../../../test/formulas';
import { MSG_ANTROPO } from './antropometria-constantes';
import { classificarImc, faixaDePesoPeloImc, rcq, REFERENCIAS, superficieCorporal } from './ferramentas-avaliacao';
import { calcularComposicao, FRACIONAMENTO, fracionamento, PROTOCOLOS, WELTMAN } from './formulas-composicao';
import {
  ATIVIDADES,
  calcularGasto,
  FAIXAS_DA_FORMULA,
  FATORES_INJURIA,
  FORMULAS,
  NIVEIS_ATIVIDADE,
  parcelaAtividades,
  REGRA_DE_BOLSO,
  TETO_FATOR_COM_ATIVIDADES,
  type DadosGasto,
  type DefFormula,
} from './formulas-gasto';

/**
 * Portão por fórmula (AF-D34, C-332, CS-331): TODO item com `validada: true` tem aqui o exemplo do artigo (ou do Apêndice A
 * da spec do MVP, para as que nasceram validadas), com a fonte, e o exemplo passa com tolerância de 0,01 na unidade do
 * artigo. Ligar um item = PR de uma linha (`validada: true`) + a entrada dele neste mapa. Sem a entrada, o teste falha com
 * o id. Chaves: `protocolos/<id>:<sexo>`, `weltman:<sexo>`, `fracionamento:<sexo>` — um exemplo por sexo, porque os
 * coeficientes mudam com o sexo — e `ferramentas/<id>` (T3, `REFERENCIAS`: um exemplo por ferramenta; a que muda com o sexo
 * leva os dois no `calcular`, que devolve a lista de valores na ordem de `esperado`). (T3 e T9 acrescentam `REFERENCIAS`, `FORMULAS`, `ATIVIDADES`, `FATORES_INJURIA` e
 * `REGRA_DE_BOLSO` a este arquivo.)
 *
 * T9 (gasto): a chave segue o que muda o coeficiente (revisão da T9, T9-1) — `formulas/<id>` mais `:<sexo>` (fórmula que usa
 * o sexo), `:<faixa>` (faixa etária com coeficientes próprios, `FAIXAS_DA_FORMULA`: `18-29`, `30-59`, `60+`) e `:<nivel>`
 * (nível de atividade do EER, uma equação ou um PA por nível), e `formulas/<id>:gestacao` (o acréscimo do trimestre do EER
 * da gestação; o `calcular` devolve os três acréscimos), pelo `calcularGasto`; `atividades/<id>` (o MET do Compêndio, com o código da atividade na fonte),
 * `atividades/teto` (o teto do fator de atividade com atividades, RN-360), `injuria/<codigo>` (a faixa `[min, max]` do
 * motivo) e `regra_de_bolso` (as faixas, em kcal por kg, na ordem da lista).
 */
type Exemplo =
  | { tipo: 'composicao'; fonte: string; entrada: Parameters<typeof calcularComposicao>[0]; esperado: { densidade?: number; percGordura: number } }
  | {
      tipo: 'fracionamento';
      fonte: string;
      entrada: Parameters<typeof fracionamento>[0];
      esperado: { massaGorda: number; massaOssea: number; massaResidual: number; massaMuscular: number };
    }
  | { tipo: 'ferramenta'; fonte: string; calcular: () => readonly (number | null)[]; esperado: readonly number[] }
  | { tipo: 'gasto'; fonte: string; calcular: () => readonly (number | null)[]; esperado: readonly number[] };

const APENDICE_A = 'Apêndice A da spec do MVP (docs/superpowers/specs/2026-09-27-nutridebby-mvp-design.md), casos obrigatórios';

/** TMB pelo caminho novo (`calcularGasto`, fator 1): o exemplo do Apêndice A é de TMB. */
const tmbDe = (id: (typeof FORMULAS)[number]['id'], d: Pick<DadosGasto, 'sexo' | 'pesoKg' | 'alturaCm' | 'idade'>): (number | null)[] => {
  const r = calcularGasto(id, { ...d, mlgKg: null, nivel: null, fase: 'adulto', idadeGestacionalDias: null, imc: null }, { fator: 1, atividadesKcal: 0, injuria: null });
  return [r.ok ? r.tmb : null];
};

/** TMB (kcal) pelo caminho novo, fator 1, de uma fórmula com MLG ou sem (os exemplos das fórmulas ligadas em 13/12/2026). */
const tmbGasto = (id: (typeof FORMULAS)[number]['id'], d: Pick<DadosGasto, 'sexo' | 'pesoKg' | 'alturaCm' | 'idade' | 'mlgKg'>): (number | null)[] => {
  const r = calcularGasto(id, { ...d, nivel: null, fase: 'adulto', idadeGestacionalDias: null, imc: null }, { fator: 1, atividadesKcal: 0, injuria: null });
  return [r.ok ? r.tmb : null];
};

/** EER (GET direto, kcal) de um nível. */
const eerGasto = (id: 'eer_2005' | 'eer_2023', d: Pick<DadosGasto, 'sexo' | 'pesoKg' | 'alturaCm' | 'idade'> & { nivel: DadosGasto['nivel'] }): (number | null)[] => {
  const r = calcularGasto(id, { ...d, mlgKg: null, fase: 'adulto', idadeGestacionalDias: null, imc: null }, { fator: null, atividadesKcal: 0, injuria: null });
  return [r.ok ? r.get : null];
};

/** EER/IOM (2005) da gestante (mulher de 60 kg, 165 cm, 35 anos, ativa) em 10, 20 e 30 semanas: os três acréscimos. */
const eerGestacao = (): (number | null)[] =>
  [70, 140, 210].map((dias) => {
    const r = calcularGasto('eer_2005', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, mlgKg: null, nivel: 'ativo', fase: 'gestante', idadeGestacionalDias: dias, imc: null }, { fator: null, atividadesKcal: 0, injuria: null });
    return r.ok ? r.get : null;
  });

/** O MET da lista e a parcela líquida de 60 min por dia, 7 dias por semana, para 70 kg. */
const atividade = (id: string): (number | null)[] => {
  const a = ATIVIDADES.find((x) => x.id === id);
  if (!a) throw new Error(`atividade ${id} não existe`);
  return [a.met, parcelaAtividades(70, [{ met: a.met, minutosDia: 60, diasSemana: 7 }])];
};

/** O teto da lista e o GET do Mifflin (homem, 70 kg, 175 cm, 30 anos) com o fator no teto. */
const tetoDoFator = (): (number | null)[] => {
  const r = calcularGasto('mifflin', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, mlgKg: null, nivel: null, fase: 'adulto', idadeGestacionalDias: null, imc: null }, { fator: TETO_FATOR_COM_ATIVIDADES.valor, atividadesKcal: 0, injuria: null });
  return [TETO_FATOR_COM_ATIVIDADES.valor, r.ok ? r.get : null];
};

/** As 7 dobras somando 100 mm (a mesma montagem de `formulas.test.ts`). */
const SETE_100 = { peitoral: 16, axilar_media: 14, triceps: 14, subescapular: 14, abdominal: 14, suprailiaca: 14, coxa: 14 };

const ORDEM_FAIXAS: readonly string[] = Object.values(MSG_ANTROPO.faixasImc);

const EXEMPLOS_DO_ARTIGO: Record<string, Exemplo> = {
  // Jackson e Pollock (1978), Br J Nutr 40:497–504; Siri (1961). Homem, 30 anos, S = 50 mm → D 1,06432 → 15,08 %.
  'protocolos/jp3:M': {
    tipo: 'composicao',
    fonte: `${APENDICE_A}: homem, 30 anos, S (3 dobras) = 50 mm → D = 1,06432 → 15,08 %`,
    entrada: { metodo: 'dobras', protocolo: 'jp3', sexo: 'M', idade: 30, pesoKg: 70, alturaCm: 175, dobras: { peitoral: 15, abdominal: 20, coxa: 15 } },
    esperado: { densidade: 1.06432, percGordura: 15.08 },
  },
  // Jackson, Pollock e Ward (1980), Med Sci Sports Exerc 12:175–181; Siri (1961). Mulher, 35 anos, S = 60 mm → D 1,04333 → 24,44 %.
  'protocolos/jp3:F': {
    tipo: 'composicao',
    fonte: `${APENDICE_A}: mulher, 35 anos, S (3 dobras) = 60 mm → D = 1,04333 → 24,44 %`,
    entrada: { metodo: 'dobras', protocolo: 'jp3', sexo: 'F', idade: 35, pesoKg: 60, alturaCm: 165, dobras: { triceps: 20, suprailiaca: 20, coxa: 20 } },
    esperado: { densidade: 1.04333, percGordura: 24.44 },
  },
  // Jackson e Pollock (1978). O Apêndice A traz os coeficientes do JP 7, mas não um exemplo: o valor é o de `formulas.test.ts`,
  // calculado com os coeficientes do apêndice. O exemplo do artigo entra na P-08 (AF-P1).
  'protocolos/jp7:M': {
    tipo: 'composicao',
    fonte: `${APENDICE_A} (coeficientes do JP 7): homem, 30 anos, S (7 dobras) = 100 mm → 14,63 %`,
    entrada: { metodo: 'dobras', protocolo: 'jp7', sexo: 'M', idade: 30, pesoKg: 70, alturaCm: 175, dobras: SETE_100 },
    esperado: { percGordura: 14.63 },
  },
  // Jackson, Pollock e Ward (1980). Idem: calculado com os coeficientes do Apêndice A; o exemplo do artigo entra na P-08.
  'protocolos/jp7:F': {
    tipo: 'composicao',
    fonte: `${APENDICE_A} (coeficientes do JP 7): mulher, 35 anos, S (7 dobras) = 100 mm → 20,92 %`,
    entrada: { metodo: 'dobras', protocolo: 'jp7', sexo: 'F', idade: 35, pesoKg: 60, alturaCm: 165, dobras: SETE_100 },
    esperado: { percGordura: 20.92 },
  },
  // Harris e Benedict (1919), Carnegie Institution of Washington, publicação 279. Mulher 60 kg, 165 cm, 35 anos → 1370,47 pela
  // fórmula do Apêndice A (o apêndice escreve 1370,5 — P-08; ver formulas.test.ts).
  'formulas/harris_benedict:F': {
    tipo: 'gasto',
    fonte: `${APENDICE_A}: mulher, 60 kg, 165 cm, 35 anos → 1370,47 kcal`,
    calcular: () => tmbDe('harris_benedict', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35 }),
    esperado: [1370.47],
  },
  // Harris e Benedict (1919). O Apêndice A traz os coeficientes do homem, mas não um exemplo: o valor é o de `formulas.test.ts`,
  // calculado com os coeficientes do apêndice. O exemplo do artigo entra na P-08 (AF-P1).
  'formulas/harris_benedict:M': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes do homem): homem, 70 kg, 175 cm, 30 anos → 1701,85 kcal`,
    calcular: () => tmbDe('harris_benedict', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30 }),
    esperado: [1701.85],
  },
  // Mifflin et al. (1990), Am J Clin Nutr 51:241–247.
  'formulas/mifflin:M': {
    tipo: 'gasto',
    fonte: `${APENDICE_A}: homem, 70 kg, 175 cm, 30 anos → 1648,75 kcal`,
    calcular: () => tmbDe('mifflin', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30 }),
    esperado: [1648.75],
  },
  'formulas/mifflin:F': {
    tipo: 'gasto',
    fonte: `${APENDICE_A}: mulher, 60 kg, 165 cm, 35 anos → 1295,25 kcal`,
    calcular: () => tmbDe('mifflin', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35 }),
    esperado: [1295.25],
  },
  // FAO/WHO/UNU (1985), WHO Technical Report Series 724. Uma equação por sexo e faixa etária: o Apêndice A só traz o exemplo
  // da mulher de 30 a 59 anos; as outras 5 são calculadas com os coeficientes do apêndice (como o JP 7). O exemplo do
  // relatório entra na P-08 (AF-P1).
  'formulas/fao_oms:M:18-29': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes do homem, 18 a 29 anos): homem, 70 kg, 25 anos → 15,3 × 70 + 679 = 1750 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 25 }),
    esperado: [1750],
  },
  'formulas/fao_oms:M:30-59': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes do homem, 30 a 59 anos): homem, 70 kg, 30 anos → 11,6 × 70 + 879 = 1691 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30 }),
    esperado: [1691],
  },
  'formulas/fao_oms:M:60+': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes do homem, 60 anos ou mais): homem, 70 kg, 65 anos → 13,5 × 70 + 487 = 1432 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 65 }),
    esperado: [1432],
  },
  'formulas/fao_oms:F:18-29': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes da mulher, 18 a 29 anos): mulher, 60 kg, 29 anos → 14,7 × 60 + 496 = 1378 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 29 }),
    esperado: [1378],
  },
  'formulas/fao_oms:F:30-59': {
    tipo: 'gasto',
    fonte: `${APENDICE_A}: mulher, 60 kg, 35 anos → 1351,0 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35 }),
    esperado: [1351],
  },
  'formulas/fao_oms:F:60+': {
    tipo: 'gasto',
    fonte: `${APENDICE_A} (coeficientes da mulher, 60 anos ou mais): mulher, 60 kg, 65 anos → 10,5 × 60 + 596 = 1226 kcal`,
    calcular: () => tmbDe('fao_oms', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 65 }),
    esperado: [1226],
  },
  // ——— Ligação de 13/12/2026 (clínica da Debby de acordo, P-08/AF-P1): cada exemplo abaixo é o do artigo ou, onde o artigo não
  // traz número, o caso DERIVADO da equação publicada, calculado à parte (sem chamar `calcularGasto`) e dito na fonte.

  'formulas/fao_oms_2001:M:18-29': {
    tipo: 'gasto',
    fonte: `FAO/WHO/UNU (2004), Human energy requirements, FNTRS 1, tabela 5.2 (equações de Schofield só com o peso, em kcal/dia; fao.org/4/y5686e/y5686e07.htm). O relatório não traz exemplo numérico de TMB: o caso é DERIVADO da equação publicada: homem, 70 kg, 25 anos → 15.057 × 70 + 692.2 = 1746.190 kcal`,
    calcular: () => tmbGasto('fao_oms_2001', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 25, mlgKg: null }),
    esperado: [1746.190],
  },
  'formulas/fao_oms_2001:M:30-59': {
    tipo: 'gasto',
    fonte: `FAO/WHO/UNU (2004), Human energy requirements, FNTRS 1, tabela 5.2 (equações de Schofield só com o peso, em kcal/dia; fao.org/4/y5686e/y5686e07.htm). O relatório não traz exemplo numérico de TMB: o caso é DERIVADO da equação publicada: homem, 70 kg, 45 anos → 11.472 × 70 + 873.1 = 1676.140 kcal`,
    calcular: () => tmbGasto('fao_oms_2001', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 45, mlgKg: null }),
    esperado: [1676.140],
  },
  'formulas/fao_oms_2001:M:60+': {
    tipo: 'gasto',
    fonte: `FAO/WHO/UNU (2004), Human energy requirements, FNTRS 1, tabela 5.2 (equações de Schofield só com o peso, em kcal/dia; fao.org/4/y5686e/y5686e07.htm). O relatório não traz exemplo numérico de TMB: o caso é DERIVADO da equação publicada: homem, 70 kg, 65 anos → 11.711 × 70 + 587.7 = 1407.470 kcal`,
    calcular: () => tmbGasto('fao_oms_2001', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 65, mlgKg: null }),
    esperado: [1407.470],
  },
  'formulas/fao_oms_2001:F:18-29': {
    tipo: 'gasto',
    fonte: `FAO/WHO/UNU (2004), Human energy requirements, FNTRS 1, tabela 5.2 (equações de Schofield só com o peso, em kcal/dia; fao.org/4/y5686e/y5686e07.htm). O relatório não traz exemplo numérico de TMB: o caso é DERIVADO da equação publicada: mulher, 60 kg, 25 anos → 14.818 × 60 + 486.6 = 1375.680 kcal`,
    calcular: () => tmbGasto('fao_oms_2001', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 25, mlgKg: null }),
    esperado: [1375.680],
  },
  'formulas/fao_oms_2001:F:30-59': {
    tipo: 'gasto',
    fonte: `FAO/WHO/UNU (2004), Human energy requirements, FNTRS 1, tabela 5.2 (equações de Schofield só com o peso, em kcal/dia; fao.org/4/y5686e/y5686e07.htm). O relatório não traz exemplo numérico de TMB: o caso é DERIVADO da equação publicada: mulher, 60 kg, 45 anos → 8.126 × 60 + 845.6 = 1333.160 kcal`,
    calcular: () => tmbGasto('fao_oms_2001', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 45, mlgKg: null }),
    esperado: [1333.160],
  },
  'formulas/fao_oms_2001:F:60+': {
    tipo: 'gasto',
    fonte: `FAO/WHO/UNU (2004), Human energy requirements, FNTRS 1, tabela 5.2 (equações de Schofield só com o peso, em kcal/dia; fao.org/4/y5686e/y5686e07.htm). O relatório não traz exemplo numérico de TMB: o caso é DERIVADO da equação publicada: mulher, 60 kg, 65 anos → 9.082 × 60 + 658.5 = 1203.420 kcal`,
    calcular: () => tmbGasto('fao_oms_2001', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 65, mlgKg: null }),
    esperado: [1203.420],
  },

  'formulas/katch_mcardle': {
    tipo: 'gasto',
    fonte: `McArdle, Katch e Katch, Exercise Physiology (equação 370 + 21,6 × MLG em kg, kcal/dia; o livro não estava acessível, a equação foi conferida em artigo revisado por pares que a reproduz: PMC5477436, estudo com levantadores de peso indianos). Sem exemplo numérico publicado: o caso é DERIVADO da equação: MLG de 60 kg → 370 + 21,6 × 60 = 1666 kcal`,
    calcular: () => tmbGasto('katch_mcardle', { sexo: 'M', pesoKg: 80, alturaCm: 175, idade: 30, mlgKg: 60 }),
    esperado: [1666],
  },

  'formulas/tinsley_mlg': {
    tipo: 'gasto',
    fonte: `Tinsley, Graybeal e Moore (2019), Appl Physiol Nutr Metab 44:397–406, resumo (PubMed 30240568): RMR (kcal/dia) = 25,9 × MFL (kg) + 284. O resumo não traz exemplo numérico: o caso é DERIVADO da equação: MLG de 60 kg → 25,9 × 60 + 284 = 1838 kcal`,
    calcular: () => tmbGasto('tinsley_mlg', { sexo: 'M', pesoKg: 80, alturaCm: 175, idade: 30, mlgKg: 60 }),
    esperado: [1838],
  },

  'formulas/tinsley_peso': {
    tipo: 'gasto',
    fonte: `Tinsley, Graybeal e Moore (2019), Appl Physiol Nutr Metab 44:397–406, resumo (PubMed 30240568): RMR (kcal/dia) = 24,8 × peso (kg) + 10. O resumo não traz exemplo numérico: o caso é DERIVADO da equação: 70 kg → 24,8 × 70 + 10 = 1746 kcal`,
    calcular: () => tmbGasto('tinsley_peso', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, mlgKg: null }),
    esperado: [1746],
  },

  'formulas/eer_2005:M:sedentario': {
    tipo: 'gasto',
    fonte: `IOM (2005), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, com os coeficientes de atividade física (PA) por nível (reproduzidos em PMC6548704 e em Nutrients 2025; a Tabela do relatório não estava acessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação: homem, 70 kg, 175 cm, 30 anos, sedentario → 662 − 9,53 × 30 + 1 × (15,91 × 70 + 539,6 × 1.75) = 2434.100 kcal`,
    calcular: () => eerGasto('eer_2005', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, nivel: 'sedentario' }),
    esperado: [2434.100],
  },
  'formulas/eer_2005:M:pouco_ativo': {
    tipo: 'gasto',
    fonte: `IOM (2005), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, com os coeficientes de atividade física (PA) por nível (reproduzidos em PMC6548704 e em Nutrients 2025; a Tabela do relatório não estava acessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação: homem, 70 kg, 175 cm, 30 anos, pouco ativo → 662 − 9,53 × 30 + 1,11 × (15,91 × 70 + 539,6 × 1.75) = 2660.480 kcal`,
    calcular: () => eerGasto('eer_2005', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, nivel: 'pouco_ativo' }),
    esperado: [2660.480],
  },
  'formulas/eer_2005:M:ativo': {
    tipo: 'gasto',
    fonte: `IOM (2005), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, com os coeficientes de atividade física (PA) por nível (reproduzidos em PMC6548704 e em Nutrients 2025; a Tabela do relatório não estava acessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação: homem, 70 kg, 175 cm, 30 anos, ativo → 662 − 9,53 × 30 + 1,25 × (15,91 × 70 + 539,6 × 1.75) = 2948.600 kcal`,
    calcular: () => eerGasto('eer_2005', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, nivel: 'ativo' }),
    esperado: [2948.600],
  },
  'formulas/eer_2005:M:muito_ativo': {
    tipo: 'gasto',
    fonte: `IOM (2005), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, com os coeficientes de atividade física (PA) por nível (reproduzidos em PMC6548704 e em Nutrients 2025; a Tabela do relatório não estava acessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação: homem, 70 kg, 175 cm, 30 anos, muito ativo → 662 − 9,53 × 30 + 1,48 × (15,91 × 70 + 539,6 × 1.75) = 3421.940 kcal`,
    calcular: () => eerGasto('eer_2005', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, nivel: 'muito_ativo' }),
    esperado: [3421.940],
  },
  'formulas/eer_2005:F:sedentario': {
    tipo: 'gasto',
    fonte: `IOM (2005), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, com os coeficientes de atividade física (PA) por nível (reproduzidos em PMC6548704 e em Nutrients 2025; a Tabela do relatório não estava acessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação: mulher, 60 kg, 165 cm, 35 anos, sedentario → 354 − 6,91 × 35 + 1 × (9,36 × 60 + 726 × 1.65) = 1871.650 kcal`,
    calcular: () => eerGasto('eer_2005', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, nivel: 'sedentario' }),
    esperado: [1871.650],
  },
  'formulas/eer_2005:F:pouco_ativo': {
    tipo: 'gasto',
    fonte: `IOM (2005), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, com os coeficientes de atividade física (PA) por nível (reproduzidos em PMC6548704 e em Nutrients 2025; a Tabela do relatório não estava acessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação: mulher, 60 kg, 165 cm, 35 anos, pouco ativo → 354 − 6,91 × 35 + 1,12 × (9,36 × 60 + 726 × 1.65) = 2082.790 kcal`,
    calcular: () => eerGasto('eer_2005', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, nivel: 'pouco_ativo' }),
    esperado: [2082.790],
  },
  'formulas/eer_2005:F:ativo': {
    tipo: 'gasto',
    fonte: `IOM (2005), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, com os coeficientes de atividade física (PA) por nível (reproduzidos em PMC6548704 e em Nutrients 2025; a Tabela do relatório não estava acessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação: mulher, 60 kg, 165 cm, 35 anos, ativo → 354 − 6,91 × 35 + 1,27 × (9,36 × 60 + 726 × 1.65) = 2346.715 kcal`,
    calcular: () => eerGasto('eer_2005', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, nivel: 'ativo' }),
    esperado: [2346.715],
  },
  'formulas/eer_2005:F:muito_ativo': {
    tipo: 'gasto',
    fonte: `IOM (2005), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, com os coeficientes de atividade física (PA) por nível (reproduzidos em PMC6548704 e em Nutrients 2025; a Tabela do relatório não estava acessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação: mulher, 60 kg, 165 cm, 35 anos, muito ativo → 354 − 6,91 × 35 + 1,45 × (9,36 × 60 + 726 × 1.65) = 2663.425 kcal`,
    calcular: () => eerGasto('eer_2005', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, nivel: 'muito_ativo' }),
    esperado: [2663.425],
  },
  'formulas/eer_2005:gestacao': {
    tipo: 'gasto',
    fonte: `IOM (2005), EER da gestação = EER da não gestante + acréscimo (1º trimestre 0; 2º, 340 kcal/dia; 3º, 452 kcal/dia), conferido no relatório do IOM de 2009 (Weight Gain During Pregnancy: Reexamining the Guidelines, NAP). Mulher, 60 kg, 165 cm, 35 anos, ativa: EER 2346.715 + 0, + 340, + 452 → 2346.715, 2686.715, 2798.715 kcal`,
    calcular: () => eerGestacao(),
    esperado: [2346.715, 2686.715, 2798.715],
  },

  'formulas/eer_2023:M:sedentario': {
    tipo: 'gasto',
    fonte: `NASEM (2023), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, uma por sexo e nível (conferidas na tabela de Nutrients 2025, 17:2386, PMC12300914, adaptada do relatório, e em MDPI 5(1):15; o relatório estava inacessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação (altura em cm): homem, 70 kg, 175 cm, 30 anos, sedentario → 2552.670 kcal`,
    calcular: () => eerGasto('eer_2023', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, nivel: 'sedentario' }),
    esperado: [2552.670],
  },
  'formulas/eer_2023:M:pouco_ativo': {
    tipo: 'gasto',
    fonte: `NASEM (2023), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, uma por sexo e nível (conferidas na tabela de Nutrients 2025, 17:2386, PMC12300914, adaptada do relatório, e em MDPI 5(1):15; o relatório estava inacessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação (altura em cm): homem, 70 kg, 175 cm, 30 anos, pouco ativo → 2754.870 kcal`,
    calcular: () => eerGasto('eer_2023', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, nivel: 'pouco_ativo' }),
    esperado: [2754.870],
  },
  'formulas/eer_2023:M:ativo': {
    tipo: 'gasto',
    fonte: `NASEM (2023), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, uma por sexo e nível (conferidas na tabela de Nutrients 2025, 17:2386, PMC12300914, adaptada do relatório, e em MDPI 5(1):15; o relatório estava inacessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação (altura em cm): homem, 70 kg, 175 cm, 30 anos, ativo → 2934.620 kcal`,
    calcular: () => eerGasto('eer_2023', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, nivel: 'ativo' }),
    esperado: [2934.620],
  },
  'formulas/eer_2023:M:muito_ativo': {
    tipo: 'gasto',
    fonte: `NASEM (2023), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, uma por sexo e nível (conferidas na tabela de Nutrients 2025, 17:2386, PMC12300914, adaptada do relatório, e em MDPI 5(1):15; o relatório estava inacessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação (altura em cm): homem, 70 kg, 175 cm, 30 anos, muito ativo → 3226.670 kcal`,
    calcular: () => eerGasto('eer_2023', { sexo: 'M', pesoKg: 70, alturaCm: 175, idade: 30, nivel: 'muito_ativo' }),
    esperado: [3226.670],
  },
  'formulas/eer_2023:F:sedentario': {
    tipo: 'gasto',
    fonte: `NASEM (2023), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, uma por sexo e nível (conferidas na tabela de Nutrients 2025, 17:2386, PMC12300914, adaptada do relatório, e em MDPI 5(1):15; o relatório estava inacessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação (altura em cm): mulher, 60 kg, 165 cm, 35 anos, sedentario → 1985.950 kcal`,
    calcular: () => eerGasto('eer_2023', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, nivel: 'sedentario' }),
    esperado: [1985.950],
  },
  'formulas/eer_2023:F:pouco_ativo': {
    tipo: 'gasto',
    fonte: `NASEM (2023), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, uma por sexo e nível (conferidas na tabela de Nutrients 2025, 17:2386, PMC12300914, adaptada do relatório, e em MDPI 5(1):15; o relatório estava inacessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação (altura em cm): mulher, 60 kg, 165 cm, 35 anos, pouco ativo → 2147.820 kcal`,
    calcular: () => eerGasto('eer_2023', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, nivel: 'pouco_ativo' }),
    esperado: [2147.820],
  },
  'formulas/eer_2023:F:ativo': {
    tipo: 'gasto',
    fonte: `NASEM (2023), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, uma por sexo e nível (conferidas na tabela de Nutrients 2025, 17:2386, PMC12300914, adaptada do relatório, e em MDPI 5(1):15; o relatório estava inacessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação (altura em cm): mulher, 60 kg, 165 cm, 35 anos, ativo → 2284.400 kcal`,
    calcular: () => eerGasto('eer_2023', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, nivel: 'ativo' }),
    esperado: [2284.400],
  },
  'formulas/eer_2023:F:muito_ativo': {
    tipo: 'gasto',
    fonte: `NASEM (2023), Dietary Reference Intakes for Energy, equações de EER de adultos de 19 anos ou mais, uma por sexo e nível (conferidas na tabela de Nutrients 2025, 17:2386, PMC12300914, adaptada do relatório, e em MDPI 5(1):15; o relatório estava inacessível). Sem exemplo numérico publicado: o caso é DERIVADO da equação (altura em cm): mulher, 60 kg, 165 cm, 35 anos, muito ativo → 2516.630 kcal`,
    calcular: () => eerGasto('eer_2023', { sexo: 'F', pesoKg: 60, alturaCm: 165, idade: 35, nivel: 'muito_ativo' }),
    esperado: [2516.630],
  },

  'atividades/caminhada_moderada': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 17190 "walking, 2.8 to 3.2 mph, level, moderate pace, firm surface" = 3,5 MET. Parcela líquida DERIVADA (RN-360): (3,5 − 1) × 70 kg × 60/60 × 7/7 = 175 kcal/dia`,
    calcular: () => atividade('caminhada_moderada'),
    esperado: [3.5, 175.0000],
  },

  'atividades/caminhada_rapida': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 17200 "walking, 3.5 mph, level, brisk, firm surface, walking for exercise" = 4,3 MET. Parcela líquida DERIVADA (RN-360): (4,3 − 1) × 70 kg × 60/60 × 7/7 = 231 kcal/dia`,
    calcular: () => atividade('caminhada_rapida'),
    esperado: [4.3, 231.0000],
  },

  'atividades/corrida_8': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 12030 "running, 5 mph (12 min/mile)" = 8,3 MET. Parcela líquida DERIVADA (RN-360): (8,3 − 1) × 70 kg × 60/60 × 7/7 = 511 kcal/dia`,
    calcular: () => atividade('corrida_8'),
    esperado: [8.3, 511.0000],
  },

  'atividades/corrida_9_7': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 12050 "running, 6 mph (10 min/mile)" = 9,8 MET. Parcela líquida DERIVADA (RN-360): (9,8 − 1) × 70 kg × 60/60 × 7/7 = 616 kcal/dia`,
    calcular: () => atividade('corrida_9_7'),
    esperado: [9.8, 616.0000],
  },

  'atividades/ciclismo_lazer': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 01020 "bicycling, 10-11.9 mph, leisure, slow, light effort" = 6,8 MET. Parcela líquida DERIVADA (RN-360): (6,8 − 1) × 70 kg × 60/60 × 7/7 = 406 kcal/dia`,
    calcular: () => atividade('ciclismo_lazer'),
    esperado: [6.8, 406.0000],
  },

  'atividades/bicicleta_ergometrica': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 02010 "bicycling, stationary, general" = 7,0 MET. Parcela líquida DERIVADA (RN-360): (7,0 − 1) × 70 kg × 60/60 × 7/7 = 420 kcal/dia`,
    calcular: () => atividade('bicicleta_ergometrica'),
    esperado: [7.0, 420.0000],
  },

  'atividades/musculacao': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 02054 "resistance (weight) training, multiple exercises, 8-15 repetitions at varied resistance" = 3,5 MET. Parcela líquida DERIVADA (RN-360): (3,5 − 1) × 70 kg × 60/60 × 7/7 = 175 kcal/dia`,
    calcular: () => atividade('musculacao'),
    esperado: [3.5, 175.0000],
  },

  'atividades/musculacao_vigorosa': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 02050 "resistance training (weight lifting, free weight, nautilus or universal), power lifting or body building, vigorous effort" = 6,0 MET. Parcela líquida DERIVADA (RN-360): (6,0 − 1) × 70 kg × 60/60 × 7/7 = 350 kcal/dia`,
    calcular: () => atividade('musculacao_vigorosa'),
    esperado: [6.0, 350.0000],
  },

  'atividades/natacao_moderada': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 18240 "swimming laps, freestyle, front crawl, slow, light or moderate effort" = 5,8 MET. Parcela líquida DERIVADA (RN-360): (5,8 − 1) × 70 kg × 60/60 × 7/7 = 336 kcal/dia`,
    calcular: () => atividade('natacao_moderada'),
    esperado: [5.8, 336.0000],
  },

  'atividades/hidroginastica': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 18355 "water aerobics, water calisthenics" = 5,5 MET. Parcela líquida DERIVADA (RN-360): (5,5 − 1) × 70 kg × 60/60 × 7/7 = 315 kcal/dia`,
    calcular: () => atividade('hidroginastica'),
    esperado: [5.5, 315.0000],
  },

  'atividades/pilates': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 02105 "pilates, general" = 3,0 MET. Parcela líquida DERIVADA (RN-360): (3,0 − 1) × 70 kg × 60/60 × 7/7 = 140 kcal/dia`,
    calcular: () => atividade('pilates'),
    esperado: [3.0, 140.0000],
  },

  'atividades/ioga': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 02150 "yoga, Hatha" = 2,5 MET. Parcela líquida DERIVADA (RN-360): (2,5 − 1) × 70 kg × 60/60 × 7/7 = 105 kcal/dia`,
    calcular: () => atividade('ioga'),
    esperado: [2.5, 105.0000],
  },

  'atividades/futebol': {
    tipo: 'gasto',
    fonte: `Ainsworth et al. (2011), Med Sci Sports Exerc 43:1575–1581, 2011 Compendium of Physical Activities (material suplementar), código 15610 "soccer, casual, general" = 7,0 MET. Parcela líquida DERIVADA (RN-360): (7,0 − 1) × 70 kg × 60/60 × 7/7 = 420 kcal/dia`,
    calcular: () => atividade('futebol'),
    esperado: [7.0, 420.0000],
  },

  'atividades/teto': {
    tipo: 'gasto',
    fonte: `Decisão clínica do Plano 21 (AF-D26), aceita pela clínica da Debby na P-08 em 13/12/2026; não há referência publicada. Teto 1,40 do fator com atividades; GET DERIVADO: Mifflin, homem, 70 kg, 175 cm, 30 anos (TMB 1648,75) × 1,40 = 2308,25 kcal`,
    calcular: () => tetoDoFator(),
    esperado: [1.4, 2308.25],
  },
  // ——— Plano 21, ligação da P-08 (AF-P1), 13/12/2026: aval clínico da clínica + coeficientes conferidos contra a referência. ———
  // Nenhum artigo abaixo traz exemplo numérico resolvido: cada caso é DERIVADO da equação publicada, calculado à mão (Python
  // independente, sem chamar a função do código) e arredondado como o código grava (densidade 5 casas, %G 2).
  // Guedes (1985), Sampedro e Guedes, Semina 6(3):160–171: D = 1,17136 − 0,06706·log10(S), homem, S = tríceps + supra-ilíaca +
  // abdominal = 15 + 20 + 25 = 60 mm → D = 1,05212; Siri (1961) → 20,48 %.
  'protocolos/guedes3:M': {
    tipo: 'composicao',
    fonte: 'Guedes (1985), equação publicada, caso DERIVADO à mão: homem, S (tríceps 15 + supra-ilíaca 20 + abdominal 25) = 60 mm → D = 1,17136 − 0,06706 × log10(60) = 1,05212 → 20,48 %',
    entrada: { metodo: 'dobras', protocolo: 'guedes3', sexo: 'M', idade: 25, pesoKg: 70, alturaCm: 175, dobras: { triceps: 15, suprailiaca: 20, abdominal: 25 } },
    esperado: { densidade: 1.05212, percGordura: 20.48 },
  },
  // Guedes (1985): D = 1,1665 − 0,07063·log10(S), mulher, S = subescapular + supra-ilíaca + coxa = 15 + 20 + 25 = 60 mm → 1,04091 → 25,55 %.
  'protocolos/guedes3:F': {
    tipo: 'composicao',
    fonte: 'Guedes (1985), equação publicada, caso DERIVADO à mão: mulher, S (subescapular 15 + supra-ilíaca 20 + coxa 25) = 60 mm → D = 1,1665 − 0,07063 × log10(60) = 1,04091 → 25,55 %',
    entrada: { metodo: 'dobras', protocolo: 'guedes3', sexo: 'F', idade: 25, pesoKg: 60, alturaCm: 165, dobras: { subescapular: 15, suprailiaca: 20, coxa: 25 } },
    esperado: { densidade: 1.04091, percGordura: 25.55 },
  },
  // Durnin e Womersley (1974), Br J Nutr 32:77–97, tabela de constantes (conferida em topendsports.com/testing/density-durnin-womersley.htm):
  // homem de 30 a 39 anos, c = 1,1422 e m = 0,0544; S = 6 + 10 + 12 + 12 = 40 mm → D = 1,05505 → 19,17 %.
  'protocolos/durnin4:M': {
    tipo: 'composicao',
    fonte: 'Durnin e Womersley (1974), tabela de constantes, caso DERIVADO à mão: homem, 30 anos, S (bíceps 6 + tríceps 10 + subescapular 12 + supra-ilíaca 12) = 40 mm → D = 1,1422 − 0,0544 × log10(40) = 1,05505 → 19,17 %',
    entrada: { metodo: 'dobras', protocolo: 'durnin4', sexo: 'M', idade: 30, pesoKg: 70, alturaCm: 175, dobras: { biceps: 6, triceps: 10, subescapular: 12, suprailiaca: 12 } },
    esperado: { densidade: 1.05505, percGordura: 19.17 },
  },
  // Durnin e Womersley (1974): mulher de 30 a 39 anos, c = 1,1423 e m = 0,0632; S = 40 mm → D = 1,04105 → 25,48 %.
  'protocolos/durnin4:F': {
    tipo: 'composicao',
    fonte: 'Durnin e Womersley (1974), tabela de constantes, caso DERIVADO à mão: mulher, 35 anos, S (bíceps 6 + tríceps 10 + subescapular 12 + supra-ilíaca 12) = 40 mm → D = 1,1423 − 0,0632 × log10(40) = 1,04105 → 25,48 %',
    entrada: { metodo: 'dobras', protocolo: 'durnin4', sexo: 'F', idade: 35, pesoKg: 60, alturaCm: 165, dobras: { biceps: 6, triceps: 10, subescapular: 12, suprailiaca: 12 } },
    esperado: { densidade: 1.04105, percGordura: 25.48 },
  },
  // Faulkner (1968), %G = 0,153·S + 5,783 (a mesma equação para os dois sexos), S = 12 + 16 + 18 + 14 = 60 mm → 14,96 %.
  'protocolos/faulkner4:M': {
    tipo: 'composicao',
    fonte: 'Faulkner (1968), equação publicada, caso DERIVADO à mão: S (tríceps 12 + subescapular 16 + abdominal 18 + supra-ilíaca 14) = 60 mm → %G = 0,153 × 60 + 5,783 = 14,96 %',
    entrada: { metodo: 'dobras', protocolo: 'faulkner4', sexo: 'M', idade: 30, pesoKg: 70, alturaCm: 175, dobras: { triceps: 12, subescapular: 16, abdominal: 18, suprailiaca: 14 } },
    esperado: { percGordura: 14.96 },
  },
  'protocolos/faulkner4:F': {
    tipo: 'composicao',
    fonte: 'Faulkner (1968), equação publicada, caso DERIVADO à mão: S (tríceps 12 + subescapular 16 + abdominal 18 + supra-ilíaca 14) = 60 mm → %G = 0,153 × 60 + 5,783 = 14,96 %',
    entrada: { metodo: 'dobras', protocolo: 'faulkner4', sexo: 'F', idade: 30, pesoKg: 60, alturaCm: 165, dobras: { triceps: 12, subescapular: 16, abdominal: 18, suprailiaca: 14 } },
    esperado: { percGordura: 14.96 },
  },
  // Weltman, Seip e Tran (1987), Hum Biol 59(3) (abstract: digitalcommons.wayne.edu/humbiol/vol59/iss3/12): %G = 0,31457·abdome médio −
  // 0,10969·peso + 10,8336. Abdomes 98 e 102 cm (média 100), 110 kg → 31,457 − 12,0659 + 10,8336 = 30,22 %. Caso DERIVADO.
  'weltman:M': {
    tipo: 'composicao',
    fonte: 'Weltman, Seip e Tran (1987), equação do abstract, caso DERIVADO à mão: homem, abdomes 98 e 102 cm (média 100), 110 kg → 0,31457 × 100 − 0,10969 × 110 + 10,8336 = 30,22 %',
    entrada: { metodo: 'weltman', sexo: 'M', pesoKg: 110, alturaCm: 175, abdome1Cm: 98, abdome2Cm: 102 },
    esperado: { percGordura: 30.22 },
  },
  // Weltman et al. (1988), Am J Clin Nutr 48:1179–1183 (AGRIS 65ded04d4c5aef494fde13d0): %G = 0,11077·abdome médio − 0,17666·altura +
  // 0,14354·peso + 51,03301. Abdomes 98 e 102 cm (média 100), 165 cm, 100 kg → 11,077 − 29,1489 + 14,354 + 51,03301 = 47,32 %. DERIVADO.
  'weltman:F': {
    tipo: 'composicao',
    fonte: 'Weltman et al. (1988), equação do abstract, caso DERIVADO à mão: mulher, abdomes 98 e 102 cm (média 100), 165 cm, 100 kg → 0,11077 × 100 − 0,17666 × 165 + 0,14354 × 100 + 51,03301 = 47,32 %',
    entrada: { metodo: 'weltman', sexo: 'F', pesoKg: 100, alturaCm: 165, abdome1Cm: 98, abdome2Cm: 102 },
    esperado: { percGordura: 47.32 },
  },
  // OMS (2000), TRS 894: cortes 18,5 / 25 / 30 / 35 / 40. A lista é a ordem das faixas (0 baixo peso … 5 obesidade III) para IMC de
  // 18,4 / 18,5 / 24,9 / 25 / 29,9 / 30 / 34,9 / 35 / 39,9 / 40.
  'ferramentas/imc_oms': {
    tipo: 'ferramenta',
    fonte: 'OMS (2000), WHO TRS 894, cortes de IMC 18,5 / 25 / 30 / 35 / 40 (conferidos na Wikipédia "Body mass index"); caso DERIVADO dos cortes',
    calcular: () => [18.4, 18.5, 24.9, 25, 29.9, 30, 34.9, 35, 39.9, 40].map((imc) => ORDEM_FAIXAS.indexOf(classificarImc(imc, 'adulto')?.faixa ?? '')),
    esperado: [0, 1, 1, 2, 2, 3, 3, 4, 4, 5],
  },
  // Lipschitz (1994), Prim Care 21:55–67: abaixo de 22 baixo peso, de 22 a 27 eutrofia, acima de 27 sobrepeso (conferido em SciELO/SISVAN).
  'ferramentas/imc_lipschitz': {
    tipo: 'ferramenta',
    fonte: 'Lipschitz (1994): IMC < 22 baixo peso, 22 a 27 eutrofia, > 27 sobrepeso (idoso); caso DERIVADO dos cortes (21,9 / 22 / 27 / 27,1)',
    calcular: () => [21.9, 22, 27, 27.1].map((imc) => ORDEM_FAIXAS.indexOf(classificarImc(imc, 'idoso')?.faixa ?? '')),
    esperado: [0, 1, 1, 2],
  },
  // OMS (2008), report of a WHO expert consultation: RCQ acima de 0,90 (homens) / 0,85 (mulheres) = obesidade abdominal.
  // Cintura 90 e quadril 100 (homem) → 0,90, o corte; cintura 85 e quadril 100 (mulher) → 0,85, o corte. Lista: [valor, corte] de cada sexo.
  'ferramentas/rcq_oms': {
    tipo: 'ferramenta',
    fonte: 'OMS (2008), WHO expert consultation on waist circumference and waist-hip ratio: cortes 0,90 (homens) e 0,85 (mulheres); caso DERIVADO: 90/100 cm e 85/100 cm',
    calcular: () => {
      const h = rcq(90, 100, 'M');
      const m = rcq(85, 100, 'F');
      return [h && 'valor' in h ? h.valor : null, h && 'valor' in h ? h.corte : null, m && 'valor' in m ? m.valor : null, m && 'valor' in m ? m.corte : null];
    },
    esperado: [0.9, 0.9, 0.85, 0.85],
  },
  // OMS (2000), eutrofia 18,5 a 24,9 (adulto) e Lipschitz (1994), 22 a 27 (idoso), a 170 cm (altura² = 2,89 m²):
  // 18,5 × 2,89 = 53,465; 24,9 × 2,89 = 71,961; 22 × 2,89 = 63,58; 27 × 2,89 = 78,03.
  'ferramentas/faixa_peso': {
    tipo: 'ferramenta',
    fonte: 'OMS (2000) adulto 18,5–24,9 e Lipschitz (1994) idoso 22–27, a 170 cm; caso DERIVADO: 18,5 × 2,89 = 53,465; 24,9 × 2,89 = 71,961; 22 × 2,89 = 63,58; 27 × 2,89 = 78,03',
    calcular: () => {
      const a = faixaDePesoPeloImc(170, 'adulto');
      const i = faixaDePesoPeloImc(170, 'idoso');
      return [a?.deKg ?? null, a?.ateKg ?? null, i?.deKg ?? null, i?.ateKg ?? null];
    },
    esperado: [53.465, 71.961, 63.58, 78.03],
  },
  // Mosteller (1987), N Engl J Med 317:1098: SC = √(altura cm × peso kg / 3600). 170 cm e 70 kg → √(11900 / 3600) = 1,8181 m².
  'ferramentas/mosteller': {
    tipo: 'ferramenta',
    fonte: 'Mosteller (1987), N Engl J Med 317:1098 (fórmula conferida na Wikipédia "Body surface area"); caso DERIVADO: 170 cm, 70 kg → √(11900 / 3600) = 1,8181 m²',
    calcular: () => [superficieCorporal(70, 170)?.m2 ?? null],
    esperado: [1.8181],
  },

};

/** As chaves de uma fórmula: o produto do que muda o coeficiente (sexo × faixa etária × nível) e, com `ig`, a da gestação. */
function chavesDaFormula(f: DefFormula): string[] {
  let chaves = [`formulas/${f.id}`];
  const multiplicar = (sufixos: readonly string[]) => (chaves = chaves.flatMap((c) => sufixos.map((s) => `${c}:${s}`)));
  if (f.entradas.includes('sexo')) multiplicar(['M', 'F']);
  const faixas = FAIXAS_DA_FORMULA[f.id];
  if (faixas) multiplicar(faixas);
  if (f.entradas.includes('nivel')) multiplicar(NIVEIS_ATIVIDADE);
  return f.entradas.includes('ig') ? [...chaves, `formulas/${f.id}:gestacao`] : chaves;
}

/** As chaves exigidas pelos itens hoje validados. */
function chavesExigidas(): string[] {
  const sexos = ['M', 'F'] as const;
  return [
    ...PROTOCOLOS.filter((p) => p.validada).flatMap((p) => sexos.map((s) => `protocolos/${p.id}:${s}`)),
    ...(WELTMAN.validada ? sexos.map((s) => `weltman:${s}`) : []),
    ...(FRACIONAMENTO.validada ? sexos.map((s) => `fracionamento:${s}`) : []),
    ...Object.values(REFERENCIAS)
      .filter((r) => r.validada)
      .map((r) => `ferramentas/${r.id}`),
    ...FORMULAS.filter((f) => f.validada).flatMap(chavesDaFormula),
    ...ATIVIDADES.filter((a) => a.validada).map((a) => `atividades/${a.id}`),
    ...(TETO_FATOR_COM_ATIVIDADES.validada ? ['atividades/teto'] : []),
    ...FATORES_INJURIA.filter((i) => i.validada).map((i) => `injuria/${i.codigo}`),
    ...(REGRA_DE_BOLSO.validada ? ['regra_de_bolso'] : []),
  ];
}

const semExemplo = () => chavesExigidas().filter((k) => !(k in EXEMPLOS_DO_ARTIGO));

const perto = (v: number | null, esperado: number, onde: string) => {
  expect(v, onde).not.toBeNull();
  expect(Math.abs((v as number) - esperado), `${onde}: ${v} ≠ ${esperado}`).toBeLessThanOrEqual(0.01);
};

function conferir(chave: string, e: Exemplo) {
  if (e.tipo === 'composicao') {
    const r = calcularComposicao(e.entrada);
    if (!r.ok) throw new Error(`${chave}: não calculou (${r.motivo})`);
    perto(r.percGordura, e.esperado.percGordura, `${chave} %G`);
    if (e.esperado.densidade !== undefined) perto(r.densidade, e.esperado.densidade, `${chave} densidade`);
  } else if (e.tipo === 'ferramenta' || e.tipo === 'gasto') {
    const valores = e.calcular();
    expect(valores, chave).toHaveLength(e.esperado.length);
    e.esperado.forEach((esperado, i) => perto(valores[i] ?? null, esperado, `${chave} [${i}]`));
  } else {
    const r = fracionamento(e.entrada);
    if (!r) throw new Error(`${chave}: fracionamento desligado`);
    for (const k of ['massaGorda', 'massaOssea', 'massaResidual', 'massaMuscular'] as const) perto(r[k], e.esperado[k], `${chave} ${k}`);
  }
}

describe('portão por fórmula (CS-331)', () => {
  it('todo item validada: true tem exemplo do artigo, com a fonte', () => {
    expect(semExemplo()).toEqual([]);
    for (const k of chavesExigidas()) expect(EXEMPLOS_DO_ARTIGO[k]!.fonte.trim(), k).not.toBe('');
  });

  it.each(Object.entries(EXEMPLOS_DO_ARTIGO))('%s: o exemplo passa com tolerância de 0,01', (chave, e) => {
    conferir(chave, e);
  });

  it('ligar um item sem exemplo faz a guarda falhar com o id', async () => {
    await comItem(PROTOCOLOS, 'petroski4', { validada: true }, () => {
      expect(semExemplo()).toEqual(['protocolos/petroski4:M', 'protocolos/petroski4:F']);
    });
    await comItem([FRACIONAMENTO], 'fracionamento', { validada: true }, () => {
      expect(semExemplo()).toEqual(['fracionamento:M', 'fracionamento:F']);
    });
    for (const id of Object.values(REFERENCIAS).filter((r) => !r.validada).map((r) => r.id)) {
      await comItem(Object.values(REFERENCIAS), id, { validada: true }, () => {
        expect(semExemplo()).toEqual([`ferramentas/${id}`]);
      });
    }
    expect(semExemplo()).toEqual([]);
  });

  it('gasto (T9): ligar uma fórmula, atividade, teto, motivo de injúria ou a regra de bolso sem exemplo faz a guarda falhar', async () => {
    // Ligação de 13/12/2026: só ficam desligados o Schofield com peso e altura, Henry e Rees (aguarda conferência), os 4 motivos de injúria e a regra de bolso.
    const desligadas = FORMULAS.filter((f) => !f.validada);
    expect(desligadas.map((f) => f.id)).toEqual(['schofield', 'henry_rees']);
    // Escrito à mão (não pelo chavesDaFormula): uma chave por equação ou coeficiente que muda.
    const porFaixa = (id: string, faixas: readonly string[]) => ['M', 'F'].flatMap((s) => faixas.map((x) => `formulas/${id}:${s}:${x}`));
    const esperadas: Record<string, string[]> = { schofield: porFaixa('schofield', ['18-29', '30-59', '60+']), henry_rees: porFaixa('henry_rees', ['18-29', '30-59']) };
    for (const f of desligadas) {
      await comItem(FORMULAS, f.id, { validada: true }, () => {
        expect(semExemplo(), f.id).toEqual(esperadas[f.id]);
      });
    }
    // as ligadas (incluídas as atividades e o teto) têm exemplo com a fonte; as chaves à mão conferem com as do `chavesDaFormula`
    const porNivel = (id: string) => ['M', 'F'].flatMap((s) => ['sedentario', 'pouco_ativo', 'ativo', 'muito_ativo'].map((n) => `formulas/${id}:${s}:${n}`));
    const ligadas = FORMULAS.filter((f) => f.validada);
    expect(chavesExigidas()).toEqual(expect.arrayContaining([...porFaixa('fao_oms_2001', ['18-29', '30-59', '60+']), ...porNivel('eer_2005'), ...porNivel('eer_2023'), 'formulas/eer_2005:gestacao', 'formulas/katch_mcardle', 'formulas/tinsley_mlg', 'formulas/tinsley_peso']));
    expect(ligadas.map((f) => f.id)).toEqual(['harris_benedict', 'mifflin', 'fao_oms', 'fao_oms_2001', 'katch_mcardle', 'tinsley_mlg', 'tinsley_peso', 'eer_2005', 'eer_2023']);
    expect(chavesExigidas().filter((k) => k.startsWith('formulas/henry_rees'))).toEqual([]); // desligada: a guarda não exige exemplo
    expect(ATIVIDADES.every((a) => a.validada)).toBe(true);
    expect(TETO_FATOR_COM_ATIVIDADES.validada).toBe(true);
    // desligar um item exigido tira a chave (a guarda acompanha a lista, nos dois sentidos)
    await comItem(ATIVIDADES, 'musculacao', { validada: false }, () => {
      expect(chavesExigidas()).not.toContain('atividades/musculacao');
    });
    for (const i of FATORES_INJURIA) {
      expect(i.validada, i.codigo).toBe(false);
      await comItem(FATORES_INJURIA, i.codigo, { validada: true }, () => {
        expect(semExemplo()).toEqual([`injuria/${i.codigo}`]);
      });
    }
    expect(REGRA_DE_BOLSO.validada).toBe(false);
    await comItem([REGRA_DE_BOLSO], 'regra_de_bolso', { validada: true }, () => {
      expect(semExemplo()).toEqual(['regra_de_bolso']);
    });
    expect(semExemplo()).toEqual([]);
  });
});
