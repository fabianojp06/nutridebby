import { tenants, type TenantRow } from '@/db/schema';
import { LIMITE_PACIENTES_ESSENCIAL, PLANOS, RECURSO_PLANO_MINIMO, type Plano, type Recurso } from './catalogo';

/** O que basta do consultório para decidir o plano (os `select` que já leem `tenants` acrescentam `COLUNAS_DA_ASSINATURA`). */
export type AssinaturaDoTenant = Pick<TenantRow, 'plano' | 'assinaturaEstado'>;

export const COLUNAS_DA_ASSINATURA = { plano: tenants.plano, assinaturaEstado: tenants.assinaturaEstado };

const ehPlano = (p: string | null | undefined): p is Plano => (PLANOS as readonly string[]).includes(p ?? '');

/** Mesma tabela de `app_plano_efetivo` (0170). Estado desconhecido não libera nada. */
export function planoEfetivo(t: AssinaturaDoTenant): Plano | null {
  switch (t.assinaturaEstado) {
    case 'isenta':
    case 'teste':
      return 'completo';
    case 'ativa':
    case 'em_atraso':
      return ehPlano(t.plano) ? t.plano : null;
    case 'pausada':
      return ehPlano(t.plano) ? t.plano : 'completo';
    default:
      return null;
  }
}

export function podeUsar(t: AssinaturaDoTenant, r: Recurso): boolean {
  const atual = planoEfetivo(t);
  return atual !== null && PLANOS.indexOf(atual) >= PLANOS.indexOf(RECURSO_PLANO_MINIMO[r]);
}

export function recursosDoConsultorio(t: AssinaturaDoTenant): Record<Recurso, boolean> {
  return Object.fromEntries((Object.keys(RECURSO_PLANO_MINIMO) as Recurso[]).map((r) => [r, podeUsar(t, r)])) as Record<Recurso, boolean>;
}

/** Teto de pacientes ativos do plano efetivo; `null` sem teto. */
export function limiteDePacientes(t: AssinaturaDoTenant): number | null {
  return planoEfetivo(t) === 'essencial' ? LIMITE_PACIENTES_ESSENCIAL : null;
}

export class RecursoForaDoPlano extends Error {
  override name = 'RecursoForaDoPlano';
  constructor(readonly recurso: Recurso) {
    super(`Recurso fora do plano do consultório: ${recurso}`);
  }
}

export function exigirRecurso(t: AssinaturaDoTenant, r: Recurso): void {
  if (!podeUsar(t, r)) throw new RecursoForaDoPlano(r);
}
