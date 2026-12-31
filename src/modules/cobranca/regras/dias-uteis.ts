/**
 * Dias úteis bancários (Decisão 18): segunda a sexta fora dos feriados bancários nacionais. Feriado municipal não entra.
 * Pura: datas como AAAA-MM-DD (de Brasília), aritmética por `Date.UTC`.
 */
import { somarDias } from '@/modules/pacientes/datas';

/** Com um boleto emitido e no prazo, o bloqueio espera o vencimento dele mais 3 dias úteis (§12.5). */
export const DIAS_UTEIS_DE_COMPENSACAO = 3;

const FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25', '12-31'] as const;

const doisDigitos = (n: number) => String(n).padStart(2, '0');

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function pascoa(ano: number): string {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${doisDigitos(mes)}-${doisDigitos(dia)}`;
}

const cache = new Map<number, ReadonlySet<string>>();

/** Os fixos, o Carnaval (segunda e terça), a Sexta-feira Santa e o Corpus Christi do ano. */
export function feriadosBancarios(ano: number): ReadonlySet<string> {
  let f = cache.get(ano);
  if (!f) {
    const p = pascoa(ano);
    f = new Set([...FIXOS.map((d) => `${ano}-${d}`), somarDias(p, -48), somarDias(p, -47), somarDias(p, -2), somarDias(p, 60)]);
    cache.set(ano, f);
  }
  return f;
}

export function ehDiaUtil(iso: string): boolean {
  const [a, m, d] = iso.split('-').map(Number);
  const semana = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return semana !== 0 && semana !== 6 && !feriadosBancarios(a).has(iso);
}

/** O n-ésimo dia útil depois de `iso` (n ≥ 0; com 0, o próprio `iso`). */
export function somarDiasUteis(iso: string, n: number): string {
  if (!Number.isInteger(n) || n < 0) throw new RangeError('somarDiasUteis: n deve ser um inteiro ≥ 0');
  let dia = iso;
  for (let contados = 0; contados < n; ) {
    dia = somarDias(dia, 1);
    if (ehDiaUtil(dia)) contados++;
  }
  return dia;
}
