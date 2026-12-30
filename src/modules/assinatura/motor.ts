/**
 * Planos e Cobrança, Entrega 2 (E2-02; spec §12.3–12.4 e §12.13): a varredura diária da assinatura, às 08:00 de Brasília.
 *
 * - Adormecida enquanto a admin não liga a cobrança (`cobranca_config.ligada_em` nulo).
 * - Idempotente (Review Focus 2): cada aviso sai uma vez (`assinatura_avisos`, chave única por tipo e ciclo, com
 *   `on conflict do nothing returning`) e a máquina nunca avança dois estados no mesmo dia (`proximoPasso`). A nova
 *   tentativa do pg-boss, ou uma segunda execução no mesmo dia, não repete nada.
 * - Uma transação por conta (`withTenant` worker): o erro de uma conta não desfaz as outras; ela vai a `falhas`, ganha a
 *   linha `falhou` em `assinatura_historico` numa transação nova, e o log leva só o nome do erro (RNF-11).
 * - O e-mail sai pela mesma transação do registro do aviso: só existe se o aviso existir.
 * - E3-04 (Task 6): a renovação cancelada leva a ativa vencida direto a `so_exportar`; o boleto emitido e no prazo
 *   (`compensacaoDoBoleto`, vencimento + 3 dias úteis) segura a saída de `teste`/`em_atraso`; e a ida a `so_exportar` ou
 *   `encerrada` de conta com assinatura do cartão no Asaas enfileira `asaas-assinatura-cancelar` na transação da conta,
 *   salvo quando o mensal no cartão pedido pela tela ainda segura a assinatura (`pedidoSeguraAAssinatura`, revisão final).
 *
 * Regra 1 do CLAUDE.md: lê `tenants` (fora da RLS) para listar as contas e lê os e-mails das nutricionistas pela
 * `emailsDaNutri` (`src/modules/agenda/aviso-nutri.ts`); a lista do CLAUDE.md ganha os dois usos na Task 10.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { fromDrizzle } from 'pg-boss';
import type { Db, Tx } from '@/db/client';
import { assinaturaAvisos, assinaturaHistorico, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { enqueueEmail } from '@/email/queue';
import type { EmailMessage } from '@/email/types';
import { getWorkerEnv } from '@/env';
import { getBoss } from '@/jobs/boss';
import { logger, nomeDoErro } from '@/lib/logger';
import { urlDoApp } from '@/lib/url-do-app';
import { emailsDaNutri } from '@/modules/agenda/aviso-nutri';
import type { JobDaCobranca } from '@/modules/cobranca/aplicar';
import { configDoAsaas, type AmbienteAsaas } from '@/modules/cobranca/asaas/config';
import { compensacaoDoBoleto, pedidoSeguraAAssinatura } from '@/modules/cobranca/compensacao';
import { formatarData, hojeNoFuso } from '@/modules/pacientes/datas';
import type { EstadoAssinatura } from '@/modules/planos/catalogo';
import { lerConfigDaCobranca } from '@/modules/plataforma/cobranca';
import { emailsDosAdmins } from '@/modules/plataforma/monitoramento';
import { EXPORTACAO_COMPLETA_PATH } from './acesso';
import { inventarioDoConsultorio } from './inventario';
import {
  avisoDeEntrada,
  bloqueioLiberado,
  FUSO_DA_COBRANCA,
  proximoPasso,
  referenciaDoAviso,
  ultimoDiaDoEstado,
  type SituacaoDoCiclo,
  type TipoDeAviso,
} from './maquina';

/** Os estados que o motor olha. `isenta` e `pausada` ficam de fora (spec §12.9); a conta suspensa também (Decisão 7). */
const ESTADOS_DO_MOTOR: readonly EstadoAssinatura[] = ['teste', 'ativa', 'em_atraso', 'so_exportar', 'encerrada'];

export type ResultadoDoMotor = {
  mudaram: { tenantId: string; nome: string; de: EstadoAssinatura; para: EstadoAssinatura }[];
  seguradas: { tenantId: string; nome: string; para: EstadoAssinatura }[];
  avisos: number;
  aguardandoEliminacao: { tenantId: string; nome: string }[];
  falhas: { tenantId: string; nome: string }[];
  modo: 'so_avisa' | 'bloqueio';
};

type Enfileirar = (msg: EmailMessage, tx: Tx) => Promise<unknown>;
type EnfileirarJob = (job: Extract<JobDaCobranca, { fila: 'asaas-assinatura-cancelar' }>, tx: Tx) => Promise<unknown>;

/**
 * E3-04 (Task 6): as dependências do motor. `ambiente` = o do Asaas do worker (a compensação do boleto só lê as cobranças
 * dele; `null` = sem Asaas, nada é compensado); sem o campo, o do `ASAAS_*` do worker. `enfileirarJob` = o job na transação
 * da conta (padrão: `boss.send` com `fromDrizzle(tx)`).
 */
export type DepsDoMotor = { enfileirar?: Enfileirar; appUrl?: string; ambiente?: AmbienteAsaas | null; enfileirarJob?: EnfileirarJob };

/**
 * Decisão 11 b: o worker só muda a assinatura em `tenants` com este marcador local à transação (gatilho
 * `tenants_assinatura_da_admin`, 0172). Só o motor liga (guarda em motor.test.ts): a ligação da cobrança, o aceite do
 * convite, a pausa, a retomada e a reativação rodam no contexto vazio, que o gatilho já aceita.
 */
export async function ligarMarcadorDoMotor(tx: Tx): Promise<void> {
  await tx.execute(sql`select set_config('app.assinatura_motor', 'on', true)`);
}

/** O último dia do estado (dd/mm/aaaa), para o "{ate}" do aviso (`ultimoDiaDoEstado`); na conta encerrada, o próprio dia. */
function prazoDoEstado(s: SituacaoDoCiclo, hoje: string): string {
  return formatarData(ultimoDiaDoEstado(s) ?? hoje);
}

/**
 * A página do botão do aviso: Plano e cobrança (teste, atraso) ou a exportação (só exportar). Na conta encerrada, nenhuma
 * (E2-09, revisão): o acesso está fechado (a sessão vai a /indisponivel e o login é recusado), e o e-mail vai sem botão.
 */
const caminhoDoAviso = (estado: EstadoAssinatura): string | null =>
  estado === 'encerrada' ? null : estado === 'so_exportar' ? EXPORTACAO_COMPLETA_PATH : '/painel/configuracoes/plano';

type Conta = { id: string; nome: string };

type DaConta = {
  mudou: { de: EstadoAssinatura; para: EstadoAssinatura } | null;
  segurada: EstadoAssinatura | null;
  avisos: number;
  encerrada: boolean;
};

export async function rodarMotor(db: Db, agora: Date, deps: DepsDoMotor = {}): Promise<ResultadoDoMotor> {
  const config = await lerConfigDaCobranca(db);
  const modo = bloqueioLiberado(config, agora) ? 'bloqueio' : 'so_avisa';
  const r: ResultadoDoMotor = { mudaram: [], seguradas: [], avisos: 0, aguardandoEliminacao: [], falhas: [], modo };
  if (!config.ligadaEm) return r;

  const hoje = hojeNoFuso(FUSO_DA_COBRANCA, agora);
  const ambiente = deps.ambiente !== undefined ? deps.ambiente : (configDoAsaas(getWorkerEnv())?.ambiente ?? null);
  const contas: Conta[] = await db
    .select({ id: tenants.id, nome: tenants.nomeExibicao })
    .from(tenants)
    .where(and(eq(tenants.status, 'ativa'), isNull(tenants.dadosEliminadosEm), inArray(tenants.assinaturaEstado, [...ESTADOS_DO_MOTOR])))
    .orderBy(tenants.id);

  for (const conta of contas) {
    try {
      const d = await processarConta(db, conta, { agora, hoje, liberado: modo === 'bloqueio', ambiente, deps });
      if (!d) continue;
      if (d.mudou) r.mudaram.push({ tenantId: conta.id, nome: conta.nome, ...d.mudou });
      if (d.segurada) r.seguradas.push({ tenantId: conta.id, nome: conta.nome, para: d.segurada });
      if (d.encerrada) r.aguardandoEliminacao.push({ tenantId: conta.id, nome: conta.nome });
      r.avisos += d.avisos;
    } catch (err) {
      logger.warn({ tenantId: conta.id, erro: nomeDoErro(err) }, 'motor da assinatura: a conta falhou; tenta de novo amanhã');
      r.falhas.push({ tenantId: conta.id, nome: conta.nome });
      await registrarFalha(db, conta.id, hoje);
    }
  }
  return r;
}

async function processarConta(
  db: Db,
  conta: Conta,
  o: { agora: Date; hoje: string; liberado: boolean; ambiente: AmbienteAsaas | null; deps: DepsDoMotor },
): Promise<DaConta | null> {
  const { agora, hoje } = o;
  return withTenant(
    { tenantId: conta.id, role: 'worker' },
    async (tx) => {
      // FOR NO KEY UPDATE (molde de src/modules/ia/ativacao.ts): trava contra a admin mudando a assinatura ao mesmo tempo,
      // sem travar as gravações com chave estrangeira para o tenant
      const [t] = await tx
        .select({
          status: tenants.status,
          estado: tenants.assinaturaEstado,
          estadoEm: tenants.assinaturaEstadoEm,
          periodoFim: tenants.assinaturaPeriodoFim,
          cicloRef: tenants.assinaturaCicloRef,
          eliminados: tenants.dadosEliminadosEm,
          // E3 (Task 4): o estorno do período cancela a renovação; no fim do período a conta vai direto a so_exportar
          renovacaoCanceladaEm: tenants.assinaturaRenovacaoCanceladaEm,
          // E3-04 (rev. 2): a assinatura do cartão no Asaas, apagada na ida a so_exportar ou encerrada
          asaasAssinaturaId: tenants.asaasAssinaturaId,
        })
        .from(tenants)
        .where(eq(tenants.id, conta.id))
        .for('no key update');
      // a admin pode ter suspendido, isentado ou pausado a conta entre a lista e a trava
      if (!t || t.status !== 'ativa' || t.eliminados || !ESTADOS_DO_MOTOR.includes(t.estado as EstadoAssinatura)) return null;
      await ligarMarcadorDoMotor(tx);

      // E3-04: a renovação cancelada (Task 4, Ruling 2: lida desde o estorno) e o boleto ainda na compensação (§12.5)
      const renovacaoCancelada = t.renovacaoCanceladaEm !== null;
      const compensacaoAte = o.ambiente ? await compensacaoDoBoleto(tx, o.ambiente, t.cicloRef) : null;
      const regras = { bloqueioLiberado: o.liberado, compensacaoAte };
      const s: SituacaoDoCiclo = { estado: t.estado as EstadoAssinatura, estadoEm: t.estadoEm, periodoFim: t.periodoFim, cicloRef: t.cicloRef, renovacaoCancelada };
      const passo = proximoPasso(s, hoje, regras, await registrados(tx, conta.id, referenciaDoAviso(s)));
      const envios: { aviso: TipoDeAviso; situacao: SituacaoDoCiclo }[] = [];
      const d: DaConta = { mudou: null, segurada: null, avisos: 0, encerrada: s.estado === 'encerrada' };

      if (!passo.para) {
        if (passo.seguradaPeloModo) {
          d.segurada = passo.seguradaPeloModo;
          await historico(tx, conta.id, hoje, 'segurada', s.estado, passo.seguradaPeloModo);
        }
        if (await registrar(tx, conta.id, referenciaDoAviso(s), passo.aviso, passo.pulados)) envios.push({ aviso: passo.aviso!, situacao: s });
      } else {
        const para = passo.para;
        // Na transição, o aviso que ainda era devido no estado velho perdeu o sentido ("último dia do teste" já no só
        // exportar): fica registrado como pulado, e sai o aviso de entrada do estado novo
        await registrar(tx, conta.id, referenciaDoAviso(s), null, [...passo.pulados, ...(passo.aviso ? [passo.aviso] : [])]);
        // No atraso, os prazos e a referência dos avisos contam do vencimento (Decisão 2, exceção); nos outros, de hoje
        const cicloRef = para === 'em_atraso' && s.periodoFim ? s.periodoFim : hoje;
        await tx.update(tenants).set({ assinaturaEstado: para, assinaturaEstadoEm: agora, assinaturaCicloRef: cicloRef, updatedAt: agora }).where(eq(tenants.id, conta.id));
        await historico(tx, conta.id, hoje, 'mudou', s.estado, para);
        d.mudou = { de: s.estado, para };
        d.encerrada = para === 'encerrada';
        // Task 8 (E2-07): na entrada em `encerrada`, o inventário e o pedido aos admins, nesta transação (nada é apagado)
        if (para === 'encerrada') await pedirEliminacao(tx, conta, agora, o.deps);
        // (rev. 2, Decisão 27) fora do uso, o cartão não é mais cobrado: a assinatura do Asaas é apagada depois do commit.
        // (Revisão final, crítico 1) Salvo a do mensal no cartão que a tela acabou de pedir (o fim do teste no dia seguinte
        // ao pedido): o mesmo critério da conciliação, que a apaga quando o pedido não segura mais.
        const assinaturaId = t.asaasAssinaturaId;
        const foraDoUso = (para === 'so_exportar' || para === 'encerrada') && assinaturaId !== null;
        const pedidoSegura = foraDoUso && o.ambiente ? await pedidoSeguraAAssinatura(tx, o.ambiente, { assinaturaId, hoje, desde: t.renovacaoCanceladaEm }) : false;
        if (foraDoUso && assinaturaId && !pedidoSegura) {
          const enfileirarJob: EnfileirarJob =
            o.deps.enfileirarJob ??
            (async (j, tx2) => {
              const id = await (await getBoss()).send(j.fila, j.dados, { db: fromDrizzle(tx2, sql) });
              if (!id) throw new Error(`A fila ${j.fila} recusou o job`);
            });
          await enfileirarJob({ fila: 'asaas-assinatura-cancelar', dados: { tenantId: conta.id, assinaturaId } }, tx);
        }

        const s2: SituacaoDoCiclo = { estado: para, estadoEm: agora, periodoFim: s.periodoFim, cicloRef, renovacaoCancelada };
        const ref2 = referenciaDoAviso(s2);
        const entrada = avisoDeEntrada(para);
        if (entrada && (await registrar(tx, conta.id, ref2, entrada, []))) envios.push({ aviso: entrada, situacao: s2 });
        // O `para` sai nulo (regra do mesmo dia), mas o aviso devido no estado novo sai hoje (o atraso_1 no dia seguinte ao vencimento)
        const passo2 = proximoPasso(s2, hoje, regras, await registrados(tx, conta.id, ref2));
        if (await registrar(tx, conta.id, ref2, passo2.aviso, passo2.pulados)) envios.push({ aviso: passo2.aviso!, situacao: s2 });
      }

      if (envios.length) {
        const appUrl = o.deps.appUrl ?? getWorkerEnv().APP_URL;
        const enfileirar: Enfileirar = o.deps.enfileirar ?? ((msg, tx2) => enqueueEmail(msg, { tx: tx2, tenantId: conta.id }));
        const para = await emailsDaNutri(tx, conta.id);
        for (const e of envios) {
          const ate = prazoDoEstado(e.situacao, hoje);
          const caminho = caminhoDoAviso(e.situacao.estado);
          const link = caminho ? { link: urlDoApp(appUrl, caminho) } : {};
          for (const email of para) await enfileirar({ tipo: 'assinatura_aviso', para: email, aviso: e.aviso, consultorio: conta.nome, ate, ...link }, tx);
        }
        d.avisos = envios.length;
      }
      return d;
    },
    db,
  );
}

/**
 * E2-07 (Decisão 9): grava o inventário (só contagens) e manda o `eliminacao_pendente` a cada admin, na transação da
 * entrada em `encerrada` (Global Constraints: `emailsDosAdmins(tx)`, nunca `avisarAdmins`). Uma vez por conta: a marca
 * `eliminacao_avisada_em` só é gravada se ainda estava nula. O e-mail aos admins não leva o `tenantId` (como os alertas de
 * `avisarAdmins`): é da plataforma, não do consultório. Nenhuma linha é apagada aqui nem em lugar nenhum desta entrega.
 */
async function pedirEliminacao(tx: Tx, conta: Conta, agora: Date, deps: DepsDoMotor): Promise<void> {
  const inventario = await inventarioDoConsultorio(tx);
  const marcada = await tx
    .update(tenants)
    .set({ eliminacaoAvisadaEm: agora, eliminacaoInventario: inventario })
    .where(and(eq(tenants.id, conta.id), isNull(tenants.eliminacaoAvisadaEm)))
    .returning({ id: tenants.id });
  if (!marcada.length) return;
  const enfileirar: Enfileirar = deps.enfileirar ?? ((msg, tx2) => enqueueEmail(msg, { tx: tx2 }));
  const link = urlDoApp(deps.appUrl ?? getWorkerEnv().APP_URL, `/admin/contas/${conta.id}`);
  for (const email of await emailsDosAdmins(tx)) await enfileirar({ tipo: 'eliminacao_pendente', para: email, consultorio: conta.nome, inventario, link }, tx);
}

/** Os avisos já tratados (enviados ou pulados) do ciclo. */
async function registrados(tx: Tx, tenantId: string, referencia: string): Promise<Set<TipoDeAviso>> {
  const linhas = await tx
    .select({ tipo: assinaturaAvisos.tipo })
    .from(assinaturaAvisos)
    .where(and(eq(assinaturaAvisos.tenantId, tenantId), eq(assinaturaAvisos.referencia, referencia)));
  return new Set(linhas.map((l) => l.tipo as TipoDeAviso));
}

/**
 * Registra os pulados e o aviso a enviar; devolve se o aviso foi de fato inserido agora (só então o e-mail sai). A chave
 * única (tenant, tipo, referência) com `on conflict do nothing` é a idempotência contra uma execução concorrente.
 */
async function registrar(tx: Tx, tenantId: string, referencia: string, aviso: TipoDeAviso | null, pulados: readonly TipoDeAviso[]): Promise<boolean> {
  if (pulados.length)
    await tx
      .insert(assinaturaAvisos)
      .values(pulados.map((tipo) => ({ tenantId, tipo, referencia, situacao: 'pulado' })))
      .onConflictDoNothing();
  if (!aviso) return false;
  const novo = await tx.insert(assinaturaAvisos).values({ tenantId, tipo: aviso, referencia, situacao: 'enviado' }).onConflictDoNothing().returning({ id: assinaturaAvisos.id });
  return novo.length > 0;
}

async function historico(tx: Tx, tenantId: string, dia: string, tipo: 'mudou' | 'segurada', de: EstadoAssinatura, para: EstadoAssinatura): Promise<void> {
  await tx.insert(assinaturaHistorico).values({ tenantId, dia, tipo, de, para }).onConflictDoNothing();
}

/** A linha `falhou` do dia, numa transação nova (a da conta voltou atrás). Se nem ela grava, fica só o log. */
async function registrarFalha(db: Db, tenantId: string, dia: string): Promise<void> {
  try {
    await withTenant(
      { tenantId, role: 'worker' },
      async (tx) => {
        const [t] = await tx.select({ estado: tenants.assinaturaEstado }).from(tenants).where(eq(tenants.id, tenantId));
        await tx.insert(assinaturaHistorico).values({ tenantId, dia, tipo: 'falhou', de: t?.estado ?? null, para: null }).onConflictDoNothing();
      },
      db,
    );
  } catch (err) {
    logger.warn({ tenantId, erro: nomeDoErro(err) }, 'motor da assinatura: a falha da conta não foi registrada');
  }
}
