import { and, count, eq } from 'drizzle-orm';
import type { Tx } from '@/db/client';
import { patients } from '@/db/schema';

export const MENSAGEM_LIMITE_PACIENTES =
  'Seu plano Essencial permite até 30 pacientes ativos. Arquive um paciente para liberar uma vaga ou veja os planos em Configurações › Plano e cobrança.';

/** A recepção não abre Configurações › Plano e cobrança (`requireNutri`): o aviso dela manda falar com a nutricionista. */
export const MENSAGEM_LIMITE_PACIENTES_RECEPCAO =
  'O plano Essencial do consultório permite até 30 pacientes ativos. Fale com a nutricionista responsável para liberar uma vaga.';

export function mensagemDoLimite(papel: string): string {
  return papel === 'recepcao' ? MENSAGEM_LIMITE_PACIENTES_RECEPCAO : MENSAGEM_LIMITE_PACIENTES;
}

/** Mensagem fixa do RAISE de `app_patients_limite_do_plano` (0170). */
const MENSAGEM_DO_BANCO = 'limite de pacientes ativos do plano';

export class LimiteDePacientesError extends Error {
  override name = 'LimiteDePacientesError';
  constructor() {
    super(MENSAGEM_LIMITE_PACIENTES);
  }
}

/** O erro é a recusa do 31º paciente ativo do Essencial: o P0001 do gatilho em qualquer nível da cadeia de `cause` (o Drizzle e o `DbError` embrulham), ou o erro do módulo. */
export function ehLimiteDePacientes(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; e && typeof e === 'object' && i < 5; i++) {
    if (e instanceof LimiteDePacientesError) return true;
    const pg = e as { code?: unknown; message?: unknown; cause?: unknown };
    if (pg.code === 'P0001' && pg.message === MENSAGEM_DO_BANCO) return true;
    e = pg.cause;
  }
  return false;
}

/** Pacientes `ativo` do consultório, na sessão da transação (`withTenant`). */
export async function pacientesAtivos(tx: Tx, tenantId: string): Promise<number> {
  const [r] = await tx.select({ n: count() }).from(patients).where(and(eq(patients.tenantId, tenantId), eq(patients.status, 'ativo')));
  return Number(r?.n ?? 0);
}
