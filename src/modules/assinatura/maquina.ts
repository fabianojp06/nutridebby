/**
 * Máquina de estados da assinatura (spec §12.2–12.3). Pura: sem banco, sem relógio, sem Date.now().
 * Quem chama passa `hoje` (AAAA-MM-DD em Brasília) e o que já foi registrado.
 */
import { TIPOS_DE_AVISO, type TipoDeAviso } from '@/db/schema/assinatura';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import { hojeNoFuso, somarDias } from '@/modules/pacientes/datas';

export { TIPOS_DE_AVISO };
export type { TipoDeAviso };

export const FUSO_DA_COBRANCA = 'America/Sao_Paulo';
export const DIAS_DO_TESTE = 30;
export const DIAS_DE_TOLERANCIA = 7;
export const DIAS_DE_EXPORTACAO = 30;
export const DIAS_SO_AVISA = 7;

export type SituacaoDoCiclo = {
  estado: EstadoAssinatura;
  estadoEm: Date;
  /** AAAA-MM-DD */
  periodoFim: string | null;
  /** AAAA-MM-DD */
  cicloRef: string | null;
  /** E3-02: a nutricionista cancelou a renovação; vencido o período, a conta vai a `so_exportar`, sem o atraso. */
  renovacaoCancelada: boolean;
};

export type Passo = {
  para: EstadoAssinatura | null;
  bloqueante: boolean;
  seguradaPeloModo: EstadoAssinatura | null;
  aviso: TipoDeAviso | null;
  pulados: TipoDeAviso[];
};

function diasEntre(de: string, ate: string): number {
  const [a1, m1, d1] = de.split('-').map(Number);
  const [a2, m2, d2] = ate.split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
}

const dataDeEstado = (estadoEm: Date) => hojeNoFuso(FUSO_DA_COBRANCA, estadoEm);

/** No atraso, dias desde o vencimento; nos outros estados, dias desde a data (em Brasília) de `estadoEm`. */
export function diaDoCiclo(s: SituacaoDoCiclo, hoje: string): number {
  const inicio = s.estado === 'em_atraso' && s.periodoFim ? s.periodoFim : dataDeEstado(s.estadoEm);
  return diasEntre(inicio, hoje);
}

/**
 * O último dia (AAAA-MM-DD, Brasília) em que a conta ainda está no estado: o dia 30 do teste, o dia 7 do atraso (o "só
 * exportar" vem no dia 8) e o dia 29 do "só exportar" (a conta é encerrada no dia 30 às 08:00). Nos outros, nulo. Uma
 * conta só: o "{ate}" dos avisos do motor e a página da exportação (E2-09, revisão).
 */
export function ultimoDiaDoEstado(s: SituacaoDoCiclo): string | null {
  const ultimo: Partial<Record<EstadoAssinatura, number>> = { teste: DIAS_DO_TESTE, em_atraso: DIAS_DE_TOLERANCIA, so_exportar: DIAS_DE_EXPORTACAO - 1 };
  const n = ultimo[s.estado];
  if (n === undefined) return null;
  const inicio = s.estado === 'em_atraso' && s.periodoFim ? s.periodoFim : dataDeEstado(s.estadoEm);
  return somarDias(inicio, n);
}

/** O "disponíveis até" da exportação completa (AAAA-MM-DD): o dia da expiração, que no "só exportar" não passa do último dia do estado. */
export function ultimoDiaDaExportacao(expiraEm: Date, s: SituacaoDoCiclo | null): string {
  const dia = hojeNoFuso(FUSO_DA_COBRANCA, expiraEm);
  const fim = s?.estado === 'so_exportar' ? ultimoDiaDoEstado(s) : null;
  return fim !== null && fim < dia ? fim : dia;
}

/** Identifica o ciclo dos avisos: `cicloRef` quando gravado; senão o vencimento (atraso) ou a data de `estadoEm` em Brasília. */
export function referenciaDoAviso(s: SituacaoDoCiclo): string {
  if (s.cicloRef) return s.cicloRef;
  if (s.estado === 'em_atraso' && s.periodoFim) return s.periodoFim;
  return dataDeEstado(s.estadoEm);
}

const AVISOS_POR_ESTADO: Partial<Record<EstadoAssinatura, ReadonlyArray<readonly [number, TipoDeAviso]>>> = {
  teste: [[20, 'teste_20'], [27, 'teste_27'], [30, 'teste_30']],
  em_atraso: [[1, 'atraso_1'], [3, 'atraso_3'], [6, 'atraso_6']],
  so_exportar: [[23, 'exportar_23'], [29, 'exportar_29']],
};

function transicao(s: SituacaoDoCiclo, dia: number, hoje: string): { para: EstadoAssinatura; bloqueante: boolean } | null {
  switch (s.estado) {
    case 'teste':
      return dia >= DIAS_DO_TESTE + 1 ? { para: 'so_exportar', bloqueante: true } : null;
    case 'ativa':
      if (!s.periodoFim || hoje <= s.periodoFim) return null;
      return s.renovacaoCancelada ? { para: 'so_exportar', bloqueante: true } : { para: 'em_atraso', bloqueante: false };
    case 'em_atraso':
      return dia >= DIAS_DE_TOLERANCIA + 1 ? { para: 'so_exportar', bloqueante: true } : null;
    case 'so_exportar':
      return dia >= DIAS_DE_EXPORTACAO ? { para: 'encerrada', bloqueante: true } : null;
    default:
      return null;
  }
}

/**
 * `regras.compensacaoAte` (E3-02, §12.5): com um boleto emitido e no prazo, o último dia (AAAA-MM-DD) da compensação dele
 * (vencimento + 3 dias úteis). Até esse dia, a transição bloqueante que sai de `teste` ou de `em_atraso` não acontece e não
 * conta como segurada pelo modo.
 */
export function proximoPasso(
  s: SituacaoDoCiclo,
  hoje: string,
  regras: { bloqueioLiberado: boolean; compensacaoAte: string | null },
  jaRegistrados: ReadonlySet<TipoDeAviso>,
): Passo {
  const dia = diaDoCiclo(s, hoje);
  const devidos = (AVISOS_POR_ESTADO[s.estado] ?? []).filter(([d, t]) => dia >= d && !jaRegistrados.has(t)).map(([, t]) => t);
  const aviso = devidos.length ? devidos[devidos.length - 1] : null;
  const pulados = devidos.slice(0, -1);

  const t = transicao(s, dia, hoje);
  let para: EstadoAssinatura | null = null;
  let seguradaPeloModo: EstadoAssinatura | null = null;
  const compensando =
    t?.bloqueante === true && (s.estado === 'teste' || s.estado === 'em_atraso') && regras.compensacaoAte !== null && hoje <= regras.compensacaoAte;
  if (t && !compensando && dataDeEstado(s.estadoEm) !== hoje) {
    if (t.bloqueante && !regras.bloqueioLiberado) seguradaPeloModo = t.para;
    else para = t.para;
  }
  return { para, bloqueante: t?.bloqueante ?? false, seguradaPeloModo, aviso, pulados };
}

export function avisoDeEntrada(estado: EstadoAssinatura): TipoDeAviso | null {
  if (estado === 'so_exportar') return 'exportar_0';
  if (estado === 'encerrada') return 'encerrada_0';
  return null;
}

/** O bloqueio só vale com a chave ligada e depois de 7 dias da ligação da cobrança (dia da ligação = dia 0, em Brasília). */
export function bloqueioLiberado(config: { ligadaEm: Date | null; bloqueioLigado: boolean }, agora: Date): boolean {
  if (!config.ligadaEm || !config.bloqueioLigado) return false;
  const liberaEm = somarDias(dataDeEstado(config.ligadaEm), DIAS_SO_AVISA);
  return hojeNoFuso(FUSO_DA_COBRANCA, agora) >= liberaEm;
}

export function diasRestantesDoTeste(estadoEm: Date, hoje: string): number {
  return Math.max(0, DIAS_DO_TESTE - diasEntre(dataDeEstado(estadoEm), hoje));
}
