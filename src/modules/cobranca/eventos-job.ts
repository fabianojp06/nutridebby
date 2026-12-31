/**
 * Planos e Cobrança, Entrega 3 (E3-02, Decisão 8): o job `asaas-evento`. O corpo do webhook não é guardado nem confiado: o
 * job relê a cobrança no Asaas (a verdade, o que torna a ordem de chegada irrelevante) FORA da transação, acha o consultório
 * pelo cliente do Asaas e aplica (`aplicarSituacaoDaCobranca`) dentro de `withTenant` com o papel `worker`. A marca do
 * evento (`processado_em`, `resultado`) é gravada no contexto vazio depois do commit da aplicação: se o worker cair entre os
 * dois, a nova tentativa reaplica, e a aplicação é idempotente.
 *
 * `asaas_eventos` e a leitura de `tenants` pelo cliente do Asaas (entre consultórios) ficam no contexto vazio, como o
 * gatilho `asaas_eventos_sem_papel` exige. Nada do Asaas (nome, e-mail, documento, corpo) vai para o log.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { Db, Tx } from '@/db/client';
import { asaasEventos, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import type { EmailMessage } from '@/email/types';
import { aplicarSituacaoDaCobranca, type JobDaCobranca } from './aplicar';
import { ErroAsaas, type ClienteAsaas, type CobrancaAsaas } from './asaas/cliente';
import type { AmbienteAsaas } from './asaas/config';
import { lerEAplicarNota } from './nota-fiscal';
import { statusDoAsaas } from './regras/status';

export type ResultadoDoEvento = 'aplicado' | 'ignorado' | 'sem_consultorio' | 'ja_processado';

export type DepsDoEvento = {
  db: Db;
  asaas: ClienteAsaas;
  ambiente: AmbienteAsaas;
  agora?: Date;
  enfileirar?: (msg: EmailMessage, tx: Tx) => Promise<unknown>;
  enfileirarJob?: (job: JobDaCobranca, tx: Tx) => Promise<unknown>;
  appUrl?: string;
};

/** O consultório do cliente do Asaas no ambiente (o id do cliente é único por ambiente, `tenants_asaas_cliente_unico`). */
export async function tenantDoClienteAsaas(db: Db, ambiente: AmbienteAsaas, clienteId: string): Promise<string | null> {
  const [t] = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(and(eq(tenants.asaasAmbiente, ambiente), eq(tenants.asaasClienteId, clienteId)))
    .limit(1);
  return t?.id ?? null;
}

async function lerOuNada(asaas: ClienteAsaas, id: string): Promise<CobrancaAsaas | null> {
  try {
    return await asaas.lerCobranca(id);
  } catch (e) {
    if (e instanceof ErroAsaas && e.tipo === 'nao_encontrado') return null; // de outra conta do Asaas ou apagada de vez
    throw e; // fora do ar, tempo esgotado: o pg-boss tenta de novo
  }
}

export async function processarEventoAsaas(data: { eventoId: string }, deps: DepsDoEvento): Promise<ResultadoDoEvento> {
  const { db } = deps;
  const agora = deps.agora ?? new Date();
  const [ev] = await db.select().from(asaasEventos).where(eq(asaasEventos.id, data.eventoId)).limit(1);
  if (!ev) return 'ignorado'; // a linha já saiu (90 dias): nada a fazer
  if (ev.processadoEm) return 'ja_processado';

  const resultado = await aplicarEvento(ev, deps, agora);
  await db
    .update(asaasEventos)
    .set({ processadoEm: agora, resultado })
    .where(and(eq(asaasEventos.id, ev.id), isNull(asaasEventos.processadoEm)));
  return resultado;
}

async function aplicarEvento(ev: typeof asaasEventos.$inferSelect, deps: DepsDoEvento, agora: Date): Promise<Exclude<ResultadoDoEvento, 'ja_processado'>> {
  // INVOICE_* (a nota fiscal, Task 9): relê a nota no Asaas e grava a situação e o link na cobrança
  if (ev.evento.startsWith('INVOICE_')) {
    if (!ev.recursoId || !ev.clienteId) return 'ignorado';
    const tenantId = await tenantDoClienteAsaas(deps.db, deps.ambiente, ev.clienteId);
    if (!tenantId) return 'sem_consultorio';
    return (await lerEAplicarNota(deps.db, { tenantId, notaId: ev.recursoId }, { asaas: deps.asaas })) ? 'aplicado' : 'ignorado';
  }
  // SUBSCRIPTION_* e os outros não mudam nada (a cobrança de cada mês chega pelo PAYMENT_* dela)
  if (!ev.evento.startsWith('PAYMENT_') || !ev.recursoId) return 'ignorado';
  const c = await lerOuNada(deps.asaas, ev.recursoId);
  if (!c) return 'ignorado';
  const tenantId = c.clienteId ? await tenantDoClienteAsaas(deps.db, deps.ambiente, c.clienteId) : null;
  if (!tenantId) return 'sem_consultorio';
  // (rev. 9) o estorno de uma parcela só vale com todas estornadas: as parcelas também são lidas antes da transação
  const parcelas = c.parcelamentoId && statusDoAsaas(c) === 'estornada' ? await deps.asaas.cobrancasDoParcelamento(c.parcelamentoId) : undefined;
  const r = await withTenant(
    { tenantId, role: 'worker' },
    (tx) =>
      aplicarSituacaoDaCobranca(tx, tenantId, c, agora, {
        ambiente: deps.ambiente,
        enfileirar: deps.enfileirar,
        enfileirarJob: deps.enfileirarJob,
        appUrl: deps.appUrl,
        parcelas,
      }),
    deps.db,
  );
  return r === 'pago' || r === 'mudou' || r === 'duplicidade' ? 'aplicado' : 'ignorado';
}
