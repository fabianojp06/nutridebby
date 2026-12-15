import { semInvalidosNoBanco } from '@/lib/texto-seguro';
import { DIAS_ENTRE_PESQUISAS, HORARIO_DO_ENVIO, HORAS_DEPOIS_DA_CONSULTA, HORAS_JANELA_DA_CONSULTA, MOTIVO_MAX, MSG_NPS, POUCAS_RESPOSTAS } from './constantes';

/**
 * PD-135: as regras puras da pesquisa de satisfação — a resposta do paciente (RN-NPS-06), a categoria de cada nota e o
 * cálculo do NPS (RN-NPS-10), a regra dos 90 dias e a janela da consulta (RN-NPS-02, RN-NPS-03). Sem banco: o gatilho
 * nps_envios_regras repete o que importa (nota, motivo, 90 dias) como última defesa.
 */

const HORA_MS = 3_600_000;
const DIA_MS = 86_400_000;

export type Categoria = 'promotor' | 'neutro' | 'detrator';

/** RN-NPS-10: 9 e 10 promotores; 7 e 8 neutros; 0 a 6 detratores. */
export function categoria(nota: number): Categoria {
  if (!Number.isInteger(nota) || nota < 0 || nota > 10) throw new RangeError('nps: nota fora de 0 a 10');
  return nota >= 9 ? 'promotor' : nota >= 7 ? 'neutro' : 'detrator';
}

export type Contagem = { respostas: number; promotores: number; neutros: number; detratores: number };

/** As contagens de uma lista de notas. */
export function contar(notas: readonly number[]): Contagem {
  const c: Contagem = { respostas: 0, promotores: 0, neutros: 0, detratores: 0 };
  for (const n of notas) {
    const k = categoria(n);
    c.respostas++;
    if (k === 'promotor') c.promotores++;
    else if (k === 'neutro') c.neutros++;
    else c.detratores++;
  }
  return c;
}

/**
 * RN-NPS-10: NPS = % de promotores − % de detratores, arredondado ao inteiro (de −100 a +100). Sem resposta, `null` (a tela
 * mostra "sem respostas", nunca 0, que seria uma nota).
 */
export function calcularNps(c: Pick<Contagem, 'respostas' | 'promotores' | 'detratores'>): number | null {
  if (c.respostas <= 0) return null;
  // o meio arredonda para longe do zero nos dois lados (−12,5 → −13; +12,5 → +13): `Math.round` puxaria o negativo para cima
  const x = ((c.promotores - c.detratores) * 100) / c.respostas;
  const v = Math.sign(x) * Math.round(Math.abs(x));
  return Object.is(v, -0) ? 0 : v;
}

/** RN-NPS-10: com menos de `POUCAS_RESPOSTAS` respostas no período, a nota vem com a ressalva (cada resposta pesa muito). */
export const poucasRespostas = (respostas: number): boolean => respostas > 0 && respostas < POUCAS_RESPOSTAS;

/** Percentual com uma casa (vírgula) sobre a base; sem base, null. */
export function percentual(n: number, base: number): number | null {
  return base > 0 ? Math.round((n * 1000) / base) / 10 : null;
}

export type CampoDaResposta = 'nota' | 'motivo';
export type RespostaValidada = { nota: number; motivo: string | null };
export type ResultadoDaValidacao = { ok: true; valor: RespostaValidada } | { ok: false; erros: Partial<Record<CampoDaResposta, string>> };

/** Caracteres (code points), como o `char_length` do banco: um emoji conta 1. */
export const tamanhoDoMotivo = (t: string): number => [...t].length;

/**
 * RN-NPS-06: a nota é um inteiro de 0 a 10 (o texto do formulário "7" vale; "7.5", "", "11" não); o motivo é opcional — sem
 * o NUL e o surrogate sem par (regra 3), aparado; vazio vira nulo; acima de 500 caracteres é recusado (nunca cortado em
 * silêncio). O valor recusado nunca volta na mensagem.
 */
export function validarResposta(entrada: { nota: unknown; motivo: unknown }): ResultadoDaValidacao {
  const erros: Partial<Record<CampoDaResposta, string>> = {};
  const bruto = typeof entrada.nota === 'number' ? String(entrada.nota) : entrada.nota;
  const nota = typeof bruto === 'string' && /^(?:[0-9]|10)$/.test(bruto.trim()) ? Number(bruto.trim()) : null;
  if (nota === null) erros.nota = MSG_NPS.paciente.escolhaNota;
  let motivo: string | null = null;
  if (entrada.motivo !== undefined && entrada.motivo !== null) {
    if (typeof entrada.motivo !== 'string') erros.motivo = MSG_NPS.paciente.motivoLongo;
    else {
      const limpo = semInvalidosNoBanco(entrada.motivo).trim();
      if (tamanhoDoMotivo(limpo) > MOTIVO_MAX) erros.motivo = MSG_NPS.paciente.motivoLongo;
      else motivo = limpo === '' ? null : limpo;
    }
  }
  if (nota === null || erros.motivo) return { ok: false, erros };
  return { ok: true, valor: { nota, motivo } };
}

/** RN-NPS-03: a última pesquisa do paciente (qualquer situação) foi enviada há menos de 90 dias? */
export function dentroDos90Dias(ultimoEnvio: Date | null, agora: Date): boolean {
  return ultimoEnvio !== null && agora.getTime() - ultimoEnvio.getTime() < DIAS_ENTRE_PESQUISAS * DIA_MS;
}

/** RN-NPS-02: a consulta encerrada há pelo menos 24 h e no máximo 72 h (o worker não manda pesquisa de consulta antiga). */
export function consultaNaJanela(fim: Date, agora: Date): boolean {
  const passou = agora.getTime() - fim.getTime();
  return passou >= HORAS_DEPOIS_DA_CONSULTA * HORA_MS && passou <= HORAS_JANELA_DA_CONSULTA * HORA_MS;
}

/** RN-NPS-02: das 9h às 20h no relógio do consultório (`minutos` = minutos desde a meia-noite, de `partesNoFuso`). */
export function noHorarioDoEnvio(minutosNoFuso: number): boolean {
  return minutosNoFuso >= HORARIO_DO_ENVIO.inicio * 60 && minutosNoFuso < HORARIO_DO_ENVIO.fim * 60;
}

/** Os limites da janela da consulta para o SQL: fim entre `de` e `ate` (inclusive). */
export function limitesDaJanela(agora: Date): { de: Date; ate: Date } {
  return { de: new Date(agora.getTime() - HORAS_JANELA_DA_CONSULTA * HORA_MS), ate: new Date(agora.getTime() - HORAS_DEPOIS_DA_CONSULTA * HORA_MS) };
}
