import { caracteres } from '@/lib/text';
import { semInvalidosNoBanco } from '@/lib/texto-seguro';
import {
  LIMITE_DO_TEXTO,
  LIMITES_LAMINA,
  maxItensDe,
  maxLinhasDe,
  MSG_LAMINA,
  type BlocoDoModelo,
  type BlocoPreenchido,
  type LaminaValidada,
  type ModeloDeLamina,
} from './lamina-modelos';

/**
 * Lâminas com a marca (PD-136): a validação do que a nutricionista digitou, no SERVIDOR (o cliente só mostra os limites
 * como dica). Puro: o pedido (app), o job (worker, de novo, por defesa) e os testes importam daqui.
 *
 * Regra 3: tira o NUL e o surrogate sem par (texto-seguro) e os demais controles; o texto que não cabe na Helvetica do
 * PDF (WinAnsi: emoji, setas, símbolos) é recusado com a mensagem, em vez de sair "?" em silêncio. Erro por campo, com a
 * chave do campo no formulário (`<bloco>`, `<bloco>.titulo`, `<bloco>.itens.<i>`, `<bloco>.linhas.<i>.<j>`…).
 */

/** Os mesmos equivalentes do `paraWinAnsi` do PDF: o comum vira o parecido, antes da conferência. */
const EQUIVALENTES: Record<string, string> = { '≥': '>=', '≤': '<=', '−': '-', '→': '->', '\t': ' ' };
/** O que a Helvetica padrão (WinAnsi) desenha: ASCII, Latin-1 e os 27 extras do cp1252. */
const FORA_DO_WINANSI = /[^\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/u;

export type ResultadoDaLamina = { ok: true; lamina: LaminaValidada } | { ok: false; erros: Record<string, string> };

/** Limpa um texto digitado: sem NUL, surrogate sem par e controles; numa linha só (ou com quebras, no parágrafo). */
export function limparTexto(v: unknown, multilinha = false): string {
  if (typeof v !== 'string') return '';
  let t = semInvalidosNoBanco(v.replace(/\u0000/g, ' '))
    .replace(/\r\n?/g, '\n')
    .replace(/[≥≤−→\t]/g, (c) => EQUIVALENTES[c] ?? c)
    .replace(/[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, '');
  if (!multilinha) return t.replace(/\s+/g, ' ').trim();
  t = t
    .split('\n')
    .map((l) => l.replace(/[ \u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n');
  return t.trim();
}

const temForaDoWinAnsi = (t: string) => FORA_DO_WINANSI.test(t);
/** Palavra sem espaço maior que isto não quebra na folha (sairia da página): recusada. */
export const PALAVRA_MAX = 40;
/** Na célula da grade (coluna de um dia, ~57 pt a 7 pt de letra), a palavra sem espaço tem de caber na largura. */
export const PALAVRA_MAX_GRADE = 14;
const temPalavraLonga = (t: string, max = PALAVRA_MAX) => t.split(/[\s\-/]+/).some((p) => caracteres(p) > max);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Confere um texto: tamanho e caracteres; devolve o texto limpo e grava o erro na chave. */
function texto(erros: Record<string, string>, chave: string, v: unknown, limite: number, multilinha = false, palavraMax = PALAVRA_MAX): string {
  const t = limparTexto(v, multilinha);
  if (caracteres(t) > limite) erros[chave] = MSG_LAMINA.tamanho(limite);
  else if (temForaDoWinAnsi(t)) erros[chave] = MSG_LAMINA.caracteres;
  else if (temPalavraLonga(t, palavraMax)) erros[chave] = MSG_LAMINA.palavraLonga(palavraMax);
  return t;
}

function validarBloco(b: BlocoDoModelo, bruto: unknown, erros: Record<string, string>): BlocoPreenchido | null {
  const v = obj(bruto);
  switch (b.tipo) {
    case 'titulo':
    case 'subtitulo':
    case 'paragrafo':
    case 'rodape': {
      const t = texto(erros, b.id, v.texto, LIMITE_DO_TEXTO[b.tipo], b.tipo === 'paragrafo');
      if (b.tipo === 'paragrafo' && !erros[b.id] && t.split('\n').length > LIMITES_LAMINA.paragrafoLinhas) erros[b.id] = MSG_LAMINA.linhas(LIMITES_LAMINA.paragrafoLinhas);
      return t ? { id: b.id, tipo: b.tipo, valor: { texto: t } } : null;
    }
    case 'lista': {
      const titulo = texto(erros, `${b.id}.titulo`, v.titulo, LIMITES_LAMINA.listaTitulo);
      const brutos = lista(v.itens);
      const itens: string[] = [];
      brutos.forEach((x, i) => {
        const t = texto(erros, `${b.id}.itens.${i}`, x, LIMITES_LAMINA.item);
        if (t) itens.push(t);
      });
      if (itens.length > maxItensDe(b) || brutos.length > LIMITES_LAMINA.itens * 4) erros[`${b.id}.itens`] = MSG_LAMINA.itens(maxItensDe(b));
      return itens.length ? { id: b.id, tipo: 'lista', valor: { titulo, itens } } : null;
    }
    case 'destaque': {
      const titulo = texto(erros, `${b.id}.titulo`, v.titulo, LIMITES_LAMINA.destaqueTitulo);
      const t = texto(erros, `${b.id}.texto`, v.texto, LIMITES_LAMINA.destaqueTexto, true);
      if (!erros[`${b.id}.texto`] && t.split('\n').length > LIMITES_LAMINA.paragrafoLinhas) erros[`${b.id}.texto`] = MSG_LAMINA.linhas(LIMITES_LAMINA.paragrafoLinhas);
      return t ? { id: b.id, tipo: 'destaque', valor: { titulo, texto: t } } : null;
    }
    case 'tabela': {
      // o número de colunas é o do modelo (2 ou 3): o que vier a mais é ignorado; o que faltar, vazio
      const n = b.padrao.cabecalho.length;
      const cab = lista(v.cabecalho);
      const cabecalho = Array.from({ length: n }, (_, j) => texto(erros, `${b.id}.cabecalho.${j}`, cab[j], LIMITES_LAMINA.cabecalho));
      const brutas = lista(v.linhas);
      const linhas: string[][] = [];
      brutas.forEach((l, i) => {
        const cel = lista(l);
        const linha = Array.from({ length: n }, (_, j) => texto(erros, `${b.id}.linhas.${i}.${j}`, cel[j], LIMITES_LAMINA.celula));
        if (linha.some(Boolean)) linhas.push(linha);
      });
      if (linhas.length > maxLinhasDe(b) || brutas.length > LIMITES_LAMINA.linhasTabela * 4) erros[`${b.id}.linhas`] = MSG_LAMINA.linhasDaTabela(maxLinhasDe(b));
      return linhas.length ? { id: b.id, tipo: 'tabela', valor: { cabecalho, linhas } } : null;
    }
    case 'grade': {
      // as colunas (os dias) são do modelo; as linhas (as refeições) a nutricionista edita; célula vazia fica (é para preencher à mão)
      const n = b.padrao.colunas.length;
      const brutas = lista(v.linhas);
      const linhas: { rotulo: string; celulas: string[] }[] = [];
      brutas.forEach((l, i) => {
        const o = obj(l);
        const rotulo = texto(erros, `${b.id}.linhas.${i}.rotulo`, o.rotulo, LIMITES_LAMINA.rotuloGrade);
        const cel = lista(o.celulas);
        const celulas = Array.from({ length: n }, (_, j) => texto(erros, `${b.id}.linhas.${i}.${j}`, cel[j], LIMITES_LAMINA.celulaGrade, false, PALAVRA_MAX_GRADE));
        if (rotulo || celulas.some(Boolean)) linhas.push({ rotulo, celulas });
      });
      if (linhas.length > maxLinhasDe(b) || brutas.length > LIMITES_LAMINA.linhasGrade * 4) erros[`${b.id}.linhas`] = MSG_LAMINA.linhasDaTabela(maxLinhasDe(b));
      return linhas.length ? { id: b.id, tipo: 'grade', valor: { colunas: [...b.padrao.colunas], linhas } } : null;
    }
    case 'quadro': {
      // em branco: só os títulos das colunas (número de colunas e de linhas do modelo; o que vier no formulário é ignorado)
      const cab = lista(v.cabecalho);
      const cabecalho = b.padrao.cabecalho.map((_, j) => texto(erros, `${b.id}.cabecalho.${j}`, cab[j], LIMITES_LAMINA.cabecalho));
      return cabecalho.some(Boolean) ? { id: b.id, tipo: 'quadro', valor: { cabecalho, linhas: Math.min(b.padrao.linhas, LIMITES_LAMINA.linhasEmBranco) } } : null;
    }
    case 'anotacoes': {
      const titulo = texto(erros, `${b.id}.titulo`, v.titulo, LIMITES_LAMINA.listaTitulo);
      return { id: b.id, tipo: 'anotacoes', valor: { titulo, linhas: Math.min(b.padrao.linhas, LIMITES_LAMINA.linhasEmBranco) } };
    }
  }
}

/**
 * Valida a lâmina de um modelo: `bruto` é `{ blocos: { <id do bloco>: valor } }` (o JSON do formulário). A estrutura é a do
 * modelo (bloco desconhecido é ignorado; bloco vazio sai da folha); o título é obrigatório e mais um bloco com conteúdo.
 */
export function validarLamina(modelo: ModeloDeLamina, bruto: unknown): ResultadoDaLamina {
  const blocosBrutos = obj(obj(bruto).blocos);
  const erros: Record<string, string> = {};
  const blocos: BlocoPreenchido[] = [];
  for (const b of modelo.blocos) {
    const p = validarBloco(b, blocosBrutos[b.id], erros);
    if (p) blocos.push(p);
  }
  const titulo = blocos.find((b) => b.tipo === 'titulo');
  const idDoTitulo = modelo.blocos.find((b) => b.tipo === 'titulo')?.id ?? 'titulo';
  if (!titulo && !erros[idDoTitulo]) erros[idDoTitulo] = MSG_LAMINA.tituloObrigatorio;
  if (!blocos.some((b) => b.tipo !== 'titulo' && b.tipo !== 'rodape' && b.tipo !== 'subtitulo')) erros.geral ??= MSG_LAMINA.vazia;
  if (Object.keys(erros).length) return { ok: false, erros };
  return { ok: true, lamina: { modelo: modelo.id, titulo: (titulo!.valor as { texto: string }).texto, blocos } };
}

/** Quantos marcadores "[…]" sobraram (a tela avisa; não impede). */
export function contarMarcadores(bruto: unknown): number {
  const s = JSON.stringify(bruto ?? '');
  return (s.match(/\[[^\]"\\]+\]/g) ?? []).length;
}
