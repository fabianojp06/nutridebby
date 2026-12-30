/**
 * Planos e Cobrança, Entrega 3 (E3-07, Decisão 20): a nota fiscal de serviço de cada pagamento. O worker a agenda no Asaas
 * (`POST /v3/invoices` com `payment`) quando a cobrança vira `paga` (job `asaas-nota`, Task 4), com os dados fiscais da
 * seção "Nota fiscal" do admin (`cobranca_config`, Task 10). O webhook `INVOICE_*` só avisa: o job relê a nota no Asaas e
 * `aplicarEventoDaNota` grava a situação e o link do PDF na cobrança (`nota_status`, `nota_url`).
 *
 * Contextos: `cobranca_config` (chave global, fora da RLS) e a leitura do cliente do Asaas no contexto vazio; `cobrancas`
 * só em `withTenant` com o papel `worker`. Nada do Asaas (nome, e-mail, documento, corpo) vai para o log.
 */
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import type { Db, Tx } from '@/db/client';
import { cobrancaConfig, cobrancas } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { FUSO_DA_COBRANCA } from '@/modules/assinatura/maquina';
import { preencher } from '@/modules/assinatura/textos';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import { CATALOGO, PLANOS, type Plano } from '@/modules/planos/catalogo';
import { ErroAsaas, type ClienteAsaas, type NotaAsaas } from './asaas/cliente';
import type { AmbienteAsaas } from './asaas/config';
import { adicionarCiclo, type Ciclo } from './regras/periodo';
import { MSG_COBRANCA as M } from './textos';

export type ResultadoDaNota = 'agendada' | 'ja_existe' | 'sem_config' | 'nao_paga' | 'erro';
export type StatusDaNota = 'agendada' | 'autorizada' | 'erro' | 'cancelada';

/** Uma reserva (`nota_status = 'agendada'` sem `nota_asaas_id`) mais velha que isto é de um worker que caiu (o job expira em 120 s). */
const RESERVA_ABANDONADA_MS = 5 * 60_000;

/** O status da nota no Asaas no nosso; `null` não muda nada (a confirmar no sandbox: os nomes e o corpo). */
export function statusLocalDaNota(statusDoAsaas: string): StatusDaNota | null {
  switch (statusDoAsaas) {
    case 'SCHEDULED':
    case 'SYNCHRONIZED':
    case 'AUTHORIZATION_PENDING':
      return 'agendada';
    case 'AUTHORIZED':
      return 'autorizada';
    case 'ERROR':
      return 'erro';
    case 'CANCELED':
      return 'cancelada';
    default:
      return null; // CANCELLATION_PENDING, CANCELLATION_DENIED, …
  }
}

/** A nota só avança: `agendada < erro < autorizada < cancelada` (o ERROR atrasado não derruba a nota já autorizada). */
const POSTO: Record<StatusDaNota, number> = { agendada: 0, erro: 1, autorizada: 2, cancelada: 3 };

const ehPlano = (v: string): v is Plano => (PLANOS as readonly string[]).includes(v);

type ConfigFiscal = { servico: { id: string | null; codigo: string | null; nome: string }; aliquotaIss: number; descricao: string };

/** A configuração fiscal completa (nome, um dos dois códigos do serviço e a alíquota), ou `null` (§12.12). */
async function configFiscal(db: Db): Promise<ConfigFiscal | null> {
  const [c] = await db.select().from(cobrancaConfig).limit(1);
  if (!c?.nfServicoNome || (!c.nfServicoId && !c.nfServicoCodigo) || c.nfAliquotaIss === null) return null;
  return {
    servico: { id: c.nfServicoId, codigo: c.nfServicoCodigo, nome: c.nfServicoNome },
    aliquotaIss: Number(c.nfAliquotaIss),
    descricao: c.nfDescricao || M.descricaoDaNotaPadrao,
  };
}

/** (integração) Os dados fiscais estão completos (o mesmo critério do job): o resumo diário diz por que a nota não saiu. */
export async function notaFiscalConfigurada(db: Db): Promise<boolean> {
  return (await configFiscal(db)) !== null;
}

/** A descrição da nota: o texto do admin com `{plano}` e `{periodo}` (o período que a cobrança paga, a partir do vencimento). */
function descricaoDaNota(modelo: string, c: { plano: string; ciclo: string; vencimento: string }): string {
  const fim = adicionarCiclo(c.vencimento, c.ciclo as Ciclo);
  return preencher(modelo, { plano: ehPlano(c.plano) ? CATALOGO[c.plano].nome : c.plano, periodo: `${formatarData(c.vencimento)} a ${formatarData(fim)}` });
}

/**
 * O job `asaas-nota`: agenda a nota da cobrança paga, uma vez. Idempotente: a reserva (`nota_status = 'agendada'`, gravada
 * antes de falar com o Asaas) barra o segundo job ao mesmo tempo; a nota que já existe no Asaas (a gravação local se perdeu)
 * é adotada, não repetida. Pagamento em duplicidade (a ser reembolsado) não recebe nota. Recusa do Asaas (400) → `erro`
 * (vai ao resumo, sem repetir); falha de rede, tempo esgotado ou 5xx sobem para o pg-boss tentar de novo.
 */
export async function agendarNotaDaCobranca(
  db: Db,
  data: { tenantId: string; cobrancaId: string },
  deps: { asaas: ClienteAsaas; ambiente: AmbienteAsaas; agora?: Date },
): Promise<ResultadoDaNota> {
  const agora = deps.agora ?? new Date();
  const worker = { tenantId: data.tenantId, role: 'worker' as const };
  const [c] = await withTenant(worker, (tx) => tx.select().from(cobrancas).where(and(eq(cobrancas.id, data.cobrancaId), eq(cobrancas.tenantId, data.tenantId))).limit(1), db);
  if (!c || c.status !== 'paga' || c.duplicidade || c.ambiente !== deps.ambiente || !c.asaasId) return 'nao_paga';
  if (c.notaStatus !== null && c.notaAsaasId !== null) return 'ja_existe';

  const cfg = await configFiscal(db);
  if (!cfg) return 'sem_config';

  // a reserva: só um job passa (ou o que retoma uma reserva abandonada)
  const reservada = await withTenant(
    worker,
    (tx) =>
      tx
        .update(cobrancas)
        .set({ notaStatus: 'agendada', updatedAt: agora })
        .where(
          and(
            eq(cobrancas.id, c.id),
            isNull(cobrancas.notaAsaasId),
            or(isNull(cobrancas.notaStatus), and(eq(cobrancas.notaStatus, 'agendada'), lt(cobrancas.updatedAt, new Date(agora.getTime() - RESERVA_ABANDONADA_MS)))),
          ),
        )
        .returning({ id: cobrancas.id }),
    db,
  );
  if (reservada.length === 0) return 'ja_existe';

  const gravar = (campos: { notaStatus: StatusDaNota | null; notaAsaasId?: string; notaUrl?: string | null }) =>
    withTenant(worker, (tx) => tx.update(cobrancas).set({ ...campos, updatedAt: agora }).where(eq(cobrancas.id, c.id)), db);

  try {
    const existentes = await deps.asaas.notasDoPagamento(c.asaasId);
    if (existentes.length > 0) {
      const n = existentes[0];
      const s = statusLocalDaNota(n.status) ?? 'agendada';
      await gravar({ notaStatus: s, notaAsaasId: n.id, notaUrl: s === 'autorizada' ? n.pdfUrl : null });
      return 'ja_existe';
    }
    const n = await deps.asaas.agendarNota({
      pagamentoId: c.asaasId,
      valorCentavos: c.valorCentavos,
      descricao: descricaoDaNota(cfg.descricao, c),
      data: hojeNoFuso(FUSO_DA_COBRANCA, agora),
      servico: cfg.servico,
      aliquotaIss: cfg.aliquotaIss,
    });
    await gravar({ notaStatus: 'agendada', notaAsaasId: n.id });
    return 'agendada';
  } catch (e) {
    if (e instanceof ErroAsaas && e.tipo === 'recusado') {
      await gravar({ notaStatus: 'erro' });
      return 'erro';
    }
    await gravar({ notaStatus: null }); // devolve a reserva: a nova tentativa do pg-boss agenda
    throw e;
  }
}

/**
 * Grava na cobrança a situação da nota relida no Asaas. Acha a cobrança pelo id da nota (ou, se a nota foi criada fora do
 * sistema, pelo id do pagamento) e só deixa a situação avançar. Roda na transação do consultório (RLS: nota de outro
 * consultório não acha nada). `true` se havia cobrança.
 */
export async function aplicarNota(tx: Tx, n: NotaAsaas): Promise<boolean> {
  let [c] = await tx.select().from(cobrancas).where(eq(cobrancas.notaAsaasId, n.id)).limit(1);
  if (!c && n.pagamentoId) [c] = await tx.select().from(cobrancas).where(and(eq(cobrancas.asaasId, n.pagamentoId), isNull(cobrancas.notaAsaasId))).limit(1);
  if (!c) return false;
  const novo = statusLocalDaNota(n.status);
  if (!novo) return true;
  const atual = c.notaStatus as StatusDaNota | null;
  if (atual && POSTO[novo] < POSTO[atual]) return true;
  await tx
    .update(cobrancas)
    .set({ notaStatus: novo, notaAsaasId: n.id, notaUrl: novo === 'autorizada' ? n.pdfUrl : null, updatedAt: new Date() })
    .where(eq(cobrancas.id, c.id));
  return true;
}

/** `INVOICE_AUTHORIZED` → `autorizada` com o link do PDF; `INVOICE_ERROR` → `erro`; `INVOICE_CANCELED` → `cancelada`. */
export async function aplicarEventoDaNota(tx: Tx, n: NotaAsaas): Promise<void> {
  await aplicarNota(tx, n);
}

/**
 * O ramo `INVOICE_*` do job `asaas-evento`: relê a nota no Asaas (a verdade, Decisão 8) FORA da transação e a aplica no
 * consultório. Devolve se havia cobrança com essa nota (o webhook pode chegar antes de o `agendarNotaDaCobranca` gravar o id
 * da nota; então não há nada a aplicar e os eventos seguintes da nota o fazem).
 */
export async function lerEAplicarNota(
  db: Db,
  data: { tenantId: string; notaId: string },
  deps: { asaas: ClienteAsaas },
): Promise<boolean> {
  const worker = { tenantId: data.tenantId, role: 'worker' as const };
  const [c] = await withTenant(worker, (tx) => tx.select({ asaasId: cobrancas.asaasId }).from(cobrancas).where(eq(cobrancas.notaAsaasId, data.notaId)).limit(1), db);
  if (!c?.asaasId) return false;
  let notas: NotaAsaas[];
  try {
    notas = await deps.asaas.notasDoPagamento(c.asaasId);
  } catch (e) {
    if (e instanceof ErroAsaas && e.tipo === 'nao_encontrado') return false;
    throw e; // fora do ar, tempo esgotado: o pg-boss tenta de novo
  }
  const n = notas.find((x) => x.id === data.notaId);
  if (!n) return false;
  return withTenant(worker, (tx) => aplicarNota(tx, n), db);
}
