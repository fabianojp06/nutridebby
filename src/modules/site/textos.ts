import type { MostrarComo } from '@/db/schema/site';

/**
 * Plano 28 (RN-566, SP-D42): as duas listas fechadas de sinais, puras, sem acento e sem diferença de maiúsculas. Os
 * trechos voltam como estão no texto (com acento), para a mensagem citá-los entre aspas; trechos que se sobrepõem viram um
 * só ("Glicemia de 90 mg/dL").
 *
 * - `sinaisDeResultado` (textos da nutricionista: site e resposta; recusa na gravação): número seguido de unidade ("10 kg",
 *   "8 quilos", "5%"), "antes e depois" (e "antes x depois", "antes/depois"…), verbos de resultado ("perdi", "emagreceram",
 *   "sequei", "ganhou massa"…), garantia ("garantido", "garante"…), exclusividade e milagre ("método exclusivo",
 *   "infalível", "milagroso"), "cura", "resultado(s) em", e IMC, glicemia e colesterol seguidos de número. "Atendo com bioimpedância" passa: a nutricionista pode divulgar técnicas e
 *   métodos (Res. CFN 599, art. 54; 856, art. 69, caput).
 * - `sinaisNaOpiniao` (opinião do paciente; só tira do site): a lista anterior mais os termos de exame, composição corporal
 *   e diagnóstico, mesmo sem número (856, art. 69, §2º; 599, art. 20).
 * - `termosDeSaudeNaResposta` (resposta da nutricionista; só avisa, RN-581): os termos de saúde, sem os sinais de resultado.
 */

/** Letra ou dígito antes/depois: as listas casam palavras inteiras ("curso" não é "cura"; "sopa" não é "SOP"). */
const ANTES = '(?<![\\p{L}\\p{N}])';
const DEPOIS = '(?![\\p{L}\\p{N}])';
const palavras = (lista: readonly string[]) => new RegExp(`${ANTES}(?:${lista.join('|')})${DEPOIS}`, 'gu');

const RESULTADO: readonly RegExp[] = [
  // número seguido de unidade (o `%` não tem fronteira de palavra: o DEPOIS vale para todos)
  new RegExp(`${ANTES}\\d+(?:[.,]\\d+)?\\s*(?:kgs?|quilos?|kilos?|quilogramas?|g|cm|%|pontos?|mg/dl|tamanhos?)${DEPOIS}`, 'gu'),
  // "antes e depois", "antes x depois", "antes/depois", "antes & depois", "antes-depois" e a hashtag "antesedepois"
  palavras(['antes\\s*(?:e|x|/|&|-)\\s*depois', 'antesedepois']),
  palavras([
    'perdi',
    'perdeu',
    'perderam',
    'emagreci',
    'emagreceu',
    'emagreceram',
    'engordei',
    'eliminei',
    'eliminou',
    'eliminaram',
    'sequei',
    'secou',
    'secaram',
    'ganhei massa',
    'ganhou massa',
    'ganharam massa',
  ]),
  // garantia ("garantir" fica de fora: "garantir o acompanhamento" não promete resultado)
  palavras(['garantia', 'garantid[oa]s?', 'garanto', 'garante', 'garantem', 'garantimos']),
  // exclusividade e milagre (Res. CFN 599, art. 56)
  palavras(['metodo exclusivo', 'protocolo exclusivo', 'unico metodo', 'infalivel', 'milagres?', 'milagros[oa]s?']),
  palavras(['cura', 'curou', 'curar']),
  palavras(['resultados? em']),
  new RegExp(`${ANTES}(?:imc|glicemia|colesterol)\\s*(?:de\\s+|:\\s*|=\\s*)?\\d+(?:[.,]\\d+)?${DEPOIS}`, 'gu'),
];

const TERMOS_DE_SAUDE: readonly RegExp[] = [
  // exames e composição corporal
  palavras([
    'glicemia',
    'glicada',
    'colesterol',
    'triglicerideos',
    'hemograma',
    'ferritina',
    'vitaminas?',
    'exames?',
    'percentual de gordura',
    'massa magra',
    'gordura corporal',
    'bioimpedancia',
    'medidas',
    'cintura',
    'manequim',
    'perdi peso',
  ]),
  // diagnósticos e condições
  palavras([
    'pre-diabetes',
    'diabetes',
    'hipertensao',
    'gestacao',
    'gestante',
    'gravidez',
    'gravida',
    'sop',
    'lipedema',
    'compulsao',
    'ansiedade',
    'depressao',
    'cancer',
    'bariatrica',
    'obesidade',
    'doenca celiaca',
    'celiaca',
    'intolerancias?',
  ]),
];

/**
 * O texto sem acento e em minúsculas, com o índice de cada caractere no original: a busca é feita no normalizado e o trecho
 * é recortado do original (a remoção do acento muda o tamanho da string em NFD).
 */
function normalizado(texto: string): { norm: string; origem: number[] } {
  let norm = '';
  const origem: number[] = [];
  let i = 0;
  for (const c of texto) {
    const n = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (let k = 0; k < n.length; k++) origem.push(i);
    norm += n;
    i += c.length;
  }
  origem.push(i);
  return { norm, origem };
}

function trechos(texto: string, listas: readonly RegExp[]): string[] {
  const { norm, origem } = normalizado(texto);
  const faixas: [number, number][] = [];
  for (const re of listas) for (const m of norm.matchAll(re)) faixas.push([origem[m.index], origem[m.index + m[0].length]]);
  faixas.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const unidas: [number, number][] = [];
  for (const [ini, fim] of faixas) {
    const ultima = unidas[unidas.length - 1];
    if (ultima && ini < ultima[1]) ultima[1] = Math.max(ultima[1], fim);
    else unidas.push([ini, fim]);
  }
  return [...new Set(unidas.map(([ini, fim]) => texto.slice(ini, fim)))];
}

export const sinaisDeResultado = (texto: string): string[] => trechos(texto, RESULTADO);
export const sinaisNaOpiniao = (texto: string): string[] => trechos(texto, [...RESULTADO, ...TERMOS_DE_SAUDE]);
export const termosDeSaudeNaResposta = (texto: string): string[] => trechos(texto, TERMOS_DE_SAUDE);

const PARTICULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
const NOME_NO_SITE_MAX = 40;
const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * RN-577: "Paciente" (anônimo) ou o primeiro nome do nome exibido (o social, se houver) + a inicial do último sobrenome
 * que não seja partícula + ponto ("Ana S."); nome de uma palavra só = a palavra; emoji e símbolos fora. O primeiro nome é
 * cortado para o resultado caber em 40 code points (o CHECK do banco; um nome longo nunca dá 23514 no envio).
 */
export function nomeNaOpiniao(nomeExibido: string, como: MostrarComo): string {
  if (como === 'anonimo') return 'Paciente';
  const partes = nomeExibido
    .normalize('NFC')
    .split(/\s+/)
    .map((p) => p.replace(/[^\p{L}\p{M}'’-]/gu, '').replace(/^[-'’]+|[-'’]+$/g, ''))
    .filter((p) => /\p{L}/u.test(p));
  if (partes.length === 0) return 'Paciente';
  const [primeiro, ...resto] = partes;
  const sobrenome = [...resto].reverse().find((p) => !PARTICULAS.has(semAcento(p)));
  const inicial = sobrenome ? [...sobrenome][0].toLocaleUpperCase('pt-BR') : null;
  const sufixo = inicial ? ` ${inicial}.` : '';
  const cabe = NOME_NO_SITE_MAX - [...sufixo].length;
  return [...primeiro].slice(0, cabe).join('') + sufixo;
}

/**
 * Plano 28 (T8, revisão de normas da T5; decisão da orquestradora de 24/11/2026): a resposta da nutricionista cita o nome do
 * paciente? Puro; sem acento e sem diferença de maiúsculas, palavra inteira; `nomes` = o nome e o nome social do titular
 * (cada palavra de 3 letras ou mais conta; partículas e palavras curtas ficam de fora para "de", "da" e "e" não darem
 * falso positivo). Devolve as palavras citadas, como estão no texto.
 */
export function nomeNaResposta(texto: string, nomes: readonly (string | null | undefined)[]): string[] {
  const palavras = new Set<string>();
  for (const n of nomes) {
    for (const p of (n ?? '').split(/\s+/)) {
      const limpa = semAcento(p.replace(/[^\p{L}\p{M}]/gu, ''));
      if ([...limpa].length >= 3 && !PARTICULAS.has(limpa)) palavras.add(limpa);
    }
  }
  if (palavras.size === 0) return [];
  const achadas = new Set<string>();
  for (const m of texto.matchAll(/[\p{L}\p{M}]+/gu)) if (palavras.has(semAcento(m[0]))) achadas.add(m[0]);
  return [...achadas];
}
