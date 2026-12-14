import { arredondar, casasDecimais, formatarDecimal } from '@/lib/numero';
import type { Fase } from './antropometria-constantes';
import { trimestreDaIdadeGestacional } from './ferramentas-avaliacao';
import { avisosDePopulacao, type Populacao, type Sexo } from './formulas-composicao';
import { MSG_GASTO } from './gasto-constantes';

/**
 * Plano 21 (US-343 a US-345; RN-356 a RN-365; AF-D22 a AF-D30, AF-D34): fórmulas de gasto energético, puras. O servidor
 * calcula o que grava; o navegador usa as mesmas para a prévia (RNF-334). Só importa `@/lib/numero` e os arquivos puros
 * (`./antropometria-constantes`, `./ferramentas-avaliacao`, `./formulas-composicao`, `./gasto-constantes`) — nunca
 * `./formulas` (que só reexporta este arquivo), `gasto-energetico.ts` nem módulo de servidor.
 * Unidades: kg, cm, anos. Números em `number`; arredonda só na saída (kcal inteiros pela `kcal()`, RN-14; 6 casas gravadas).
 *
 * PORTÃO POR FÓRMULA (AF-D34, C-332): nasceram `validada: true` só as do Apêndice A do MVP (Harris e Benedict, Mifflin-St
 * Jeor, FAO/OMS 1985). Em 13/12/2026, com a conferência clínica da P-08 (AF-P1) dada pela clínica da Debby e cada coeficiente,
 * MET e acréscimo conferido contra a referência (relatório da ligação), foram ligados: FAO/OMS/UNU (2001),
 * Katch-McArdle, as duas de Tinsley, o EER/IOM (2005) e o EER/NASEM (2023), as 13 `ATIVIDADES` e o teto do fator. Seguem
 * `validada: false`: Schofield com peso e altura (só 2 dos 6 conjuntos de coeficientes foram confirmados), Henry e Rees
 * (coeficientes F 30-59 e faixas etárias não confirmados em fonte), `FATORES_INJURIA`
 * (as faixas de Long et al. (1979) divergem entre as reproduções) e `REGRA_DE_BOLSO` (sem referência única, AF-D30). Ligar =
 * PR de uma linha (`validada: true`) + o exemplo do artigo em `formulas-portao.test.ts` (a guarda falha sem ele). Mudar
 * coeficiente = `versao` + 1 (o cálculo grava `versao_formula`).
 *
 * ESTIMATIVA NÃO É CONDUTA (C-333, RN-339): energia para o objetivo e regra de bolso são estimativas, só no painel, nunca
 * conduta (textos em `MSG_GASTO`, teste em `textos-gasto.test.ts`).
 */

// ——— Antes do Plano 21 (vieram de `formulas.ts`; `formulas.ts` reexporta para os importadores de hoje) ———

export type FormulaTmb = 'harris_benedict' | 'mifflin' | 'fao_oms';
/** Os nomes de hoje (tela, exportação). A fonte única do nome com o ano é `nomeDaFormula` (T10 troca os leitores). */
export const FORMULAS_TMB: readonly { id: FormulaTmb; nome: string }[] = [
  { id: 'harris_benedict', nome: 'Harris-Benedict' },
  { id: 'mifflin', nome: 'Mifflin-St Jeor' },
  { id: 'fao_oms', nome: 'FAO/OMS' },
];
export type DadosTmb = { sexo: Sexo; pesoKg: number; alturaCm: number; idade: number };

/** TMB em kcal, sem arredondar (RN-14 arredonda só na exibição, com `kcal`). Apêndice A do MVP. */
export function tmb(f: FormulaTmb, d: DadosTmb): number {
  const { sexo, pesoKg: P, alturaCm: A, idade: I } = d;
  if (!Number.isFinite(I)) throw new RangeError('Idade inválida para o cálculo da TMB');
  switch (f) {
    case 'harris_benedict':
      return sexo === 'M' ? 66.47 + 13.75 * P + 5.003 * A - 6.755 * I : 655.1 + 9.563 * P + 1.85 * A - 4.676 * I;
    case 'mifflin':
      return 10 * P + 6.25 * A - 5 * I + (sexo === 'M' ? 5 : -161);
    case 'fao_oms':
      if (I < 18) throw new RangeError('FAO/OMS não se aplica a menores de 18 anos (RN-17)');
      if (I < 30) return sexo === 'M' ? 15.3 * P + 679 : 14.7 * P + 496;
      if (I < 60) return sexo === 'M' ? 11.6 * P + 879 : 8.7 * P + 829;
      return sexo === 'M' ? 13.5 * P + 487 : 10.5 * P + 596;
  }
}

export const FATOR_MIN = 1;
export const FATOR_MAX = 2.5;

/**
 * GET = TMB × fator (com a TMB sem arredondar), limpo do erro de ponto flutuante em 6 casas:
 * 1302,5 × 1,40 dá 1823,4999999999998 em JS, e o meio para cima (RN-14) sairia 1823 em vez de 1824.
 */
export const gastoTotal = (tmbKcal: number, fator: number): number => arredondar(tmbKcal * fator, 6);

/** RN-14: kcal inteiros, meio para cima — depois de limpar o resíduo de ponto flutuante (6 casas). */
export const kcal = (v: number): number => arredondar(arredondar(v, 6), 0);

export function compararTmb(d: DadosTmb): Record<FormulaTmb, number> {
  return { harris_benedict: tmb('harris_benedict', d), mifflin: tmb('mifflin', d), fao_oms: tmb('fao_oms', d) };
}

// ——— As 11 fórmulas (Plano 21) ———

export type FormulaId =
  | 'harris_benedict'
  | 'mifflin'
  | 'fao_oms'
  | 'fao_oms_2001'
  | 'schofield'
  | 'henry_rees'
  | 'katch_mcardle'
  | 'tinsley_mlg'
  | 'tinsley_peso'
  | 'eer_2005'
  | 'eer_2023';

export type DefFormula = {
  id: FormulaId;
  nome: string;
  referencia: string;
  populacao: Populacao;
  aba: 'adulto' | 'atleta' | 'ambas';
  entradas: readonly ('peso' | 'altura' | 'idade' | 'sexo' | 'mlg' | 'nivel' | 'ig')[];
  daGetDireto: boolean;
  versao: number;
  validada: boolean;
};

const ADULTOS: Populacao = { texto: 'adultos' };
const TINSLEY: Populacao = { texto: 'atletas de físico' };
const TINSLEY_REFERENCIA = 'Criada com atletas de físico (27 pessoas).';

/**
 * As 11 fórmulas (§6.2, AF-D22), na ordem da tabela. `referencia` é a curta da §6.2 onde ela existe; nas outras, a citação da
 * §16. As listas são `readonly` só no tipo (nunca `Object.freeze`): os testes ligam `validada` pelo `comItem`.
 */
export const FORMULAS: readonly DefFormula[] = [
  {
    // Harris e Benedict (1919), A biometric study of basal metabolism in man, Carnegie Institution of Washington, publ. 279
    id: 'harris_benedict',
    nome: 'Harris e Benedict (1919)',
    referencia: 'Harris e Benedict (1919)',
    populacao: ADULTOS, // a conferir na P-08: faixa etária da amostra original
    aba: 'adulto',
    entradas: ['peso', 'altura', 'idade', 'sexo'],
    daGetDireto: false,
    versao: 1,
    validada: true, // Apêndice A do MVP (exemplos em formulas-portao.test.ts)
  },
  {
    // Mifflin et al. (1990), Am J Clin Nutr 51:241–247: 498 pessoas de 19 a 78 anos
    id: 'mifflin',
    nome: 'Mifflin-St Jeor (1990)',
    referencia: 'Mifflin et al. (1990), Am J Clin Nutr 51:241–247',
    populacao: { texto: '19 a 78 anos', idadeMin: 19, idadeMax: 78 },
    aba: 'adulto',
    entradas: ['peso', 'altura', 'idade', 'sexo'],
    daGetDireto: false,
    versao: 1,
    validada: true, // Apêndice A do MVP (exemplos em formulas-portao.test.ts)
  },
  {
    // FAO/WHO/UNU (1985), WHO Technical Report Series 724 (o id gravado continua `fao_oms`)
    id: 'fao_oms',
    nome: 'FAO/OMS (1985)',
    referencia: 'Equações de Schofield, só peso, coeficientes arredondados',
    populacao: ADULTOS,
    aba: 'adulto',
    entradas: ['peso', 'idade', 'sexo'],
    daGetDireto: false,
    versao: 1,
    validada: true, // Apêndice A do MVP (exemplos em formulas-portao.test.ts)
  },
  {
    // FAO/WHO/UNU (2004), Human energy requirements, Food and Nutrition Technical Report Series 1 (consulta de 2001)
    id: 'fao_oms_2001',
    nome: 'FAO/OMS/UNU (2001)',
    referencia: 'Equações de Schofield, só peso, coeficientes do relatório de 2004',
    populacao: ADULTOS,
    aba: 'adulto',
    entradas: ['peso', 'idade', 'sexo'],
    daGetDireto: false,
    versao: 1,
    validada: true, // conferida em 13/12/2026 (exemplo em formulas-portao.test.ts)
  },
  {
    // Schofield (1985), Hum Nutr Clin Nutr 39 Suppl 1:5–41, equações com peso e altura
    id: 'schofield',
    nome: 'Schofield, peso e altura (1985)',
    referencia: 'Equações com peso e altura',
    populacao: ADULTOS,
    aba: 'adulto',
    entradas: ['peso', 'altura', 'idade', 'sexo'],
    daGetDireto: false,
    versao: 1,
    // NÃO ligada (13/12/2026): só 2 dos 6 conjuntos de coeficientes (homens de 18 a 29 e de 30 a 59 anos) foram achados numa
    // reprodução do artigo; os outros 4 não foram confirmados em fonte nenhuma. Liga quando a tabela do artigo for conferida.
    validada: false,
  },
  {
    // Henry e Rees (1991), Eur J Clin Nutr 45:177–185; só 18 a 59 anos: o código não calcula a partir de 60 (RN-357)
    id: 'henry_rees',
    nome: 'Henry e Rees (1991)',
    referencia: 'Populações de regiões tropicais',
    populacao: { texto: 'adultos de regiões tropicais' },
    aba: 'adulto',
    entradas: ['peso', 'idade', 'sexo'],
    daGetDireto: false,
    versao: 1,
    // NÃO ligada (13/12/2026): coeficientes F 30-59 e faixas etárias não confirmados em fonte; aguarda conferência.
    validada: false,
  },
  {
    // McArdle, Katch e Katch, Exercise Physiology (4ª ed., 1996): 370 + 21,6 × MLG
    id: 'katch_mcardle',
    nome: 'Katch-McArdle (1996)',
    referencia: 'McArdle, Katch e Katch (1996)',
    populacao: ADULTOS,
    aba: 'ambas',
    entradas: ['mlg'],
    daGetDireto: false,
    versao: 1,
    validada: true, // conferida em 13/12/2026 (exemplo em formulas-portao.test.ts)
  },
  {
    // Tinsley, Graybeal e Moore (2019), Appl Physiol Nutr Metab 44:397–406 (on-line em 2018): 27 atletas de físico
    id: 'tinsley_mlg',
    nome: 'Tinsley, com massa livre de gordura (2019)',
    referencia: TINSLEY_REFERENCIA,
    populacao: TINSLEY,
    aba: 'atleta',
    entradas: ['mlg'],
    daGetDireto: false,
    versao: 1,
    validada: true, // conferida em 13/12/2026 (exemplo em formulas-portao.test.ts)
  },
  {
    id: 'tinsley_peso',
    nome: 'Tinsley, com peso (2019)',
    referencia: TINSLEY_REFERENCIA,
    populacao: TINSLEY,
    aba: 'atleta',
    entradas: ['peso'],
    daGetDireto: false,
    versao: 1,
    validada: true, // conferida em 13/12/2026 (exemplo em formulas-portao.test.ts)
  },
  {
    // Institute of Medicine (2002/2005), Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty Acids,
    // Cholesterol, Protein, and Amino Acids — EER de adultos (19 anos ou mais) e da gestação
    id: 'eer_2005',
    nome: 'EER/IOM (2005)',
    referencia: 'IOM (2005), Dietary Reference Intakes de energia',
    populacao: { texto: '19 anos ou mais', idadeMin: 19 },
    aba: 'adulto',
    entradas: ['peso', 'altura', 'idade', 'sexo', 'nivel', 'ig'],
    daGetDireto: true,
    versao: 1,
    validada: true, // conferida em 13/12/2026, com o PR 3 (#107) em produção desde 06/12/2026 (R-338, PM-AF13)
  },
  {
    // National Academies of Sciences, Engineering, and Medicine (2023), Dietary Reference Intakes for Energy
    id: 'eer_2023',
    nome: 'EER/NASEM (2023)',
    referencia: 'NASEM (2023), Dietary Reference Intakes de energia',
    populacao: { texto: '19 anos ou mais', idadeMin: 19 },
    aba: 'adulto',
    entradas: ['peso', 'altura', 'idade', 'sexo', 'nivel'],
    daGetDireto: true,
    versao: 1,
    validada: true, // conferida em 13/12/2026, com o PR 3 (#107) em produção desde 06/12/2026 (R-338, PM-AF13)
  },
];

const formula = (id: string): DefFormula | undefined => FORMULAS.find((f) => f.id === id);

/** Fonte única do nome com o ano (tela, PDF, exportação, `meta.ts`). Id fora do CHECK `energy_calcs_formula_valida` lança. */
export function nomeDaFormula(id: string): string {
  const f = formula(id);
  if (!f) throw new Error('fórmula desconhecida'); // a mensagem nunca leva o valor (regra 3)
  return f.nome;
}

export type NivelAtividade = 'sedentario' | 'pouco_ativo' | 'ativo' | 'muito_ativo';
/** RN-358: os níveis do EER, na ordem da tela (um PA por nível no EER/IOM 2005; uma equação por nível no EER/NASEM 2023). */
export const NIVEIS_ATIVIDADE: readonly NivelAtividade[] = ['sedentario', 'pouco_ativo', 'ativo', 'muito_ativo'];

export type DadosGasto = {
  sexo: Sexo;
  pesoKg: number;
  alturaCm: number;
  idade: number;
  mlgKg: number | null;
  nivel: NivelAtividade | null;
  fase: Fase;
  idadeGestacionalDias: number | null;
  imc: number | null;
};

export type ResultadoGasto = { ok: true; tmb: number | null; get: number; acrescimoGestacao: number | null } | { ok: false; motivo: string };

/** Idade a partir da qual a fórmula não tem equação (RN-357). Henry e Rees (1991): só 18 a 59 anos (as faixas de 18 a 30 e de 30 a 60). */
const IDADE_SEM_EQUACAO: Partial<Record<FormulaId, number>> = { henry_rees: 60 };
/** RN-358: as equações de adulto do EER valem a partir de 19 anos. */
const IDADE_MINIMA_EER = 19;

/** RN-357 sem a aba (o servidor não conhece a aba, que é só apresentação, AF-D53): gestação → idade → MLG → cadastro. */
function motivoDosDados(f: DefFormula, d: DadosGasto): string | null {
  // RN-362: na gestação, só o EER/IOM (2005); o EER/NASEM (2023) da gestação espera a P-08
  if (d.fase === 'gestante' && f.id !== 'eer_2005') return MSG_GASTO.gestacaoNaoCalcula;
  if (f.daGetDireto && d.idade < IDADE_MINIMA_EER) return MSG_GASTO.precisa19Anos;
  const semEquacao = IDADE_SEM_EQUACAO[f.id];
  if (semEquacao !== undefined && d.idade >= semEquacao) return MSG_GASTO.semEquacaoParaIdade;
  if (f.entradas.includes('mlg') && d.mlgKg === null) return MSG_GASTO.precisaComposicao;
  // dados do cadastro (mensagens de hoje): sem nascimento a idade não é finita; RN-17, só adultos
  if (!Number.isFinite(d.idade)) return MSG_GASTO.cadastroIncompleto;
  if (d.idade < 18) return MSG_GASTO.menor;
  return null;
}

/**
 * RN-357: por que a fórmula não se aplica, na ordem aba → gestação → idade → MLG → cadastro; `null` quando se aplica.
 * A aba só recusa a fórmula da aba Atleta na aba Adulto: as da aba Adulto somem da aba Atleta pelo filtro (AF-D53).
 */
export function motivoNaoSeAplica(f: DefFormula, d: DadosGasto, aba: 'adulto' | 'atleta'): string | null {
  if (f.aba === 'atleta' && aba === 'adulto') return MSG_GASTO.soNaAbaAtleta;
  return motivoDosDados(f, d);
}

/** Avisos de população (RN-356, RN-358): nunca bloqueiam. No EER, IMC de 25 ou mais (o app usa a mesma equação; aviso neutro, AF-D23). */
export function avisosDaFormula(f: DefFormula, d: Pick<DadosGasto, 'idade' | 'imc'>): string[] {
  const avisos = avisosDePopulacao(f.populacao, { idade: d.idade, imc: d.imc });
  if (f.daGetDireto && d.imc !== null && d.imc >= 25) avisos.push(MSG_GASTO.eerImc25);
  return avisos;
}

/** 1 MJ = 1000/4,184 kcal (caloria termoquímica): Schofield e Henry e Rees publicaram em MJ/dia (Henry usa 239, diferença de 0,003 %). */
const KCAL_POR_MJ = 1000 / 4.184;

/** Faixa etária das equações por idade: 18 a 29, 30 a 59 e 60 ou mais (índices 0, 1 e 2). */
const faixa = (idade: number): 0 | 1 | 2 => (idade < 30 ? 0 : idade < 60 ? 1 : 2);

export type FaixaEtaria = '18-29' | '30-59' | '60+';
/**
 * As fórmulas com coeficientes por faixa etária (índices de `faixa`), para a guarda do portão exigir um exemplo por sexo e
 * faixa (`formulas-portao.test.ts`, revisão da T9). Henry e Rees não têm a de 60 anos ou mais (RN-357).
 */
export const FAIXAS_DA_FORMULA: Partial<Record<FormulaId, readonly FaixaEtaria[]>> = {
  fao_oms: ['18-29', '30-59', '60+'],
  fao_oms_2001: ['18-29', '30-59', '60+'],
  schofield: ['18-29', '30-59', '60+'],
  henry_rees: ['18-29', '30-59'],
};

/**
 * FAO/WHO/UNU (2004), FNTRS 1, tabela 5.2 (equações de Schofield só com o peso), em kcal/dia: [a, b] de a × P + b. Conferida
 * linha a linha em 13/12/2026 (fao.org/4/y5686e/y5686e07.htm).
 */
const COEF_FAO_2001: Record<Sexo, readonly (readonly [number, number])[]> = {
  M: [
    [15.057, 692.2],
    [11.472, 873.1],
    [11.711, 587.7],
  ],
  F: [
    [14.818, 486.6],
    [8.126, 845.6],
    [9.082, 658.5],
  ],
};

/**
 * Schofield (1985), equações com peso (kg) e altura (m), em MJ/dia: [a, b, c] de a × P + b × A + c. A conferir: só as duas
 * linhas masculinas de 18 a 29 e de 30 a 59 anos foram achadas numa reprodução (fórmula desligada).
 */
const COEF_SCHOFIELD: Record<Sexo, readonly (readonly [number, number, number])[]> = {
  M: [
    [0.063, -0.042, 2.953],
    [0.048, -0.011, 3.67],
    [0.038, 4.068, -3.491],
  ],
  F: [
    [0.057, 1.184, 0.411],
    [0.034, 0.006, 3.53],
    [0.033, 1.917, 0.074],
  ],
};

/** Henry e Rees (1991), só peso, em MJ/dia: [a, b] de a × P + b; 18 a 29 e 30 a 59 anos. NÃO conferida: o F 30-59 não foi confirmado em fonte e os demais só em fonte secundária (Ismail et al., Mal J Nutr 1998); aguarda conferência (a fórmula segue desligada). */
const COEF_HENRY_REES: Record<Sexo, readonly (readonly [number, number])[]> = {
  M: [
    [0.056, 2.8],
    [0.046, 3.16],
  ],
  F: [
    [0.048, 2.562],
    [0.048, 2.448],
  ],
};

/**
 * EER/IOM (2005), adultos de 19 anos ou mais: homem 662 − 9,53 × I + PA × (15,91 × P + 539,6 × A[m]); mulher
 * 354 − 6,91 × I + PA × (9,36 × P + 726 × A[m]). Coeficiente de atividade física (PA) por nível. Conferida em 13/12/2026 (IOM 2005).
 */
const PA_EER_2005: Record<Sexo, Record<NivelAtividade, number>> = {
  M: { sedentario: 1, pouco_ativo: 1.11, ativo: 1.25, muito_ativo: 1.48 },
  F: { sedentario: 1, pouco_ativo: 1.12, ativo: 1.27, muito_ativo: 1.45 },
};

/**
 * EER/NASEM (2023), adultos de 19 anos ou mais, uma equação por nível: [c, i, a, p] de c + i × I + a × A[cm] + p × P.
 * Conferida em 13/12/2026 (NASEM 2023, tabela das equações de adultos); a gestação do NASEM (com a idade gestacional) segue
 * fora (RN-362), e equações próprias do IMC de 25 ou mais não existem aqui: o app usa a mesma equação (aviso `eerImc25`, que não bloqueia).
 */
const COEF_EER_2023: Record<Sexo, Record<NivelAtividade, readonly [number, number, number, number]>> = {
  M: {
    sedentario: [753.07, -10.83, 6.5, 14.1],
    pouco_ativo: [581.47, -10.83, 8.3, 14.94],
    // conferido em 13/12/2026: 6,52 (altura) e 15,91 (peso) são os do NASEM (2023); a dúvida da revisão da T9 (4,68 e 20,69)
    // não se sustenta (o 15,91 só coincide com o do IOM 2005 por acaso)
    ativo: [1004.82, -10.83, 6.52, 15.91],
    muito_ativo: [-517.88, -10.83, 15.61, 19.11],
  },
  F: {
    sedentario: [584.9, -7.01, 5.72, 11.71],
    pouco_ativo: [575.77, -7.01, 6.6, 12.14],
    ativo: [710.25, -7.01, 6.54, 12.34],
    muito_ativo: [511.83, -7.01, 9.07, 12.56],
  },
};

/** RN-362: acréscimo do EER/IOM (2005) na gestação por trimestre (IOM, 2005; NAS, 2009). Conferido em 13/12/2026. */
export const ACRESCIMO_GESTACAO_EER_2005: Record<1 | 2 | 3, number> = { 1: 0, 2: 340, 3: 452 };

function exigirFinitos(...v: number[]) {
  if (!v.every(Number.isFinite)) throw new RangeError('Entrada inválida para o cálculo do gasto energético');
}

/** TMB das fórmulas que não dão o GET direto, em kcal, sem arredondar. */
function tmbDaFormula(id: Exclude<FormulaId, 'eer_2005' | 'eer_2023'>, d: DadosGasto): number {
  const P = d.pesoKg;
  switch (id) {
    case 'harris_benedict':
    case 'mifflin':
    case 'fao_oms':
      return tmb(id, d);
    case 'fao_oms_2001': {
      const [a, b] = COEF_FAO_2001[d.sexo][faixa(d.idade)]!;
      return a * P + b;
    }
    case 'schofield': {
      const [a, b, c] = COEF_SCHOFIELD[d.sexo][faixa(d.idade)]!;
      return (a * P + b * (d.alturaCm / 100) + c) * KCAL_POR_MJ;
    }
    case 'henry_rees': {
      const [a, b] = COEF_HENRY_REES[d.sexo][faixa(d.idade)]!; // 60+ já recusado em motivoDosDados
      return (a * P + b) * KCAL_POR_MJ;
    }
    case 'katch_mcardle':
      return 370 + 21.6 * (d.mlgKg as number);
    case 'tinsley_mlg':
      return 25.9 * (d.mlgKg as number) + 284;
    case 'tinsley_peso':
      return 24.8 * P + 10;
  }
}

function eer(id: 'eer_2005' | 'eer_2023', d: DadosGasto, nivel: NivelAtividade): number {
  const { pesoKg: P, alturaCm: A, idade: I } = d;
  if (id === 'eer_2005') {
    const pa = PA_EER_2005[d.sexo][nivel];
    return d.sexo === 'M' ? 662 - 9.53 * I + pa * (15.91 * P + 539.6 * (A / 100)) : 354 - 6.91 * I + pa * (9.36 * P + 726 * (A / 100));
  }
  const [c, ci, ca, cp] = COEF_EER_2023[d.sexo][nivel];
  return c + ci * I + ca * A + cp * P;
}

/**
 * RN-356 a RN-362. Fórmula com `validada: false` → "Fórmula indisponível." (antes de olhar os dados); depois, as regras da
 * RN-357 (sem a aba). Com TMB: GET = TMB × fator de atividade × fator de injúria (1 sem injúria) + atividades (kcal/dia,
 * `parcelaAtividades`), limpo em 6 casas (sem injúria e sem atividades é o `gastoTotal` de hoje). EER: o GET direto, com o
 * acréscimo do trimestre na gestação; `tmb` nula e fator, atividades e injúria não entram (RN-358; os CHECKs da §9.4 os
 * exigem nulos). Os limites de faixa (fator, teto com atividades, faixa do motivo) são do serviço.
 */
export function calcularGasto(id: FormulaId, d: DadosGasto, o: { fator: number | null; atividadesKcal: number; injuria: number | null }): ResultadoGasto {
  const f = formula(id);
  if (!f) throw new Error('fórmula desconhecida');
  if (!f.validada) return { ok: false, motivo: MSG_GASTO.formulaIndisponivel };
  const motivo = motivoDosDados(f, d);
  if (motivo) return { ok: false, motivo };
  if (f.entradas.includes('peso')) exigirFinitos(d.pesoKg);
  if (f.entradas.includes('altura')) exigirFinitos(d.alturaCm);
  if (f.entradas.includes('mlg')) exigirFinitos(d.mlgKg as number);

  if (f.id === 'eer_2005' || f.id === 'eer_2023') {
    if (d.nivel === null) return { ok: false, motivo: MSG_GASTO.escolhaNivel };
    let get = eer(f.id, d, d.nivel);
    let acrescimoGestacao: number | null = null;
    if (d.fase === 'gestante') {
      if (d.idadeGestacionalDias === null || !Number.isFinite(d.idadeGestacionalDias)) throw new RangeError('Idade gestacional ausente');
      acrescimoGestacao = ACRESCIMO_GESTACAO_EER_2005[trimestreDaIdadeGestacional(d.idadeGestacionalDias)];
      get += acrescimoGestacao;
    }
    return { ok: true, tmb: null, get: arredondar(get, 6), acrescimoGestacao };
  }

  if (o.fator === null) return { ok: false, motivo: MSG_GASTO.fator };
  exigirFinitos(o.fator, o.atividadesKcal, o.injuria ?? 1);
  const t = tmbDaFormula(f.id, d);
  return { ok: true, tmb: t, get: arredondar(t * o.fator * (o.injuria ?? 1) + o.atividadesKcal, 6), acrescimoGestacao: null };
}

// ——— Atividades (RN-360, AF-D26) ———

/**
 * Lista fechada de atividades com o MET do Compêndio de Atividades Físicas (Ainsworth et al., 2011; código do Compêndio no
 * comentário). Os 13 MET e códigos foram conferidos em 13/12/2026 contra a tabela do material suplementar do artigo (a edição
 * de 2024 do Compêndio mudou alguns valores, p. ex. 12030 de 8,3 para 8,5; a lista segue a de 2011, que ela cita). A seção
 * "Atividades físicas" só aparece com as atividades e o teto validados. `readonly` só no tipo: os testes ligam `validada`.
 */
export const ATIVIDADES: readonly { id: string; rotulo: string; met: number; validada: boolean }[] = [
  { id: 'caminhada_moderada', rotulo: 'Caminhada, ritmo moderado (cerca de 5 km/h)', met: 3.5, validada: true }, // 17190
  { id: 'caminhada_rapida', rotulo: 'Caminhada, ritmo rápido (cerca de 5,6 km/h)', met: 4.3, validada: true }, // 17200
  { id: 'corrida_8', rotulo: 'Corrida, 8 km/h', met: 8.3, validada: true }, // 12030
  { id: 'corrida_9_7', rotulo: 'Corrida, 9,7 km/h', met: 9.8, validada: true }, // 12050
  { id: 'ciclismo_lazer', rotulo: 'Ciclismo, de 16 a 19 km/h', met: 6.8, validada: true }, // 01020 (o código 01030 é 12 a 13,9 mph, 8,0 MET)
  { id: 'bicicleta_ergometrica', rotulo: 'Bicicleta ergométrica', met: 7, validada: true }, // 02010
  { id: 'musculacao', rotulo: 'Musculação', met: 3.5, validada: true }, // 02054
  { id: 'musculacao_vigorosa', rotulo: 'Musculação, esforço vigoroso', met: 6, validada: true }, // 02050
  { id: 'natacao_moderada', rotulo: 'Natação, crawl, ritmo leve ou moderado', met: 5.8, validada: true }, // 18240
  { id: 'hidroginastica', rotulo: 'Hidroginástica', met: 5.5, validada: true }, // 18355
  { id: 'pilates', rotulo: 'Pilates', met: 3, validada: true }, // 02105
  { id: 'ioga', rotulo: 'Ioga (Hatha)', met: 2.5, validada: true }, // 02150
  { id: 'futebol', rotulo: 'Futebol recreativo', met: 7, validada: true }, // 15610
];

/**
 * RN-360: com uma atividade ou mais, o fator de atividade vai de 1,00 até este teto (1,40, AF-D26). Não há referência
 * publicada: é decisão clínica do plano (barra a contagem dupla do exercício), aceita pela clínica da Debby na P-08 em
 * 13/12/2026. `id` só para o `comItem` dos testes.
 */
export const TETO_FATOR_COM_ATIVIDADES: { id: 'teto_fator_atividades'; valor: number; fonte: string; validada: boolean } = {
  id: 'teto_fator_atividades',
  valor: 1.4,
  fonte: 'Decisão clínica do Plano 21 (AF-D26), aceita pela clínica na P-08',
  validada: true, // decisão clínica aceita em 13/12/2026 (sem referência publicada; exemplo derivado em formulas-portao.test.ts)
};

/** RN-360: parcela diária líquida = Σ (MET − 1) × peso (kg) × (minutos/60) × dias/7, sem contar o repouso duas vezes. */
export function parcelaAtividades(pesoKg: number, a: readonly { met: number; minutosDia: number; diasSemana: number }[]): number {
  exigirFinitos(pesoKg, ...a.flatMap((x) => [x.met, x.minutosDia, x.diasSemana]));
  return arredondar(
    a.reduce((s, x) => s + ((x.met - 1) * pesoKg * (x.minutosDia / 60) * x.diasSemana) / 7, 0),
    6,
  );
}

// ——— Fator de injúria (RN-361, AF-D27) ———

/**
 * Motivos e faixas do fator de injúria (Long et al., 1979, JPEN 3:452–456). NÃO LIGADOS (13/12/2026): o resumo do artigo
 * (PubMed 575168) não traz os números, e as reproduções divergem entre si (sepse de 1,4 a 1,8 numas, 1,5 ou 1,6 noutras;
 * queimadura de 1,5 a 2,1 numas, 1,75 noutras). Liga quando as faixas forem conferidas no artigo. O CHECK do banco é largo
 * (1,00 a 2,50); a faixa do motivo vale no serviço.
 */
export const FATORES_INJURIA: readonly { codigo: string; rotulo: string; min: number; max: number; fonte: string; validada: boolean }[] = [
  { codigo: 'cirurgia_eletiva', rotulo: 'Cirurgia eletiva', min: 1, max: 1.2, fonte: 'Long et al., 1979', validada: false },
  { codigo: 'trauma_esqueletico', rotulo: 'Trauma esquelético', min: 1.2, max: 1.35, fonte: 'Long et al., 1979', validada: false },
  { codigo: 'sepse', rotulo: 'Sepse', min: 1.4, max: 1.8, fonte: 'Long et al., 1979', validada: false },
  { codigo: 'queimadura', rotulo: 'Queimadura extensa', min: 1.5, max: 2.1, fonte: 'Long et al., 1979', validada: false },
];

// ——— Energia para o objetivo (RN-363, AF-D28) e regra de bolso (RN-365, AF-D30) ———

/** Premissa de Wishnofsky (1958): 7.700 kcal por kg de peso. */
const KCAL_POR_KG = 7700;

/**
 * Estimativa, nunca conduta (C-333): GET − (P atual − P desejado) × 7.700 ÷ dias (déficit ou superávit), em 6 casas. Sem
 * pisos de 1.200/1.500 kcal (não há fonte, RN-363). Os limites (peso de 30 a 300 kg, prazo de 7 a 730 dias) são do serviço.
 */
export function energiaParaObjetivo(e: { getKcal: number; pesoAtualKg: number; pesoDesejadoKg: number; prazoDias: number }): number {
  exigirFinitos(e.getKcal, e.pesoAtualKg, e.pesoDesejadoKg, e.prazoDias);
  if (e.prazoDias <= 0) throw new RangeError('Prazo inválido');
  return arredondar(e.getKcal - ((e.pesoAtualKg - e.pesoDesejadoKg) * KCAL_POR_KG) / e.prazoDias, 6);
}

/**
 * RN-365: faixas em kcal por kg de peso atual, só com a tabela e a fonte validadas pela Debby (AF-D30: não há referência
 * única, normas D-j). Calculada na tela, nunca gravada, só no painel. NÃO LIGADA (13/12/2026): as faixas abaixo são as de uso
 * comum, mas só se achou blog e material de estudo, sem diretriz que as traga; a `fonte` precisa de uma citação verificável
 * para a tela. `id` só para o `comItem` dos testes.
 */
export const REGRA_DE_BOLSO: {
  id: 'regra_de_bolso';
  validada: boolean;
  fonte: string;
  faixas: readonly { rotulo: string; deKcalKg: number; ateKcalKg: number }[];
} = {
  id: 'regra_de_bolso',
  validada: false, // sem fonte verificável (13/12/2026)
  fonte: 'A conferir na P-08',
  faixas: [
    { rotulo: 'Perda de peso', deKcalKg: 20, ateKcalKg: 25 },
    { rotulo: 'Manutenção do peso', deKcalKg: 25, ateKcalKg: 30 },
    { rotulo: 'Ganho de peso', deKcalKg: 30, ateKcalKg: 35 },
  ],
};

const numero = (v: number): string => formatarDecimal(v, casasDecimais(v));

/** RN-365: `null` sem a tabela validada (a seção não aparece); senão, uma linha por faixa com o total do dia em kcal inteiros. */
export function regraDeBolso(pesoKg: number): { rotulo: string; texto: string }[] | null {
  if (!REGRA_DE_BOLSO.validada) return null;
  exigirFinitos(pesoKg);
  return REGRA_DE_BOLSO.faixas.map((f) => ({
    rotulo: f.rotulo,
    texto: MSG_GASTO.regraFaixa(f.rotulo, numero(f.deKcalKg), numero(f.ateKcalKg), kcal(f.deKcalKg * pesoKg), kcal(f.ateKcalKg * pesoKg)),
  }));
}
