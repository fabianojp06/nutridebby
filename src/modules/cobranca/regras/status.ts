/**
 * Status local da cobrança (Decisões 9 e 26). Puro. Toda aplicação usa `statusLocal`, nunca `statusDoAsaas` direto.
 */
import { somarDias } from '@/modules/pacientes/datas';
import { ANTECEDENCIA_DA_RENOVACAO_DIAS } from './periodo';

/** Os 8 do CHECK `cobrancas_status_valido` (Task 1, `src/db/schema/cobranca.ts`): mudou lá, muda aqui. */
export const STATUS_DA_COBRANCA = ['criando', 'agendada', 'pendente', 'vencida', 'paga', 'cancelada', 'estornada', 'falhou'] as const;
export type StatusDaCobranca = (typeof STATUS_DA_COBRANCA)[number];

/**
 * Os campos de `CobrancaAsaas` (Task 2, `src/modules/cobranca/asaas/cliente.ts`) que estas regras leem, declarados aqui
 * para não depender da Task 2; a `CobrancaAsaas` encaixa por estrutura.
 */
type CamposDaCobrancaAsaas = { status: string; excluida: boolean; vencimento: string; assinaturaId: string | null };

const DO_ASAAS: Readonly<Record<string, StatusDaCobranca>> = {
  CONFIRMED: 'paga',
  RECEIVED: 'paga',
  RECEIVED_IN_CASH: 'paga',
  OVERDUE: 'vencida',
  REFUNDED: 'estornada',
  PENDING: 'pendente',
  AWAITING_RISK_ANALYSIS: 'pendente',
};

/**
 * O status do Asaas no nosso. `deleted` → `cancelada`, salvo quando a cobrança já está paga ou estornada no Asaas (quem
 * pagou nunca é tratado como cancelado). O resto (`REFUND_REQUESTED`, `CHARGEBACK_*`, …) → `null`: não muda nada (a
 * confirmar no sandbox).
 */
export function statusDoAsaas(c: Pick<CamposDaCobrancaAsaas, 'status' | 'excluida'>): StatusDaCobranca | null {
  const s = Object.hasOwn(DO_ASAAS, c.status) ? DO_ASAAS[c.status] : null;
  if (c.excluida) return s === 'paga' || s === 'estornada' ? s : 'cancelada';
  return s;
}

/**
 * (rev. 1, Decisão 26) O `statusDoAsaas`, salvo a cobrança `pendente` da assinatura do cartão que ainda não é devida
 * (vencimento além do período pago ou a mais de 10 dias de hoje), que fica `agendada`.
 */
export function statusLocal(
  c: Pick<CamposDaCobrancaAsaas, 'status' | 'excluida' | 'vencimento' | 'assinaturaId'>,
  conta: { periodoFim: string | null; hoje: string },
): StatusDaCobranca | null {
  const s = statusDoAsaas(c);
  if (s !== 'pendente' || c.assinaturaId === null) return s;
  const alemDoPeriodo = conta.periodoFim !== null && c.vencimento > conta.periodoFim;
  const longe = c.vencimento > somarDias(conta.hoje, ANTECEDENCIA_DA_RENOVACAO_DIAS);
  return alemDoPeriodo || longe ? 'agendada' : 'pendente';
}

const ORDEM: Partial<Record<StatusDaCobranca, number>> = { criando: 0, agendada: 1, pendente: 2, vencida: 3, paga: 4, estornada: 5 };
const ABERTOS: ReadonlySet<StatusDaCobranca> = new Set(['criando', 'agendada', 'pendente', 'vencida']);

/**
 * Decisão 9: o status só avança (`criando < agendada < pendente < vencida < paga < estornada`). `cancelada` sai de qualquer
 * aberta e `falhou` só da `criando`; as duas só saem para `paga`. Ficar no mesmo status não é ir.
 */
export function podeIrPara(atual: StatusDaCobranca, novo: StatusDaCobranca): boolean {
  if (atual === novo) return false;
  if (atual === 'cancelada' || atual === 'falhou') return novo === 'paga';
  if (novo === 'cancelada') return ABERTOS.has(atual);
  if (novo === 'falhou') return atual === 'criando';
  const de = ORDEM[atual];
  const para = ORDEM[novo];
  return de !== undefined && para !== undefined && para > de;
}
