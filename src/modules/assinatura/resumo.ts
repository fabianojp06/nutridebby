/**
 * Planos e Cobrança, Entrega 2 (E2-04; Decisão 6): o resumo diário aos admins, às 08:30 de Brasília, 30 minutos depois do motor.
 *
 * - Montado do que o motor GRAVOU no dia (`assinatura_historico`: mudou, segurada, falhou) e das contas `encerrada` com o
 *   inventário já avisado; nunca da memória do motor. Por isso a nova tentativa depois de uma falha sai com as mudanças do dia.
 * - Idempotente: `assinatura_resumos (dia)` é marcado na MESMA transação dos e-mails (`on conflict do nothing returning`);
 *   se um enfileiramento falha, a marca volta atrás junto. Duas execuções no mesmo dia: a segunda não manda nada.
 * - Sem a cobrança ligada, não envia (a entrega entra adormecida). Só o nome do consultório e o estado: nenhum dado de paciente.
 *
 * E3-09a (Decisão 24): "Pagaram ontem" e "Falhas da cobrança", lidas conta a conta das cobranças (contexto `worker` do próprio
 * consultório) do dia anterior em Brasília, mais os eventos do Asaas de cliente desconhecido (`asaas_eventos`, sem consultório,
 * sem nome). Nenhum dado de paciente.
 *
 * Regra 1 do CLAUDE.md: lê `tenants` e `user` (fora da RLS) e, uma conta por vez, `assinatura_historico` e `cobrancas` no
 * contexto `worker` do próprio consultório. `assinatura_resumos` não tem tenant_id; o gatilho dela só pede o papel `worker`.
 */
import { and, eq, isNotNull, isNull, like, or, sql } from 'drizzle-orm';
import type { Db, Tx } from '@/db/client';
import { assinaturaHistorico, assinaturaResumos, asaasEventos, cobrancas, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { enqueueEmail } from '@/email/queue';
import type { EmailMessage } from '@/email/types';
import { getWorkerEnv } from '@/env';
import { urlDoApp } from '@/lib/url-do-app';
import { notaFiscalConfigurada } from '@/modules/cobranca/nota-fiscal';
import { MSG_COBRANCA } from '@/modules/cobranca/textos';
import { formatarData, hojeNoFuso, somarDias } from '@/modules/pacientes/datas';
import { formatarPreco, type EstadoAssinatura } from '@/modules/planos/catalogo';
import { lerConfigDaCobranca } from '@/modules/plataforma/cobranca';
import { emailsDosAdmins } from '@/modules/plataforma/monitoramento';
import { bloqueioLiberado, FUSO_DA_COBRANCA } from './maquina';

type Resumo = Extract<EmailMessage, { tipo: 'resumo_assinaturas' }>;
type Enfileirar = (msg: EmailMessage, tx: Tx) => Promise<unknown>;

/** Contexto `worker` sem consultório real: só para gravar em tabela sem tenant_id (`assinatura_resumos`). */
const SEM_CONSULTORIO = '00000000-0000-0000-0000-000000000000';


type LinhaDaCobranca = {
  status: string;
  forma: string;
  valorCentavos: number;
  duplicidade: boolean;
  estornadoEm: Date | null;
  notaStatus: string | null;
  asaasAssinaturaId: string | null;
};
type ContaDaCobranca = { estado: string; dadosEliminadosEm: Date | null; asaasAssinaturaId: string | null };

/**
 * Por que a cobrança aparece em "Falhas da cobrança" (ou `null`: está bem). Uma só linha por cobrança, pelo mais grave:
 * estorno, depois o pagamento que não comprou período (eliminação, assinatura antiga, conta isenta, duplicidade), a cobrança
 * que não saiu e a nota que não saiu.
 */
export function motivoDaFalha(l: LinhaDaCobranca, conta: ContaDaCobranca, notaConfigurada: boolean): string | null {
  const R = MSG_COBRANCA.resumo;
  if (l.status === 'estornada') return R.motivoEstorno;
  if (l.estornadoEm) return R.motivoEstornoParcial;
  if (l.duplicidade) {
    if (conta.dadosEliminadosEm) return R.motivoDepoisDaEliminacao;
    if (l.asaasAssinaturaId && l.asaasAssinaturaId !== conta.asaasAssinaturaId) return R.motivoAssinaturaAntiga;
    if (conta.estado === 'isenta') return R.motivoIsenta;
    return R.motivoDuplicidade;
  }
  if (l.status === 'falhou') return R.motivoNaoGerada;
  if (l.notaStatus === 'erro') return R.motivoNotaErro;
  // (integração) `sem_config` não é status da nota (CHECK `cobrancas_nota_status_valido`): a paga do dia anterior sem nota é
  // a falta dos dados fiscais (o job volta a tentar pela conciliação) ou a nota parada
  if (l.status === 'paga' && l.notaStatus === null) return notaConfigurada ? R.motivoNotaNaoSaiu : R.motivoNotaSemConfig;
  return null;
}

/** O dia de Brasília de uma coluna de instante, como 'AAAA-MM-DD'. */
const diaEmBrasilia = (col: unknown) => sql`(${col as never} at time zone ${FUSO_DA_COBRANCA})::date`;

/** "Pagaram ontem" e "Falhas da cobrança" do dia anterior (Brasília), conta a conta, e os eventos de cliente desconhecido. */
async function lerCobrancas(db: Db, ontem: string): Promise<Pick<Resumo, 'pagaram' | 'falhasDaCobranca'>> {
  const pagaram: Resumo['pagaram'] = [];
  const falhas: Resumo['falhasDaCobranca'] = [];
  // também as contas com os dados eliminados: o pagamento depois da eliminação é o que o dono precisa reembolsar
  const contas = await db
    .select({ id: tenants.id, nome: tenants.nomeExibicao, estado: tenants.assinaturaEstado, dadosEliminadosEm: tenants.dadosEliminadosEm, asaasAssinaturaId: tenants.asaasAssinaturaId })
    .from(tenants)
    .orderBy(tenants.nomeExibicao, tenants.id);
  const eventosDeChargeback = await db
    .select({ recursoId: asaasEventos.recursoId })
    .from(asaasEventos)
    .where(and(like(asaasEventos.evento, 'PAYMENT_CHARGEBACK%'), isNotNull(asaasEventos.recursoId), sql`${diaEmBrasilia(asaasEventos.recebidoEm)} = ${ontem}::date`));
  const chargebacks = new Set(eventosDeChargeback.map((e) => e.recursoId as string));
  const notaConfigurada = await notaFiscalConfigurada(db);
  for (const c of contas) {
    const linhas = await withTenant(
      { tenantId: c.id, role: 'worker' },
      (tx) =>
        tx
          .select({
            status: cobrancas.status,
            forma: cobrancas.forma,
            valorCentavos: cobrancas.valorCentavos,
            duplicidade: cobrancas.duplicidade,
            estornadoEm: cobrancas.estornadoEm,
            notaStatus: cobrancas.notaStatus,
            asaasAssinaturaId: cobrancas.asaasAssinaturaId,
            asaasId: cobrancas.asaasId,
            pagoEm: cobrancas.pagoEm,
          })
          .from(cobrancas)
          .where(
            and(
              eq(cobrancas.tenantId, c.id),
              or(
                sql`${diaEmBrasilia(cobrancas.pagoEm)} = ${ontem}::date`,
                sql`${diaEmBrasilia(cobrancas.estornadoEm)} = ${ontem}::date`,
                sql`${diaEmBrasilia(cobrancas.updatedAt)} = ${ontem}::date`,
              ),
            ),
          )
          .orderBy(cobrancas.createdAt, cobrancas.id),
      db,
    );
    for (const l of linhas) {
      const pagouOntem = l.pagoEm !== null && hojeNoFuso(FUSO_DA_COBRANCA, l.pagoEm) === ontem;
      if (pagouOntem && l.status === 'paga') pagaram.push({ nome: c.nome, valor: formatarPreco(l.valorCentavos), forma: MSG_COBRANCA.formas[l.forma as keyof typeof MSG_COBRANCA.formas] ?? l.forma });
      const motivo = motivoDaFalha(l, c, notaConfigurada);
      if (motivo) falhas.push({ nome: c.nome, motivo });
      else if (l.asaasId && chargebacks.has(l.asaasId)) falhas.push({ nome: c.nome, motivo: MSG_COBRANCA.resumo.motivoChargeback });
    }
  }
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(asaasEventos)
    .where(and(eq(asaasEventos.resultado, 'sem_consultorio'), sql`${diaEmBrasilia(asaasEventos.recebidoEm)} = ${ontem}::date`));
  if (n > 0) falhas.push({ nome: MSG_COBRANCA.resumo.eventoDesconhecido, motivo: n === 1 ? '1 evento' : `${n} eventos` });
  return { pagaram, falhasDaCobranca: falhas };
}

async function montar(db: Db, hoje: string): Promise<Omit<Resumo, 'tipo' | 'para' | 'data' | 'modo' | 'painelUrl'>> {
  const contas = await db.select({ id: tenants.id, nome: tenants.nomeExibicao }).from(tenants).where(isNull(tenants.dadosEliminadosEm)).orderBy(tenants.nomeExibicao, tenants.id);
  const r: Omit<Resumo, 'tipo' | 'para' | 'data' | 'modo' | 'painelUrl'> = { mudaram: [], seguradas: [], aguardandoEliminacao: [], falhas: [], pagaram: [], falhasDaCobranca: [] };
  for (const c of contas) {
    const linhas = await withTenant(
      { tenantId: c.id, role: 'worker' },
      (tx) => tx.select({ tipo: assinaturaHistorico.tipo, de: assinaturaHistorico.de, para: assinaturaHistorico.para }).from(assinaturaHistorico).where(and(eq(assinaturaHistorico.tenantId, c.id), eq(assinaturaHistorico.dia, hoje))),
      db,
    );
    for (const l of linhas) {
      if (l.tipo === 'mudou' && l.de && l.para) r.mudaram.push({ nome: c.nome, de: l.de as EstadoAssinatura, para: l.para as EstadoAssinatura });
      else if (l.tipo === 'segurada' && l.para) r.seguradas.push({ nome: c.nome, para: l.para as EstadoAssinatura });
      else if (l.tipo === 'falhou') r.falhas.push({ nome: c.nome });
    }
  }
  const encerradas = await db
    .select({ nome: tenants.nomeExibicao })
    .from(tenants)
    .where(and(eq(tenants.assinaturaEstado, 'encerrada'), isNotNull(tenants.eliminacaoAvisadaEm), isNull(tenants.dadosEliminadosEm)))
    .orderBy(tenants.nomeExibicao, tenants.id);
  r.aguardandoEliminacao = encerradas.map((e) => ({ nome: e.nome }));
  Object.assign(r, await lerCobrancas(db, somarDias(hoje, -1)));
  return r;
}

/** Devolve quantos admins receberam (0 = cobrança desligada, resumo do dia já enviado ou nenhum admin). */
export async function enviarResumo(db: Db, agora: Date, deps: { enfileirar?: Enfileirar; appUrl?: string } = {}): Promise<number> {
  const config = await lerConfigDaCobranca(db);
  if (!config.ligadaEm) return 0;
  const hoje = hojeNoFuso(FUSO_DA_COBRANCA, agora);
  // Barato: o dia já marcado não monta nada
  const [ja] = await db.select({ dia: assinaturaResumos.dia }).from(assinaturaResumos).where(eq(assinaturaResumos.dia, hoje));
  if (ja) return 0;

  const listas = await montar(db, hoje);
  const modo = bloqueioLiberado(config, agora) ? 'bloqueio' : 'so_avisa';
  const painelUrl = urlDoApp(deps.appUrl ?? getWorkerEnv().APP_URL, '/admin');
  const enfileirar: Enfileirar = deps.enfileirar ?? ((msg, tx) => enqueueEmail(msg, { tx }));

  return withTenant(
    { tenantId: SEM_CONSULTORIO, role: 'worker' },
    async (tx) => {
      const marcado = await tx.insert(assinaturaResumos).values({ dia: hoje }).onConflictDoNothing().returning({ dia: assinaturaResumos.dia });
      if (!marcado.length) return 0;
      const admins = await emailsDosAdmins(tx);
      for (const para of admins) await enfileirar({ tipo: 'resumo_assinaturas', para, data: formatarData(hoje), modo, ...listas, painelUrl }, tx);
      return admins.length;
    },
    db,
  );
}
