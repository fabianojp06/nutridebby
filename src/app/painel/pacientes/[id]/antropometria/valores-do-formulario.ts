/**
 * Plano 21 (T5, spec §7): o que o formulário da avaliação precisa saber dos valores — os valores de uma avaliação nova e os
 * de uma gravada (a edição), as seções e a seção de cada campo (abrir a seção com valor ou com erro) e os legados (RN-331).
 * Puro (sem import de servidor): o formulário `'use client'` importa daqui. Método e fase da linha chegam já decididos pelos
 * helpers (`metodoDaAvaliacao`/`faseDaAvaliacao`, RN-338), nunca pelo valor cru.
 */
import { casasDecimais, formatarDecimal } from '@/lib/numero';
import {
  CAMPOS_BIA,
  CHAVES_DE_DIAMETRO,
  CHAVES_WELTMAN,
  CIRCUNFERENCIAS_LEGADAS,
  GRUPOS_DE_CIRCUNFERENCIA,
  MSG_ANTROPO,
  SUCESSORA_DA_LEGADA,
  type Fase,
  type GrupoCircunferencia,
  type MetodoComposicao,
} from '@/modules/pacientes/antropometria-constantes';
import { fasePadrao } from '@/modules/pacientes/ferramentas-avaliacao';
import { DOBRAS } from '@/modules/pacientes/formulas-composicao';

export type SecaoId = 'medidas' | 'fase' | 'circunferencias' | 'diametros' | 'composicao' | 'ferramentas' | 'observacao';

/** As seções na ordem da spec §6.2 (a fase logo depois das medidas básicas: ela decide o que a composição aceita). */
export const SECOES: readonly { id: SecaoId; titulo: string }[] = [
  { id: 'medidas', titulo: MSG_ANTROPO.secoes.medidasBasicas },
  { id: 'fase', titulo: MSG_ANTROPO.secoes.fase },
  { id: 'circunferencias', titulo: MSG_ANTROPO.secoes.circunferencias },
  { id: 'diametros', titulo: MSG_ANTROPO.secoes.diametros },
  { id: 'composicao', titulo: MSG_ANTROPO.secoes.composicao },
  { id: 'ferramentas', titulo: MSG_ANTROPO.secoes.ferramentas },
  { id: 'observacao', titulo: MSG_ANTROPO.secoes.observacao },
];

/** O `id` do `<details>` de cada seção (o atalho e o "Usar valor estimado" abrem pela página). */
export const idDaSecao = (s: SecaoId): string => `secao-${s}`;

/** A seção de um campo do formulário (pelo `name`); `null` para os que ficam fora das seções (justificativa, geral). */
export function secaoDoCampo(nome: string): SecaoId | null {
  if (['data', 'pesoKg', 'alturaCm', 'pesoEstimado', 'alturaEstimada'].includes(nome)) return 'medidas';
  if (['fase', 'igSemanas', 'igDias', 'pesoPreGestacionalKg'].includes(nome)) return 'fase';
  if (nome.startsWith('circ_') || nome.startsWith('legado_')) return 'circunferencias';
  if (nome.startsWith('diam_') || nome === 'alturaJoelhoCm') return 'diametros';
  if (['metodo', 'protocolo'].includes(nome) || /^(dobra|bia|weltman)_/.test(nome)) return 'composicao';
  if (nome.startsWith('estimativa_')) return 'ferramentas';
  if (nome === 'observacao') return 'observacao';
  return null;
}

/** Os valores que não contam como "a seção tem valor" (os padrões de cada campo). */
const PADRAO: Record<string, string> = { pesoEstimado: 'false', alturaEstimada: 'false', metodo: 'nenhum', fase: '', bia_jejum: 'nao_informado' };
const temValor = (k: string, v: string): boolean => v.trim() !== '' && PADRAO[k] !== v && k !== 'fase' && !k.startsWith('legado_');

/**
 * As seções abertas quando o formulário monta: "Medidas básicas" sempre; na edição, também as que têm valor; e, depois de
 * um envio recusado, as que têm erro (o erro em seção fechada abre a seção, spec §7).
 */
export function secoesAbertas(valores: Record<string, string>, erros: Record<string, string>, edicao: boolean): Set<SecaoId> {
  const abertas = new Set<SecaoId>(['medidas']);
  for (const k of Object.keys(erros)) {
    const s = secaoDoCampo(k);
    if (s) abertas.add(s);
  }
  if (edicao) {
    for (const [k, v] of Object.entries(valores)) {
      const s = secaoDoCampo(k);
      if (s && temValor(k, v)) abertas.add(s);
    }
    if (valores.fase === 'gestante') abertas.add('fase');
  }
  return abertas;
}

/** Número gravado → texto do campo, com as casas que ele tem e a vírgula ("70,5"); vazio sem valor. */
export const textoDoNumero = (n: unknown): string => (typeof n === 'number' && Number.isFinite(n) ? formatarDecimal(n, casasDecimais(n)) : '');

/** Uma avaliação nova: a data de hoje, a fase sugerida pela idade (RN-341, editável) e o método "Nenhum". */
export function valoresIniciais(hoje: string, nascimento: string | null): Record<string, string> {
  return { data: hoje, fase: fasePadrao(nascimento, hoje), metodo: 'nenhum', pesoEstimado: 'false', alturaEstimada: 'false' };
}

/** As colunas que a edição precisa (a linha de `anthropometry`, sem as colunas fixas). */
export type AvaliacaoNoFormulario = {
  data: string;
  pesoKg: number;
  alturaCm: number;
  pesoEstimado: boolean;
  alturaEstimada: boolean;
  idadeGestacionalDias: number | null;
  pesoPreGestacionalKg: number | null;
  circunferencias: Record<string, number>;
  diametrosCm: Record<string, number>;
  alturaJoelhoCm: number | null;
  protocolo: string;
  dobrasMm: Record<string, number>;
  bioimpedancia: Record<string, number | string | boolean>;
  weltmanCm: Record<string, number>;
  observacao: string | null;
  updatedAt: Date;
};

/**
 * Os campos do formulário com os valores de uma avaliação gravada (a edição, RN-342), nos `name` do serviço. `updatedAt` vai
 * em ISO (ms), como o serviço confere (concorrência otimista). O legado (RN-331) entra com "Não sei (manter como medida
 * antiga)" marcado.
 */
export function valoresDaAvaliacao(a: AvaliacaoNoFormulario, metodo: MetodoComposicao, fase: Fase): Record<string, string> {
  const v: Record<string, string> = {
    data: a.data,
    pesoKg: textoDoNumero(a.pesoKg),
    alturaCm: textoDoNumero(a.alturaCm),
    pesoEstimado: String(a.pesoEstimado),
    alturaEstimada: String(a.alturaEstimada),
    fase,
    metodo,
    alturaJoelhoCm: textoDoNumero(a.alturaJoelhoCm),
    observacao: a.observacao ?? '',
    updatedAt: a.updatedAt.toISOString(),
  };
  if (fase === 'gestante' && a.idadeGestacionalDias !== null) {
    v.igSemanas = String(Math.floor(a.idadeGestacionalDias / 7));
    v.igDias = String(a.idadeGestacionalDias % 7);
  }
  if (fase === 'gestante') v.pesoPreGestacionalKg = textoDoNumero(a.pesoPreGestacionalKg);
  for (const [id, n] of Object.entries(a.circunferencias)) v[`circ_${id}`] = textoDoNumero(n);
  for (const l of CIRCUNFERENCIAS_LEGADAS) if (Object.hasOwn(a.circunferencias, l.id)) v[`legado_${l.id}`] = 'nao_sei';
  for (const k of CHAVES_DE_DIAMETRO) if (Object.hasOwn(a.diametrosCm, k)) v[`diam_${k}`] = textoDoNumero(a.diametrosCm[k]);
  if (metodo === 'dobras') {
    v.protocolo = a.protocolo;
    for (const d of DOBRAS) if (Object.hasOwn(a.dobrasMm, d.id)) v[`dobra_${d.id}`] = textoDoNumero(a.dobrasMm[d.id]);
  }
  if (metodo === 'bioimpedancia') {
    for (const c of CAMPOS_BIA) {
      const x = a.bioimpedancia[c.id];
      if (c.id === 'jejum') v.bia_jejum = x === true ? 'sim' : x === false ? 'nao' : 'nao_informado';
      else if (typeof x === 'string') v[`bia_${c.id}`] = x;
      else if (typeof x === 'number') v[`bia_${c.id}`] = textoDoNumero(x);
    }
  }
  if (metodo === 'weltman') for (const k of CHAVES_WELTMAN) if (Object.hasOwn(a.weltmanCm, k)) v[`weltman_${k}`] = textoDoNumero(a.weltmanCm[k]);
  return v;
}

export type LegadoNoFormulario = { id: (typeof CIRCUNFERENCIAS_LEGADAS)[number]['id']; rotulo: string; sucessora: string; grupo: GrupoCircunferencia };

/** RN-331: as circunferências antigas (sem lado) que a avaliação tem, com o rótulo da sucessora e o grupo dela. */
export function legadosDaAvaliacao(circunferencias: Record<string, number>): LegadoNoFormulario[] {
  return CIRCUNFERENCIAS_LEGADAS.filter((l) => Object.hasOwn(circunferencias, l.id)).map((l) => {
    const prefixo = SUCESSORA_DA_LEGADA[l.id];
    const g = GRUPOS_DE_CIRCUNFERENCIA.find((x) => x.medidas.some((m) => m.prefixo === prefixo))!;
    return { id: l.id, rotulo: l.rotulo, sucessora: g.medidas.find((m) => m.prefixo === prefixo)!.rotulo, grupo: g.grupo };
  });
}

/** Dias entre duas datas ISO (aaaa-mm-dd), para a idade gestacional pela data da última menstruação (não gravada). */
export function diasEntre(de: string, ate: string): number | null {
  const a = Date.parse(`${de}T00:00:00Z`);
  const b = Date.parse(`${ate}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}
