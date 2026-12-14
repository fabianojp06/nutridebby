import { arredondar } from '@/lib/numero';
import { MSG_ANTROPO } from './antropometria-constantes';

/**
 * Plano 21 (US-331, US-332, US-334; RN-334, RN-336, RN-356; AF-D34): fórmulas de composição corporal, puras. O servidor
 * calcula o que grava; o navegador usa as mesmas para a prévia (RNF-334). Só importa `@/lib/numero` e
 * `./antropometria-constantes` — nunca `./formulas` (que só reexporta este arquivo) nem módulo de servidor.
 * Unidades: kg, cm, anos, mm. Números em `number`; arredonda só na saída (densidade 5 casas, %G 2).
 *
 * PORTÃO POR FÓRMULA (AF-D34, C-332): nasceram `validada: true` só as do Apêndice A do MVP (JP 3, JP 7 e Siri). Em 13/12/2026 a
 * clínica deu o aval clínico (P-08, AF-P1) e os coeficientes foram conferidos contra a referência: ligados Guedes, Durnin e
 * Womersley, Faulkner e Weltman. Seguem `validada: false` Petroski (a equação da mulher diverge das reproduções publicadas) e o
 * fracionamento (Rocha e Würch sem fonte aberta conferida).
 * Ligar = PR de uma linha (`validada: true`) + o exemplo do artigo em `formulas-portao.test.ts` (a guarda falha sem ele).
 * Mudar coeficiente = `versao` + 1 (as linhas antigas guardam `versao_formulas`).
 */

export type Sexo = 'F' | 'M';
/** Os protocolos de antes do Plano 21 (`calcularGordura`, `densidadeJP`), para os importadores de hoje. */
export type Protocolo = 'jp3' | 'jp7';
export type ProtocoloId = 'jp3' | 'jp7' | 'guedes3' | 'durnin4' | 'faulkner4' | 'petroski4';

/** RN-334, §9.7: as 9 dobras (o formulário e os rótulos). As dobras de cada protocolo vêm de `PROTOCOLOS`, nunca daqui. */
export const DOBRAS = [
  { id: 'biceps', rotulo: 'Bíceps' },
  { id: 'triceps', rotulo: 'Tríceps' },
  { id: 'subescapular', rotulo: 'Subescapular' },
  { id: 'axilar_media', rotulo: 'Axilar média' },
  { id: 'peitoral', rotulo: 'Peitoral' },
  { id: 'abdominal', rotulo: 'Abdominal' },
  { id: 'suprailiaca', rotulo: 'Supra-ilíaca' },
  { id: 'coxa', rotulo: 'Coxa' },
  { id: 'panturrilha_medial', rotulo: 'Panturrilha medial' },
] as const satisfies readonly { id: string; rotulo: string }[];
export type DobraId = (typeof DOBRAS)[number]['id'];

/** População em que a fórmula foi criada (aviso sem bloqueio, RN-356). `fonteNaoRevisada`: tese ou dissertação. */
export type Populacao = { texto: string; idadeMin?: number; idadeMax?: number; imcMin?: number; fonteNaoRevisada?: string };

export type DefProtocolo = {
  id: ProtocoloId;
  nome: Record<Sexo, string>;
  referencia: string;
  populacao: Record<Sexo, Populacao>;
  dobras: Record<Sexo, readonly DobraId[]>;
  temDensidade: boolean;
  versao: number;
  validada: boolean;
};

const JP_REFERENCIA = 'Jackson e Pollock (1978), Br J Nutr 40:497–504; Jackson, Pollock e Ward (1980), Med Sci Sports Exerc 12:175–181';
// Jackson e Pollock (1978): 308 homens de 18 a 61 anos; Jackson, Pollock e Ward (1980): 249 mulheres de 18 a 55 anos
const JP_POPULACAO: Record<Sexo, Populacao> = { M: { texto: '18 a 61 anos', idadeMin: 18, idadeMax: 61 }, F: { texto: '18 a 55 anos', idadeMin: 18, idadeMax: 55 } };
const SETE: readonly DobraId[] = ['peitoral', 'axilar_media', 'triceps', 'subescapular', 'abdominal', 'suprailiaca', 'coxa'];

/**
 * Os 6 protocolos de dobras (US-332). As listas são `readonly` só no tipo (nunca `Object.freeze`): os testes ligam
 * `validada` e trocam `versao` pelo `comItem` (`test/formulas.ts`).
 */
export const PROTOCOLOS: readonly DefProtocolo[] = [
  {
    id: 'jp3',
    nome: { M: 'Jackson e Pollock, 3 dobras (1978)', F: 'Jackson, Pollock e Ward, 3 dobras (1980)' },
    referencia: JP_REFERENCIA,
    populacao: JP_POPULACAO,
    dobras: { M: ['peitoral', 'abdominal', 'coxa'], F: ['triceps', 'suprailiaca', 'coxa'] },
    temDensidade: true,
    versao: 1,
    validada: true, // Apêndice A do MVP (exemplos em formulas-portao.test.ts)
  },
  {
    id: 'jp7',
    nome: { M: 'Jackson e Pollock, 7 dobras (1978)', F: 'Jackson, Pollock e Ward, 7 dobras (1980)' },
    referencia: JP_REFERENCIA,
    populacao: JP_POPULACAO,
    dobras: { M: SETE, F: SETE },
    temDensidade: true,
    versao: 1,
    validada: true, // Apêndice A do MVP (exemplos em formulas-portao.test.ts)
  },
  {
    id: 'guedes3',
    nome: { M: 'Guedes, 3 dobras (1985)', F: 'Guedes, 3 dobras (1985)' },
    referencia: 'Guedes (1985), dissertação de mestrado',
    // faixa etária da amostra (universitários) a confirmar na dissertação; só afeta o aviso de população
    populacao: {
      M: { texto: '18 a 30 anos', idadeMin: 18, idadeMax: 30, fonteNaoRevisada: 'dissertação de mestrado' },
      F: { texto: '18 a 30 anos', idadeMin: 18, idadeMax: 30, fonteNaoRevisada: 'dissertação de mestrado' },
    },
    dobras: { M: ['triceps', 'abdominal', 'suprailiaca'], F: ['subescapular', 'suprailiaca', 'coxa'] },
    temDensidade: true,
    versao: 1,
    validada: true, // conferido na P-08 (AF-P1, 13/12/2026); exemplo em formulas-portao.test.ts
  },
  {
    id: 'durnin4',
    nome: { M: 'Durnin e Womersley, 4 dobras (1974)', F: 'Durnin e Womersley, 4 dobras (1974)' },
    referencia: 'Durnin e Womersley (1974), Br J Nutr 32:77–97',
    // 209 homens de 17 a 72 anos e 272 mulheres de 16 a 68 anos
    populacao: { M: { texto: '17 a 72 anos', idadeMin: 17, idadeMax: 72 }, F: { texto: '16 a 68 anos', idadeMin: 16, idadeMax: 68 } },
    dobras: { M: ['biceps', 'triceps', 'subescapular', 'suprailiaca'], F: ['biceps', 'triceps', 'subescapular', 'suprailiaca'] },
    temDensidade: true,
    versao: 1,
    validada: true, // conferido na P-08 (AF-P1, 13/12/2026); exemplo em formulas-portao.test.ts
  },
  {
    id: 'faulkner4',
    nome: { M: 'Faulkner, 4 dobras (1968)', F: 'Faulkner, 4 dobras (1968)' },
    referencia: 'Faulkner (1968), capítulo de livro',
    // a fonte é um capítulo de livro, sem a faixa etária da amostra
    populacao: { M: { texto: 'adultos' }, F: { texto: 'adultos' } },
    dobras: { M: ['triceps', 'subescapular', 'abdominal', 'suprailiaca'], F: ['triceps', 'subescapular', 'abdominal', 'suprailiaca'] },
    temDensidade: false,
    versao: 1,
    validada: true, // conferido na P-08 (AF-P1, 13/12/2026); exemplo em formulas-portao.test.ts
  },
  {
    id: 'petroski4',
    nome: { M: 'Petroski, 4 dobras (1995)', F: 'Petroski, 4 dobras (1995)' },
    referencia: 'Petroski (1995), tese de doutorado',
    // a conferir na P-08 (AF-P1): homens de 18 a 66 anos e mulheres de 18 a 51 anos; variante da mulher com axilar média, supra-ilíaca,
    // coxa e panturrilha medial (e peso e altura), a do homem com subescapular, tríceps, supra-ilíaca e panturrilha medial
    populacao: {
      M: { texto: '18 a 66 anos', idadeMin: 18, idadeMax: 66, fonteNaoRevisada: 'tese de doutorado' },
      F: { texto: '18 a 51 anos', idadeMin: 18, idadeMax: 51, fonteNaoRevisada: 'tese de doutorado' },
    },
    dobras: { M: ['triceps', 'subescapular', 'suprailiaca', 'panturrilha_medial'], F: ['axilar_media', 'suprailiaca', 'coxa', 'panturrilha_medial'] },
    temDensidade: true,
    versao: 1,
    validada: false, // a conferir na P-08 (AF-P1)
  },
];

/** Weltman (US-334, RN-336, AF-D40): dois sítios abdominais, a conta usa a média. `id` só para o `comItem` dos testes. */
export const WELTMAN: { id: 'weltman'; versao: number; validada: boolean; referencia: string; populacao: Populacao } = {
  id: 'weltman',
  versao: 1,
  validada: true, // conferido na P-08 (AF-P1, 13/12/2026): coeficientes dos abstracts de 1987 e 1988; exemplo em formulas-portao.test.ts
  referencia: 'Weltman et al. (1987), Hum Biol 59(3); Weltman et al. (1988), Am J Clin Nutr 48:1179–1183',
  populacao: { texto: 'adultos com obesidade', imcMin: 30 },
};

/** Fracionamento (US-331, RN-339): calculado na leitura, nunca gravado. `id` só para o `comItem` dos testes. */
export const FRACIONAMENTO: { id: 'fracionamento'; versao: number; validada: boolean; fontes: readonly string[] } = {
  id: 'fracionamento',
  versao: 1,
  validada: false, // a conferir na P-08 (AF-P1): Von Döbeln/Rocha (massa óssea) e Würch (massa residual)
  fontes: [MSG_ANTROPO.fonteMassaOssea, MSG_ANTROPO.fonteMassaResidual],
};

export const protocolosValidados = (): readonly DefProtocolo[] => PROTOCOLOS.filter((p) => p.validada);

function protocolo(id: string): DefProtocolo | undefined {
  return PROTOCOLOS.find((p) => p.id === id);
}

export function dobrasDoProtocolo(p: ProtocoloId, sexo: Sexo): readonly DobraId[] {
  const def = protocolo(p);
  if (!def) throw new Error('protocolo desconhecido');
  return def.dobras[sexo];
}

/** Rótulo de 'nenhum' (AF-D73), o mesmo do mapa local de hoje. */
export const SEM_PROTOCOLO = '—';
/** Sem sexo, o JP não tem um autor só (1978 é dos homens, 1980 das mulheres): o nome neutro, sem ano. */
const NOME_SEM_SEXO: Partial<Record<ProtocoloId, string>> = { jp3: 'Jackson-Pollock, 3 dobras', jp7: 'Jackson-Pollock, 7 dobras' };

/** Fonte única do rótulo do protocolo (tela, PDF, exportação). Id fora do CHECK `anthropometry_protocolo_valido` lança. */
export function rotuloDoProtocolo(id: string, sexo: Sexo | null): string {
  if (id === 'nenhum') return SEM_PROTOCOLO;
  const def = protocolo(id);
  if (!def) throw new Error('protocolo desconhecido'); // a mensagem nunca leva o valor (regra 3)
  if (sexo === null) return NOME_SEM_SEXO[def.id] ?? def.nome.M;
  return def.nome[sexo];
}

/** Avisos de população (RN-356): nunca bloqueiam. */
export function avisosDePopulacao(p: Populacao, d: { idade: number; imc: number | null }): string[] {
  const avisos: string[] = [];
  const foraDaIdade = (p.idadeMin !== undefined && d.idade < p.idadeMin) || (p.idadeMax !== undefined && d.idade > p.idadeMax);
  const foraDoImc = p.imcMin !== undefined && d.imc !== null && d.imc < p.imcMin;
  if (foraDaIdade || foraDoImc) avisos.push(MSG_ANTROPO.foraDaPopulacao(p.texto));
  if (p.fonteNaoRevisada) avisos.push(MSG_ANTROPO.fonteNaoRevisada(p.fonteNaoRevisada));
  return avisos;
}

// ——— Densidade ———

// Apêndice A do MVP. D = a − b·S + c·S² − d·I
const COEF_JP: Record<Protocolo, Record<Sexo, readonly [number, number, number, number]>> = {
  jp3: { M: [1.10938, 0.0008267, 0.0000016, 0.0002574], F: [1.0994921, 0.0009929, 0.0000023, 0.0001392] },
  jp7: { M: [1.112, 0.00043499, 0.00000055, 0.00028826], F: [1.097, 0.00046971, 0.00000056, 0.00012828] },
};

export function densidadeJP(p: Protocolo, sexo: Sexo, somaMm: number, idade: number): number {
  const [a, b, c, d] = COEF_JP[p][sexo];
  return a - b * somaMm + c * somaMm * somaMm - d * idade;
}

// Guedes (1985). D = a − b·log10(S). Homem: tríceps, supra-ilíaca, abdominal; mulher: subescapular, supra-ilíaca, coxa.
// Conferido na P-08 (AF-P1, 13/12/2026) contra reproduções publicadas (Guedes, 1985 não está em acesso aberto).
const COEF_GUEDES: Record<Sexo, readonly [number, number]> = { M: [1.17136, 0.06706], F: [1.1665, 0.07063] };

// Durnin e Womersley (1974), tabela das 4 dobras (bíceps, tríceps, subescapular, supra-ilíaca). D = c − m·log10(S), com c e m
// pela faixa etária: [idade máxima da faixa, c, m]: até 16 anos (a tabela traz "< 17"), 17 a 19, 20 a 29, 30 a 39, 40 a 49 e 50 ou mais.
// Conferido na P-08 (AF-P1, 13/12/2026) contra a tabela de constantes do artigo (topendsports.com/testing/density-durnin-womersley.htm).
const COEF_DURNIN: Record<Sexo, readonly (readonly [number, number, number])[]> = {
  M: [
    [16, 1.1533, 0.0643],
    [19, 1.162, 0.063],
    [29, 1.1631, 0.0632],
    [39, 1.1422, 0.0544],
    [49, 1.162, 0.07],
    [Number.POSITIVE_INFINITY, 1.1715, 0.0779],
  ],
  F: [
    [16, 1.1369, 0.0598],
    [19, 1.1549, 0.0678],
    [29, 1.1599, 0.0717],
    [39, 1.1423, 0.0632],
    [49, 1.1333, 0.0612],
    [Number.POSITIVE_INFINITY, 1.1339, 0.0645],
  ],
};

// Petroski (1995), com X = soma das 4 dobras em mm, I em anos, P em kg e A em cm. A tese tem mais de uma variante por sexo;
// dobras e coeficientes vêm sempre da MESMA variante. a conferir na P-08 (AF-P1):
// Homem, variante subescapular, tríceps, supra-ilíaca, panturrilha medial (sem peso e altura):
//   D = 1,10726863 − 0,00081201·X + 0,00000212·X² − 0,00041761·I
// Mulher, variante axilar média, supra-ilíaca, coxa, panturrilha medial (com peso e altura):
//   D = 1,03465850 − 0,00063129·X + 0,00000187·X² − 0,00031165·I − 0,00048890·P + 0,00051345·A
//   (a 1,02902361 − 0,00067159·X + … é da variante subescapular, tríceps, supra-ilíaca, panturrilha medial: não usar com estas dobras)
function densidadePetroski(sexo: Sexo, x: number, idade: number, pesoKg: number, alturaCm: number): number {
  if (sexo === 'M') return 1.10726863 - 0.00081201 * x + 0.00000212 * x * x - 0.00041761 * idade;
  return 1.0346585 - 0.00063129 * x + 0.00000187 * x * x - 0.00031165 * idade - 0.0004889 * pesoKg + 0.00051345 * alturaCm;
}

// Faulkner (1968): %G = 0,153·S + 5,783 (tríceps, subescapular, supra-ilíaca, abdominal), sem densidade.
// Conferido na P-08 (AF-P1, 13/12/2026).
const faulkner = (soma: number) => 0.153 * soma + 5.783;

// Weltman et al., com a média dos dois abdomes (cm), P em kg e A em cm. Conferido nos abstracts originais (P-08, 13/12/2026)
// Homem (Weltman, Seip e Tran, 1987, Hum Biol 59(3)): %G = 0,31457·abdome − 0,10969·P + 10,8336
// Mulher (Weltman et al., 1988, Am J Clin Nutr 48:1179–1183): %G = 0,11077·abdome − 0,17666·A + 0,14354·P + 51,03301
function weltman(sexo: Sexo, abdome: number, pesoKg: number, alturaCm: number): number {
  if (sexo === 'M') return 0.31457 * abdome - 0.10969 * pesoKg + 10.8336;
  return 0.11077 * abdome - 0.17666 * alturaCm + 0.14354 * pesoKg + 51.03301;
}

/** Siri (1961): %G = 495 / D − 450. */
export const siri = (densidade: number): number => 495 / densidade - 450;

/**
 * Normalização única das dobras (servidor e prévia do navegador): cada valor arredondado a 1 casa,
 * como é gravado; fora de [1, 100] mm (ou não numérico) vale ausente.
 */
export function dobrasNormalizadas(brutas: Partial<Record<DobraId, number | null | undefined>>): Partial<Record<DobraId, number>> {
  const r: Partial<Record<DobraId, number>> = {};
  for (const d of DOBRAS) {
    const v = brutas[d.id];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 100) r[d.id] = arredondar(v, 1);
  }
  return r;
}

export type ResultadoGordura = { ok: true; densidade: number; percGordura: number } | { ok: false; faltando: DobraId[] };

const presente = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * %G do JP (o caminho de antes do Plano 21, sem portão). Faltando dobra, não calcula (US-013 "Dobra faltando"). A densidade
 * gravada tem 5 casas e o %G 2, mas o %G sai da densidade SEM arredondar (arredondar antes muda a 2ª casa).
 */
export function calcularGordura(p: Protocolo, sexo: Sexo, idade: number, dobras: Partial<Record<DobraId, number | null>>): ResultadoGordura {
  if (!Number.isFinite(idade)) throw new RangeError('Idade inválida para o cálculo do % de gordura');
  const necessarias = dobrasDoProtocolo(p, sexo);
  const faltando = necessarias.filter((d) => !presente(dobras[d]));
  if (faltando.length) return { ok: false, faltando };
  const soma = necessarias.reduce((s, d) => s + (dobras[d] as number), 0);
  const densidade = densidadeJP(p, sexo, soma, idade);
  return { ok: true, densidade: arredondar(densidade, 5), percGordura: arredondar(siri(densidade), 2) };
}

export type ResultadoComposicao =
  | { ok: true; densidade: number | null; percGordura: number; versao: number }
  | { ok: false; motivo: 'faltando'; faltando: DobraId[] }
  | { ok: false; motivo: 'indisponivel' };

export type EntradaComposicao =
  | { metodo: 'dobras'; protocolo: ProtocoloId; sexo: Sexo; idade: number; pesoKg: number; alturaCm: number; dobras: Partial<Record<DobraId, number>> }
  | { metodo: 'weltman'; sexo: Sexo; pesoKg: number; alturaCm: number; abdome1Cm: number; abdome2Cm: number };

function exigirFinitos(...v: number[]) {
  if (!v.every(Number.isFinite)) throw new RangeError('Entrada inválida para o cálculo do % de gordura');
}

/**
 * %G da avaliação (dobras ou Weltman), com o portão: protocolo (ou Weltman) com `validada: false` → `indisponivel`
 * ("Protocolo indisponível."), antes de olhar as dobras. A densidade sai com 5 casas e o %G com 2, calculado da densidade
 * sem arredondar. `versao` = a do protocolo (ou do Weltman), gravada em `versao_formulas`.
 */
export function calcularComposicao(e: EntradaComposicao): ResultadoComposicao {
  if (e.metodo === 'weltman') {
    if (!WELTMAN.validada) return { ok: false, motivo: 'indisponivel' };
    exigirFinitos(e.pesoKg, e.alturaCm, e.abdome1Cm, e.abdome2Cm);
    const media = (e.abdome1Cm + e.abdome2Cm) / 2;
    return { ok: true, densidade: null, percGordura: arredondar(weltman(e.sexo, media, e.pesoKg, e.alturaCm), 2), versao: WELTMAN.versao };
  }
  const def = protocolo(e.protocolo);
  if (!def || !def.validada) return { ok: false, motivo: 'indisponivel' };
  exigirFinitos(e.idade, e.pesoKg, e.alturaCm);
  const necessarias = def.dobras[e.sexo];
  // dobra de 0 mm não existe (o formulário aceita de 1 a 100) e zeraria o log10 das fórmulas logarítmicas
  const faltando = necessarias.filter((d) => !(presente(e.dobras[d]) && (e.dobras[d] as number) > 0));
  if (faltando.length) return { ok: false, motivo: 'faltando', faltando };
  const soma = necessarias.reduce((s, d) => s + (e.dobras[d] as number), 0);
  let densidade: number;
  switch (def.id) {
    case 'jp3':
    case 'jp7':
      densidade = densidadeJP(def.id, e.sexo, soma, e.idade);
      break;
    case 'guedes3': {
      const [a, b] = COEF_GUEDES[e.sexo];
      densidade = a - b * Math.log10(soma);
      break;
    }
    case 'durnin4': {
      const [, c, m] = COEF_DURNIN[e.sexo].find(([max]) => e.idade <= max)!;
      densidade = c - m * Math.log10(soma);
      break;
    }
    case 'petroski4':
      densidade = densidadePetroski(e.sexo, soma, e.idade, e.pesoKg, e.alturaCm);
      break;
    case 'faulkner4':
      return { ok: true, densidade: null, percGordura: arredondar(faulkner(soma), 2), versao: def.versao };
  }
  return { ok: true, densidade: arredondar(densidade, 5), percGordura: arredondar(siri(densidade), 2), versao: def.versao };
}

/** Massa livre de gordura: P × (1 − %G/100). */
export const mlg = (pesoKg: number, percGordura: number): number => pesoKg * (1 - percGordura / 100);

/**
 * Fracionamento em 4 massas (US-331), na leitura, nunca gravado (RN-339). `null` com `FRACIONAMENTO.validada = false`.
 * Massa gorda = P × %G/100. Sem os dois diâmetros, só a massa gorda (`faltamDiametros`). a conferir na P-08 (AF-P1):
 * - massa óssea (Von Döbeln, modificada por Rocha, 1975) = 3,02 × (A² × punho × fêmur × 400)^0,712, tudo em metros;
 * - massa residual (Würch, 1974) = P × 0,241 (homem) ou P × 0,209 (mulher);
 * - massa muscular = P − (gorda + óssea + residual).
 */
export function fracionamento(e: { pesoKg: number; alturaCm: number; percGordura: number; sexo: Sexo; punhoCm: number | null; femurCm: number | null }): {
  massaGorda: number;
  massaOssea: number | null;
  massaResidual: number | null;
  massaMuscular: number | null;
} | null {
  if (!FRACIONAMENTO.validada) return null;
  const massaGorda = (e.pesoKg * e.percGordura) / 100;
  if (e.punhoCm === null || e.femurCm === null) return { massaGorda, massaOssea: null, massaResidual: null, massaMuscular: null };
  const alturaM = e.alturaCm / 100;
  const massaOssea = 3.02 * (alturaM ** 2 * (e.punhoCm / 100) * (e.femurCm / 100) * 400) ** 0.712;
  const massaResidual = e.pesoKg * (e.sexo === 'M' ? 0.241 : 0.209);
  return { massaGorda, massaOssea, massaResidual, massaMuscular: e.pesoKg - (massaGorda + massaOssea + massaResidual) };
}
