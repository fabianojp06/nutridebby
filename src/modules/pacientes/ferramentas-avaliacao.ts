/**
 * Plano 21 (RN-338, AF-D7, AF-D69): ferramentas puras da avaliação física. Só importa `./datas` e
 * `./antropometria-constantes` (sem servidor: o formulário `'use client'` e o portal podem importar). Nesta tarefa, só os
 * helpers do legado; as ferramentas (classificações, RCQ, faixa de peso, Mosteller, Chumlea, gestação) entram na T3.
 *
 * `metodo_composicao` e `fase` aceitam nulo (linha anterior ao Plano 21, sem backfill). TODO leitor decide por
 * `metodoDaAvaliacao`/`faseDaAvaliacao`; comparar o valor cru fica só aqui e no serviço de gravação (guarda de busca em
 * `avaliacao-guardas.test.ts`).
 */
import { FASES, METODOS, type Fase, type MetodoComposicao } from './antropometria-constantes';
import { idadeEm } from './datas';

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
  return nascimento !== null && idadeEm(nascimento, row.data) >= IDADE_IDOSO ? 'idoso' : 'adulto';
}
