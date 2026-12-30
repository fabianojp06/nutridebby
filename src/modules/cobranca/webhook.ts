/**
 * Planos e Cobrança, Entrega 3 (E3-02, Decisão 8): o webhook do Asaas só autentica, grava o id do evento e enfileira. A
 * verdade é a cobrança relida no Asaas pelo job (`eventos-job.ts`), o que torna a ordem de chegada irrelevante.
 *
 * - Autenticação: o cabeçalho `asaas-access-token` (o token que a admin cadastra no painel do Asaas e no Easypanel,
 *   `ASAAS_WEBHOOK_TOKEN`), comparado em tempo constante também no tamanho (`tokenConfere`).
 * - Idempotência (Review Focus 1): o id do evento entra em `asaas_eventos` com `on conflict do nothing`; só o que entrou
 *   agora é enfileirado, na MESMA transação (o job só existe se a linha existir, e a linha só fica se o job entrou). O mesmo
 *   evento de novo responde 200 sem efeito, e o Asaas para de repetir.
 * - Segredos (spec §4, regra 3): nada do corpo, do token nem dos ids vai para o log; só o motivo da recusa. A linha guarda só
 *   os ids do Asaas e o tipo do evento, nunca o corpo (nome, e-mail, CPF/CNPJ da pagadora).
 *
 * `asaas_eventos` não tem tenant_id (o evento chega antes de se saber o consultório): transação no contexto vazio, como o
 * gatilho `asaas_eventos_sem_papel` exige.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { fromDrizzle } from 'pg-boss';
import { getDb, type Db, type Tx } from '@/db/client';
import { asaasEventos } from '@/db/schema';
import { getBoss } from '@/jobs/boss';
import type { QueueName } from '@/jobs/queues';
import { CorpoGrandeError, lerCorpoLimitado } from '@/lib/corpo';
import { logger } from '@/lib/logger';

export const FILA_DO_EVENTO_ASAAS = 'asaas-evento' satisfies QueueName;
const LIMITE_CORPO = 64 * 1024;
/** Um id do Asaas (`evt_…`, `pay_…`, `cus_…`) é curto; texto maior não é id e não é gravado. */
const MAX_ID = 200;

/**
 * Tempo constante também no tamanho: compara os SHA-256 (sempre 32 bytes) com `timingSafeEqual`. O `safeEqual` de
 * `src/lib/crypto.ts` sai cedo quando os tamanhos diferem, o que contaria o tamanho do token a quem mede.
 */
export function tokenConfere(recebido: string, esperado: string): boolean {
  const a = createHash('sha256').update(recebido, 'utf8').digest();
  const b = createHash('sha256').update(esperado, 'utf8').digest();
  return timingSafeEqual(a, b);
}

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const idDe = (v: unknown): string | null => (typeof v === 'string' && v !== '' && v.length <= MAX_ID ? v : null);

/** O recurso do evento (a cobrança, a nota ou a assinatura) e o cliente dele: só os ids. */
function recursoDo(corpo: Record<string, unknown>): { recursoId: string | null; clienteId: string | null } {
  const r = obj(corpo.payment) ?? obj(corpo.invoice) ?? obj(corpo.subscription);
  return { recursoId: idDe(r?.id), clienteId: idDe(r?.customer) };
}

/** Enfileira o job do evento na transação da linha (molde de `src/modules/notificacoes/whatsapp/webhook.ts`). */
export async function enfileirarEventoAsaas(eventoId: string, tx: Tx): Promise<void> {
  const id = await (await getBoss()).send(FILA_DO_EVENTO_ASAAS, { eventoId }, { db: fromDrizzle(tx, sql), singletonKey: eventoId });
  if (!id) throw new Error('A fila de eventos do Asaas recusou o evento');
}

const recusar = (motivo: 'sem_cabecalho' | 'token_diferente') => {
  logger.warn({ motivo }, 'webhook do Asaas recusado'); // só o motivo: nunca o token, o corpo nem os ids
  return Response.json({ erro: 'Não autorizado.' }, { status: 401 });
};

/**
 * Sem token configurado (Asaas desligado): 404 · cabeçalho ausente ou diferente: 401 · corpo > 64 KB: 413 · JSON inválido ou
 * sem `id`/`event` string: 400 · senão 200 `{ ok: true }`, também no evento repetido e no desconhecido (o job o ignora).
 */
export async function receberWebhookAsaas(
  req: Request,
  o: { token: string | undefined; db?: Db; enfileirar?: (eventoId: string, tx: Tx) => Promise<void> },
): Promise<Response> {
  if (!o.token) return new Response(null, { status: 404 });
  const recebido = req.headers.get('asaas-access-token');
  if (recebido === null || recebido === '') return recusar('sem_cabecalho');
  if (!tokenConfere(recebido, o.token)) return recusar('token_diferente');

  let corpo: Record<string, unknown> | null;
  try {
    corpo = obj(JSON.parse((await lerCorpoLimitado(req, LIMITE_CORPO)).toString('utf8')));
  } catch (e) {
    if (e instanceof CorpoGrandeError) return Response.json({ erro: 'Grande demais.' }, { status: 413 });
    return Response.json({ erro: 'JSON inválido.' }, { status: 400 });
  }
  const id = idDe(corpo?.id);
  const evento = typeof corpo?.event === 'string' && corpo.event !== '' && corpo.event.length <= MAX_ID ? corpo.event : null;
  if (!corpo || !id || !evento) return Response.json({ erro: 'Evento inválido.' }, { status: 400 });

  const db = o.db ?? getDb();
  const enfileirar = o.enfileirar ?? enfileirarEventoAsaas;
  // o produtor sobe (se ainda não subiu) ANTES de a transação segurar uma conexão do app (revisão 2 da T12 do WhatsApp)
  if (!o.enfileirar) await getBoss();
  const { recursoId, clienteId } = recursoDo(corpo);
  await db.transaction(async (tx) => {
    const novo = await tx.insert(asaasEventos).values({ id, evento, recursoId, clienteId }).onConflictDoNothing().returning({ id: asaasEventos.id });
    if (novo.length) await enfileirar(id, tx); // repetido → 200 sem enfileirar
  });
  return Response.json({ ok: true });
}
