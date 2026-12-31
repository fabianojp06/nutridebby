/** O que entra na carga da biblioteca. Puro: quem lê os arquivos é o `seed:biblioteca`. */
import path from 'node:path';
import type { BaseDeAlimentos } from './base';
import { aprovacaoValida, CABECALHO_DA_CARGA, conferirPlano } from './conferencia';
import type { FichaDeCriterios, PlanoConteudo } from './ficha';

/** A biblioteca abre com pelo menos 10 planos (spec §5.3). */
export const MINIMO_NA_PRIMEIRA_CARGA = 10;

/** `conteudo` é nulo quando o formato está errado. */
export type Arquivo<T> = { arquivo: string; conteudo: T | null; erros: string[] };

/** Já há carga numa migration que não seja a de destino (que vai ser reescrita). */
export const temCargaAnterior = (migrations: { arquivo: string; conteudo: string }[], destino: string): boolean =>
  migrations.some((m) => path.resolve(m.arquivo) !== path.resolve(destino) && m.conteudo.startsWith(CABECALHO_DA_CARGA));

/**
 * Plano sem aprovação fica fora (e é listado); arquivo inválido, ficha sem aprovação ou erro num plano aprovado abortam.
 * Sem carga anterior, ou com `primeira`, exige o mínimo.
 */
export function selecionarParaCarga(
  planos: Arquivo<PlanoConteudo>[],
  fichas: Arquivo<FichaDeCriterios>[],
  base: BaseDeAlimentos,
  opcoes: { primeira: boolean; temCargaAnterior: boolean },
): { aprovados: PlanoConteudo[]; fora: string[] } {
  const aprovados: PlanoConteudo[] = [];
  const fora: string[] = [];
  const problemas: string[] = [];
  for (const { arquivo, conteudo: p, erros } of planos) {
    if (!p) problemas.push(`${arquivo}: ${erros.join('; ')}`);
    else if (!aprovacaoValida(p)) fora.push(p.codigo);
    else {
      const ficha = fichas.find((f) => f.conteudo?.tipo === p.tipo)?.conteudo;
      if (!ficha || !aprovacaoValida(ficha)) problemas.push(`${p.codigo}: a ficha de critérios "${p.tipo}" não tem aprovação válida`);
      else {
        const r = conferirPlano(p, ficha, base);
        if (r.erros.length) problemas.push(`${p.codigo}: ${r.erros.join('; ')}`);
        else aprovados.push(p);
      }
    }
  }
  if (problemas.length) throw new Error(`Carga não gerada:\n${problemas.join('\n')}`);
  if ((opcoes.primeira || !opcoes.temCargaAnterior) && aprovados.length < MINIMO_NA_PRIMEIRA_CARGA) {
    throw new Error(`A primeira carga precisa de ${MINIMO_NA_PRIMEIRA_CARGA} planos aprovados (há ${aprovados.length})`);
  }
  return { aprovados, fora };
}
