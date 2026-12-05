import type { Db, Tx } from '@/db/client';
import type { TenantContext } from '@/db/tenant';
import { intervaloDoMes } from '@/modules/financeiro/meses';
import { idValido } from '@/modules/pacientes/base';
import { exigirSecao, type Acesso } from './acesso';
import { MESES_MAX, type Secao } from './constantes';
import { limitesDoMes, type Periodo } from './periodo';

/**
 * Plano 26, T2: o que as seis leituras dos Relatórios fazem igual **antes** de abrir a transação (Global Constraints) —
 * conferem a seção (`exigirSecao`), o filtro de local e o período — e os limites do período no fuso do consultório.
 */
export type TenantRel = { fuso: string };
/**
 * `naMesmaTransacao` (RN-493, RE-D4): chamado **dentro** da transação da leitura, depois dela, com os dados que a função
 * vai devolver — o CSV e a impressão gravam ali o `exportar` (`exportacaoNaLeitura`, `registro.ts`). Se ele falhar, a
 * transação volta inteira e a leitura não sai (nem dado sem rastro, nem rastro sem dado).
 */
export type DepsRel<T = never> = { db?: Db; agora?: Date; naMesmaTransacao?: (tx: Tx, dados: T) => Promise<void> };
export type OpcoesRel = { localId: string | null; acesso: Acesso };

export type Limites = {
  /** Do 1º dia de `de` às 00:00 ao 1º dia do mês seguinte a `ate` às 00:00 (exclusivo), no fuso (colunas `timestamptz`). */
  inicio: Date;
  fim: Date;
  /** O 1º e o último dia do período, 'AAAA-MM-DD' (colunas `date`: `consultations.data`, `fin_lancamentos.pago_em`). */
  primeiroDia: string;
  ultimoDia: string;
};

/**
 * RN-480 + RN-481. O filtro de local (RN-482, Fase B, T11a) chega aqui já conferido pela tela (`localDasOpcoes`): um `localId`
 * que não é um id é erro de programação (RangeError), nunca ignorado em silêncio, que mostraria o consultório inteiro com o nome
 * de um local. Os Planos alimentares não têm local (a tela desliga o filtro e passa `null`). Período fora do formato ou com mais
 * de 12 meses (a tela confere antes, `periodoDaUrl`): RangeError.
 */
export function prepararSecao(ctx: TenantContext, tenant: TenantRel, secao: Secao, p: Periodo, o: OpcoesRel): Limites {
  exigirSecao(ctx, o.acesso, secao);
  if (o.localId !== null && !idValido(o.localId)) throw new RangeError('relatorios: local inválido');
  const n = p.meses.length;
  if (n < 1 || n > MESES_MAX || p.meses[0] !== p.de || p.meses[n - 1] !== p.ate) throw new RangeError('relatorios: período inválido');
  return {
    inicio: limitesDoMes(p.de, tenant.fuso).inicio,
    fim: limitesDoMes(p.ate, tenant.fuso).fim,
    primeiroDia: intervaloDoMes(p.de).de,
    ultimoDia: intervaloDoMes(p.ate).ate,
  };
}

/** Uma linha por mês do período, na ordem, com zero onde o SQL não devolveu nada. */
export function porMes<R extends { mes: string }, T>(meses: readonly string[], linhas: R[], linha: (mes: string, r: R | undefined) => T): T[] {
  const doMes = new Map(linhas.map((r) => [r.mes, r]));
  return meses.map((mes) => linha(mes, doMes.get(mes)));
}

/** O fim de toda leitura: o `naMesmaTransacao` (se houver) na mesma transação, e só então os dados saem. */
export async function fecharLeitura<T>(tx: Tx, dados: T, deps: DepsRel<T>): Promise<T> {
  await deps.naMesmaTransacao?.(tx, dados);
  return dados;
}
