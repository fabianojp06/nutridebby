/**
 * Plano 21 (RN-338 a RN-341, AF-D7, AF-D10 a AF-D13, AF-D44, AF-D69): ferramentas puras da avaliação física. Só importa
 * `@/lib/numero`, `./datas`, `./antropometria-constantes` e o tipo `Sexo` de `./formulas-composicao` (sem servidor: o
 * formulário `'use client'` e o portal podem importar; nunca `./formulas`, que só reexporta).
 *
 * `metodo_composicao` e `fase` aceitam nulo (linha anterior ao Plano 21, sem backfill). TODO leitor decide por
 * `metodoDaAvaliacao`/`faseDaAvaliacao`; comparar o valor cru fica só aqui e no serviço de gravação (guarda de busca em
 * `avaliacao-guardas.test.ts`).
 *
 * ESTIMATIVA NÃO É CONDUTA (C-333, RN-339): classificação, RCQ, faixa de peso, superfície corporal e a faixa de ganho da
 * gestação são calculadas na leitura, só no painel, nunca gravadas, nunca no PDF, no app ou na IA; o texto diz "segundo
 * {referência}" (textos em `MSG_ANTROPO`, teste em `textos-avaliacao.test.ts`).
 *
 * PORTÃO (AF-D34, C-332): toda ferramenta nasce `validada: false` (C-332 só valida o Apêndice A do MVP) e devolve `null`
 * até a Debby conferir a referência na P-08 (AF-P1); a tela não a mostra (o botão "Estimar peso" some, US-335). Ligar = PR
 * de uma linha (`validada: true`) + o exemplo do artigo em `formulas-portao.test.ts` (chave `ferramentas/<id>`).
 */
import { arredondar, formatarDecimal } from '@/lib/numero';
import { FASES, METODOS, MSG_ANTROPO, type Fase, type Lado, type MetodoComposicao } from './antropometria-constantes';
import { idadeEm } from './datas';
import type { Sexo } from './formulas-composicao';

export type LinhaComMetodo = { metodoComposicao: string | null; protocolo: string; percGordura: number | null };

/** Idade a partir da qual a avaliação legada (sem fase gravada) é de idoso (RN-338). */
const IDADE_IDOSO = 60;

const ehMetodo = (v: string): v is MetodoComposicao => (METODOS as readonly string[]).includes(v);
const ehFase = (v: string): v is Fase => (FASES as readonly string[]).includes(v);

/**
 * O método de composição da avaliação: o gravado vence; nulo (legado) → `dobras` com protocolo `jp3`/`jp7`, senão `nenhum`.
 * O serviço anterior ao Plano 21 só gravava %G com `jp3`/`jp7`, então nenhuma linha legada tem `nenhum` com %G (teste).
 */
export function metodoDaAvaliacao(row: LinhaComMetodo): MetodoComposicao {
  if (row.metodoComposicao !== null) {
    // o CHECK anthropometry_metodo_valido não deixa gravar outro valor; a mensagem nunca leva o valor (regra 3)
    if (!ehMetodo(row.metodoComposicao)) throw new Error('método de composição desconhecido');
    return row.metodoComposicao;
  }
  return row.protocolo === 'jp3' || row.protocolo === 'jp7' ? 'dobras' : 'nenhum';
}

/** A fase da avaliação: a gravada vence; nula (legado) → `idoso` com 60 anos ou mais na data da avaliação, senão `adulto`. */
export function faseDaAvaliacao(row: { fase: string | null; data: string }, nascimento: string | null): Fase {
  if (row.fase !== null) {
    if (!ehFase(row.fase)) throw new Error('fase da avaliação desconhecida');
    return row.fase;
  }
  return fasePadrao(nascimento, row.data);
}

/** RN-341: a fase que o formulário sugere (editável): 60 anos ou mais na data → `idoso`; sem nascimento → `adulto`. */
export function fasePadrao(nascimento: string | null, data: string): 'adulto' | 'idoso' {
  return nascimento !== null && idadeEm(nascimento, data) >= IDADE_IDOSO ? 'idoso' : 'adulto';
}

// ---------------------------------------------------------------------------------------------------------------------
// Ferramentas (US-335, US-336)

export type IdFerramenta = 'imc_oms' | 'imc_lipschitz' | 'rcq_oms' | 'faixa_peso' | 'mosteller' | 'chumlea_altura' | 'chumlea_peso' | 'ganho_gestacional';
export type DefReferencia = { id: IdFerramenta; texto: string; versao: number; validada: boolean };

/**
 * A referência de cada ferramenta. `readonly` só no tipo (nunca `Object.freeze`): os testes ligam `validada` pelo `comItem`
 * (`test/formulas.ts`) sobre `Object.values(REFERENCIAS)`. Em 13/12/2026 (P-08, AF-P1) foram ligadas imc_oms, imc_lipschitz, rcq_oms, faixa_peso e mosteller; seguem `false` chumlea_altura, chumlea_peso e ganho_gestacional (ver o manual técnico).
 */
export const REFERENCIAS: Record<IdFerramenta, DefReferencia> = {
  // conferido (P-08): cortes 18,5 / 25 / 30 / 35 / 40
  imc_oms: { id: 'imc_oms', texto: 'OMS (2000), WHO Technical Report Series 894', versao: 1, validada: true },
  // conferido (P-08): cortes 22 e 27
  imc_lipschitz: { id: 'imc_lipschitz', texto: 'Lipschitz (1994), Prim Care 21:55–67', versao: 1, validada: true },
  // conferido (P-08): pontos de corte 0,85 (mulheres) e 0,90 (homens), os da spec §6.2
  rcq_oms: { id: 'rcq_oms', texto: 'OMS (2008), Waist circumference and waist–hip ratio: report of a WHO expert consultation (publicado em 2011)', versao: 1, validada: true },
  // conferido (P-08): a eutrofia da OMS (18,5 a 24,9) no adulto e a de Lipschitz (22 a 27) no idoso
  faixa_peso: { id: 'faixa_peso', texto: 'OMS (2000), WHO TRS 894 (adulto); Lipschitz (1994), Prim Care 21:55–67 (idoso)', versao: 1, validada: true },
  // conferido (P-08): SC (m²) = √(altura em cm × peso em kg / 3600)
  mosteller: { id: 'mosteller', texto: 'Mosteller (1987), N Engl J Med 317:1098', versao: 1, validada: true },
  // a conferir na P-08 (AF-P1): coeficientes e o lado da medida
  chumlea_altura: { id: 'chumlea_altura', texto: 'Chumlea, Roche e Steinbaugh (1985), J Am Geriatr Soc 33:116–120', versao: 1, validada: false },
  // a conferir na P-08 (AF-P1): coeficientes e o lado das medidas
  chumlea_peso: { id: 'chumlea_peso', texto: 'Chumlea et al. (1988), J Am Diet Assoc 88:564–568', versao: 1, validada: false },
  // a conferir na P-08 (AF-P1): faixas de Surita et al. (2023) / MS (2022), construídas sobre as curvas de Kac et al. (2021)
  // (Am J Clin Nutr 113:1351–1360), que sozinhas não são recomendação de ganho; e o documento do MS que as adota
  ganho_gestacional: {
    id: 'ganho_gestacional',
    texto: 'Surita et al. (2023), Rev Bras Ginecol Obstet 45:104–108 (com base em Carrilho et al. e nas curvas de Kac et al., 2021); Ministério da Saúde (2022)',
    versao: 1,
    validada: false,
  },
};

const ligada = (id: IdFerramenta): boolean => REFERENCIAS[id].validada;

/**
 * O IMC classificado é o que a tela mostra. Na avaliação atual (formulário e detalhe) a tela mostra 2 casas (a coluna `imc` do
 * banco também tem 2), então 27,04 é "Sobrepeso" no Lipschitz e 24,96 segue "Eutrofia" na OMS (< 25). O IMC pré-gestacional
 * aparece com 1 casa ("24,0", US-336), e a classificação dele usa 1 casa. A spec não fixa a precisão (US-335 só dá 27,3 e 23,0).
 */
const imcDaTela = (imc: number, casas: 1 | 2 = 2): number => arredondar(imc, casas);
const imcDe = (pesoKg: number, alturaCm: number): number => pesoKg / (alturaCm / 100) ** 2;
/** Número curto: "8", "12", "9,7" (sem ",0"), para as faixas de ganho gestacional. */
const enxuto = (v: number): string => formatarDecimal(v, 1).replace(/,0$/, '');

/** OMS (2000), adulto. a conferir na P-08 (AF-P1). */
function faixaOms(imc: number, casas: 1 | 2 = 2): string {
  const v = imcDaTela(imc, casas);
  const f = MSG_ANTROPO.faixasImc;
  if (v < 18.5) return f.baixoPeso;
  if (v < 25) return f.eutrofia;
  if (v < 30) return f.sobrepeso;
  if (v < 35) return f.obesidade1;
  if (v < 40) return f.obesidade2;
  return f.obesidade3;
}

/** Lipschitz (1994), 60 anos ou mais: abaixo de 22, de 22 a 27, acima de 27. a conferir na P-08 (AF-P1). */
function faixaLipschitz(imc: number): string {
  const v = imcDaTela(imc);
  const f = MSG_ANTROPO.faixasImc;
  if (v < 22) return f.baixoPeso;
  if (v <= 27) return f.eutrofia;
  return f.sobrepeso;
}

/** RN-339: adulto pela OMS, idoso por Lipschitz; gestante nunca (o IMC atual não se classifica na gestação, `imcGestante`). */
export function classificarImc(imc: number, fase: Fase): { faixa: string; texto: string } | null {
  if (fase === 'adulto') {
    if (!ligada('imc_oms')) return null;
    const faixa = faixaOms(imc);
    return { faixa, texto: MSG_ANTROPO.imcAdulto(faixa) };
  }
  if (fase === 'idoso') {
    if (!ligada('imc_lipschitz')) return null;
    const faixa = faixaLipschitz(imc);
    return { faixa, texto: MSG_ANTROPO.imcIdoso(faixa) };
  }
  return null;
}

/** Pontos de corte da RCQ (OMS, 2008), os da spec §6.2. a conferir na P-08 (AF-P1). */
const CORTE_RCQ: Record<Sexo, number> = { F: 0.85, M: 0.9 };

/**
 * RN-339: relação cintura/quadril com o ponto de corte por sexo, nunca "risco aumentado" sozinho. A posição é a do valor
 * de 2 casas (o que a tela mostra). Sem cintura ou quadril → `{ faltando }`; sem sexo no cadastro → `null` (sem corte).
 * Os cortes da OMS (2008) valem para adultos: gestante ou menor de 18 anos → `null` (indisponível, como o IMC e a faixa de peso
 * da gestante). `contexto` ausente = adulto (fase e idade desconhecidas não bloqueiam).
 */
export function rcq(
  cinturaCm: number | null,
  quadrilCm: number | null,
  sexo: Sexo | null,
  contexto: { fase?: Fase; idade?: number | null } = {},
): { valor: number; corte: number; posicao: 'acima' | 'abaixo' | 'no'; texto: string } | { faltando: string } | null {
  if (!ligada('rcq_oms')) return null;
  if (contexto.fase === 'gestante' || (contexto.idade != null && contexto.idade < 18)) return null;
  if (cinturaCm === null || quadrilCm === null || quadrilCm <= 0) return { faltando: MSG_ANTROPO.rcqFaltando };
  if (sexo === null) return null;
  const valor = arredondar(cinturaCm / quadrilCm, 2);
  const corte = CORTE_RCQ[sexo];
  const posicao = valor > corte ? 'acima' : valor < corte ? 'abaixo' : 'no';
  const texto = MSG_ANTROPO.rcq(
    formatarDecimal(valor, 2),
    sexo === 'F' ? 'mulheres' : 'homens',
    formatarDecimal(corte, 2),
    posicao === 'acima' ? 'acima do' : posicao === 'abaixo' ? 'abaixo do' : 'no',
  );
  return { valor, corte, posicao, texto };
}

/** A eutrofia de cada fase: a da classificação (a mesma referência), em IMC. a conferir na P-08 (AF-P1). */
const EUTROFIA: Record<'adulto' | 'idoso', { de: number; ate: number; referencia: string; classificacao: IdFerramenta }> = {
  adulto: { de: 18.5, ate: 24.9, referencia: 'OMS', classificacao: 'imc_oms' },
  idoso: { de: 22, ate: 27, referencia: 'Lipschitz', classificacao: 'imc_lipschitz' },
};

/**
 * RN-339, AF-D11: a faixa de peso pela eutrofia do IMC da fase (nunca "peso ideal"). Precisa de `faixa_peso` e da
 * classificação da fase ligadas; gestante → `null`.
 */
export function faixaDePesoPeloImc(alturaCm: number, fase: Fase): { deKg: number; ateKg: number; texto: string } | null {
  if (fase === 'gestante' || !ligada('faixa_peso')) return null;
  const e = EUTROFIA[fase];
  if (!ligada(e.classificacao) || alturaCm <= 0) return null;
  const m2 = (alturaCm / 100) ** 2;
  const deKg = e.de * m2;
  const ateKg = e.ate * m2;
  return {
    deKg,
    ateKg,
    texto: MSG_ANTROPO.faixaDePeso(formatarDecimal(deKg, 1), formatarDecimal(ateKg, 1), formatarDecimal(e.de, 1), formatarDecimal(e.ate, 1), e.referencia),
  };
}

/** AF-D44: superfície corporal de Mosteller (1987), √(A × P / 3600), com 2 casas no texto. */
export function superficieCorporal(pesoKg: number, alturaCm: number): { m2: number; texto: string } | null {
  if (!ligada('mosteller') || pesoKg <= 0 || alturaCm <= 0) return null;
  const m2 = Math.sqrt((alturaCm * pesoKg) / 3600);
  return { m2, texto: MSG_ANTROPO.superficieCorporal(formatarDecimal(m2, 2)) };
}

/**
 * RN-340: o lado das medidas de Chumlea (altura do joelho, braço relaxado, panturrilha e dobra subescapular). O protocolo
 * de Chumlea mede o lado esquerdo — a conferir na P-08 (AF-P1). A estimativa nunca usa o outro lado.
 */
export const LADO_DE_CHUMLEA: Lado = 'e';
/** O ano de cada estimativa, para o `avisoChumlea`. */
export const ANO_CHUMLEA = { altura: 1985, peso: 1988 } as const;
/**
 * A população de cada estimativa, para o `avisoChumlea` (revisão de normas, N-02): a altura (1985) foi criada com pessoas de
 * 60 a 90 anos e o peso (1988) com pessoas de 65 a 104 anos. a conferir na P-08 (AF-P1).
 */
export const POPULACAO_CHUMLEA = { altura: 'pessoas de 60 a 90 anos', peso: 'pessoas de 65 a 104 anos' } as const;

/**
 * Altura (cm) pela altura do joelho (Chumlea, Roche e Steinbaugh, 1985), criada com pessoas de 60 a 90 anos (`POPULACAO_CHUMLEA`; o aviso fica na
 * tela, sem bloquear). Homem: 64,19 − 0,04 × idade + 2,02 × joelho; mulher: 84,88 − 0,24 × idade + 1,83 × joelho.
 * a conferir na P-08 (AF-P1).
 */
export function estimarAlturaChumlea(joelhoCm: number, idade: number, sexo: Sexo): number | null {
  if (!ligada('chumlea_altura')) return null;
  return sexo === 'M' ? 64.19 - 0.04 * idade + 2.02 * joelhoCm : 84.88 - 0.24 * idade + 1.83 * joelhoCm;
}

const NOME_DO_LADO: Record<Lado, string> = { d: 'direito', e: 'esquerdo' };

/**
 * Peso (kg) por Chumlea et al. (1988), com as quatro medidas do `LADO_DE_CHUMLEA` (campos próprios `estimativa_*` do
 * formulário, independentes do método; a altura do joelho é a da avaliação). Homem: 0,98 × panturrilha + 1,16 × joelho +
 * 1,73 × braço + 0,37 × subescapular − 81,69; mulher: 1,27 × panturrilha + 0,87 × joelho + 0,98 × braço + 0,40 ×
 * subescapular − 62,35 (cm e mm). a conferir na P-08 (AF-P1). Faltando uma, o erro diz qual e de que lado — nunca cai no
 * outro lado em silêncio; a altura do joelho é o campo da avaliação, sem lado (`informeAlturaDoJoelho`). `idade` fica na
 * entrada para o aviso de população (65 a 104 anos, `POPULACAO_CHUMLEA`) e para a P-08.
 */
export function estimarPesoChumlea(e: {
  joelhoCm: number | null;
  bracoRelaxadoCm: number | null;
  panturrilhaCm: number | null;
  subescapularMm: number | null;
  idade: number;
  sexo: Sexo;
}): { ok: true; pesoKg: number } | { ok: false; erro: string } | null {
  if (!ligada('chumlea_peso')) return null;
  const lado = NOME_DO_LADO[LADO_DE_CHUMLEA];
  const faltando = (medida: string) => ({ ok: false as const, erro: MSG_ANTROPO.informeMedidaDoLado(medida, lado) });
  if (e.joelhoCm === null) return { ok: false, erro: MSG_ANTROPO.informeAlturaDoJoelho };
  if (e.bracoRelaxadoCm === null) return faltando('a circunferência do braço relaxado');
  if (e.panturrilhaCm === null) return faltando('a circunferência da panturrilha');
  if (e.subescapularMm === null) return faltando('a dobra subescapular');
  const pesoKg =
    e.sexo === 'M'
      ? 0.98 * e.panturrilhaCm + 1.16 * e.joelhoCm + 1.73 * e.bracoRelaxadoCm + 0.37 * e.subescapularMm - 81.69
      : 1.27 * e.panturrilhaCm + 0.87 * e.joelhoCm + 0.98 * e.bracoRelaxadoCm + 0.4 * e.subescapularMm - 62.35;
  return { ok: true, pesoKg };
}

/** RN-362: até 13 semanas e 6 dias (97 dias), 1º; até 27 semanas e 6 dias (195 dias), 2º; depois, 3º. */
export function trimestreDaIdadeGestacional(dias: number): 1 | 2 | 3 {
  if (dias <= 97) return 1;
  if (dias <= 195) return 2;
  return 3;
}

/**
 * Faixa de ganho total na gestação por IMC pré-gestacional: baixo peso 9,7 a 12,2 kg; eutrofia 8 a 12; sobrepeso 7 a 9;
 * obesidade 5 a 7,2 (cortes de IMC 18,5, 25 e 30). a conferir na P-08 (AF-P1): faixas de Surita et al. 2023 / MS 2022;
 * curvas de Kac 2021 (as medianas e os intervalos de Kac 2021 não são recomendação de ganho).
 */
const GANHO_GESTACIONAL: readonly { imcAbaixoDe: number; de: number; ate: number }[] = [
  { imcAbaixoDe: 18.5, de: 9.7, ate: 12.2 },
  { imcAbaixoDe: 25, de: 8, ate: 12 },
  { imcAbaixoDe: 30, de: 7, ate: 9 },
  { imcAbaixoDe: Number.POSITIVE_INFINITY, de: 5, ate: 7.2 },
];

/**
 * US-336, AF-D13: o detalhe da gestante — IMC pré-gestacional classificado pela OMS (o IMC atual não se classifica,
 * `imcGestante`), o ganho até agora, a faixa de ganho total (Surita et al., 2023; `null` sem `ganho_gestacional` ligada) e o
 * trimestre. `null` sem `imc_oms` ligada (o IMC pré não aparece sem a classificação). Nunca "recomendado", "ideal" ou "meta".
 */
export function gestacao(e: { idadeGestacionalDias: number; pesoPreKg: number; pesoAtualKg: number; alturaCm: number }): {
  imcPre: number;
  textoImcPre: string;
  ganhoKg: number;
  textoGanho: string;
  faixaTotal: { deKg: number; ateKg: number; texto: string } | null;
  trimestre: 1 | 2 | 3;
} | null {
  if (!ligada('imc_oms') || e.alturaCm <= 0) return null;
  const imcPre = imcDe(e.pesoPreKg, e.alturaCm);
  const ganhoKg = e.pesoAtualKg - e.pesoPreKg;
  const faixa = GANHO_GESTACIONAL.find((k) => imcDaTela(imcPre, 1) < k.imcAbaixoDe)!;
  return {
    imcPre,
    textoImcPre: MSG_ANTROPO.imcPreGestacional(formatarDecimal(imcPre, 1), faixaOms(imcPre, 1)),
    ganhoKg,
    textoGanho: MSG_ANTROPO.ganhoAteAgora(formatarDecimal(ganhoKg, 1)),
    faixaTotal: ligada('ganho_gestacional') ? { deKg: faixa.de, ateKg: faixa.ate, texto: MSG_ANTROPO.faixaDeGanho(enxuto(faixa.de), enxuto(faixa.ate)) } : null,
    trimestre: trimestreDaIdadeGestacional(e.idadeGestacionalDias),
  };
}
