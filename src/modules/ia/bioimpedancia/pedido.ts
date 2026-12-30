import { and, eq, isNotNull } from 'drizzle-orm';
import { getDb, type Db, type Tx } from '@/db/client';
import { uniqueViolation } from '@/db/errors';
import { iaTarefas, storedFiles, type TenantRow } from '@/db/schema';
import { TenantContextError, withTenant, type TenantContext } from '@/db/tenant';
import { getBoss } from '@/jobs/boss';
import { getEnv } from '@/env';
import { logger } from '@/lib/logger';
import { carregarPacienteParaEscrita, idValido } from '@/modules/pacientes/base';
import { MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import { hojeNoFuso, idadeEm } from '@/modules/pacientes/datas';
import { apagarArquivo, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { exigirRecurso } from '@/modules/planos/recursos';
import { avisarTetoGlobal } from '../alertas';
import { autorizacaoDoPaciente, motivoDoPaciente } from '../autorizacao';
import { MSG_IA, USO_DA_TAREFA, type MotivoFalha } from '../constantes';
import { CotaIaError } from '../cota';
import { estadoIaComPaciente } from '../modo';
import { reservaDaLeituraBia } from '../precos';
import { criarTarefaDoAssistente, mensagemDoEstado, mensagemDoPaciente, PedidoIaError, usuariaDoPedido, type DepsPedido } from '@/modules/ia/tarefas';
import { IA_BIA_ADITIVO_VERSAO_MIN } from '../textos-legais';
import { PROMPT_VERSAO_BIOIMPEDANCIA } from './instrucoes';
import { encerrarImportacao, travarImportacao } from './conferencia';
import { leituraBiaLiberada } from './liberacao';

/**
 * Plano 21B (T6, RN-640 a RN-644, RN-653, RN-664): importar o relatório da balança, ler de novo e remover. Só a sessão
 * `nutri` (numa sessão de paciente, `staff_only` devolveria vazio em silêncio: aqui é erro). O miolo do pedido é o de
 * `criarTarefaDoAssistente` (tarefas.ts; m13): tenant travado → limites → reserva → INSERT → job.
 *
 * Pré-condições do pedido em DUAS ETAPAS da mesma transação (RN-642): o que depende do PACIENTE no `antesDaReserva`, com o
 * paciente travado; o que depende do CONSULTÓRIO (RN-100, aditivo >= 1.3, limites da RN-103) no `registrar`, com o tenant já
 * travado pela reserva de espaço. Ordem de travas única: paciente → tenant → tarefa (RN-664).
 */
export type DepsImportacao = DepsPedido & { dataDir?: string };
export type ArquivoImportado = { conteudo: Buffer; formato: 'pdf' | 'jpg' | 'png' };
/** RN-643: o relatório, depois da conversão, cabe nos 8 MB da avaliação (RN-347). */
export const RELATORIO_MAX_BYTES = 8 * 1024 * 1024;
const MAIORIDADE = 18;

function assertNutri(ctx: TenantContext, oQue: string): void {
  if (ctx.role !== 'nutri' || !ctx.actorUserId) throw new TenantContextError(`${oQue} é só da sessão da nutricionista`);
}

/** Etapa do PACIENTE (RN-642: 1, 4 e 5), com o paciente travado (FOR UPDATE). */
async function preCondicoesDoPaciente(tx: Tx, patientId: string, tenant: Pick<TenantRow, 'fuso'>, ia: DepsPedido['ia'], agora: Date) {
  const p = await carregarPacienteParaEscrita(tx, patientId); // bloqueado/anonimizado → PacienteBloqueadoError
  if (!leituraBiaLiberada()) throw new PedidoIaError(MSG_IA.indisponivel);
  if (!p.dataNascimento || idadeEm(p.dataNascimento, hojeNoFuso(tenant.fuso, agora)) < MAIORIDADE) throw new PedidoIaError(MSG_LEITURA_BIA.menorDeIdade);
  const situacao = await autorizacaoDoPaciente(tx, p.id, ia.destino);
  const motivo = motivoDoPaciente(p, situacao, USO_DA_TAREFA.leitura_bioimpedancia);
  if (motivo) {
    // autorização 1.1 vigente (sem o uso novo): o texto próprio, que manda pedir a atual
    throw new PedidoIaError(motivo === 'sem_autorizacao' && situacao.tipo === 'vigente' ? MSG_LEITURA_BIA.semUsoBia : mensagemDoPaciente(motivo, situacao));
  }
  return p;
}

async function trataErroDoPedido(e: unknown, deps: DepsPedido, db: Db, agora: Date): Promise<never> {
  if (uniqueViolation(e) === 'ia_tarefas_um_relatorio_pendente_idx') throw new PedidoIaError(MSG_LEITURA_BIA.jaPendente);
  if (uniqueViolation(e) === 'ia_tarefas_em_andamento_sem_exame_idx') throw new PedidoIaError(MSG_IA.emAndamento);
  if (e instanceof CotaIaError) {
    if (e.motivo === 'teto_plataforma') {
      const avisar = deps.avisarTeto ?? ((a: Date) => avisarTetoGlobal(db, a, getEnv().APP_URL));
      await avisar(agora).catch((err: unknown) => logger.error({ err: err instanceof Error ? err.name : 'erro' }, 'falha ao avisar os admins do teto da IA'));
    }
    throw new PedidoIaError(e.motivo === 'cota' ? MSG_IA.cotaAcabou : MSG_IA.indisponivel);
  }
  throw e;
}

/**
 * US-640 "Enviar e ler com IA": grava o relatório (já convertido pela rota, I-2) como `avaliacao_laudo` do paciente e cria a
 * tarefa que o guarda (`laudo_path`), com a reserva e o job, tudo na transação de `salvarArquivo`. Falhou uma pré-condição →
 * nada é gravado (nem a linha, nem a tarefa, nem a reserva, nem "Pediu leitura…"; o arquivo ainda está no `.tmp`).
 */
export async function importarRelatorio(
  ctx: TenantContext,
  tenant: TenantRow,
  patientId: string,
  arquivo: ArquivoImportado,
  deps: DepsImportacao,
): Promise<{ tarefaId: string }> {
  assertNutri(ctx, 'importar o relatório da balança');
  const db = deps.db ?? getDb();
  const agora = deps.agora ?? new Date();
  if (!idValido(patientId)) throw new PedidoIaError(MSG_IA.indisponivel);
  if (!['pdf', 'jpg', 'png'].includes(arquivo.formato)) throw new PedidoIaError(MSG_LEITURA_BIA.tipoInvalido);
  if (arquivo.conteudo.length > RELATORIO_MAX_BYTES) throw new PedidoIaError(MSG_LEITURA_BIA.grandeDemais);
  // atalho barato; a decisão vale sob as travas, abaixo
  exigirRecurso(tenant, 'ia_leitura_laudos'); // Planos e Cobrança (E1-03): atalho barato; a decisão vale sob a trava (criarTarefaDoAssistente)
  if (!leituraBiaLiberada()) throw new PedidoIaError(MSG_IA.indisponivel);
  const estado = estadoIaComPaciente(tenant, deps.ia);
  if (estado !== 'ativa') throw new PedidoIaError(mensagemDoEstado(estado));
  const boss = deps.boss ?? (await getBoss());
  const modelo = deps.ia.modelo;
  let tarefaId = '';
  try {
    await salvarArquivo(
      ctx,
      {
        tipo: 'avaliacao_laudo',
        conteudo: arquivo.conteudo,
        permitidos: ['pdf', 'jpg', 'png'],
        patientId,
        antesDaReserva: async (tx) => {
          const p = await preCondicoesDoPaciente(tx, patientId, tenant, deps.ia, agora);
          // (7) nenhum relatório pendente do paciente (o índice único é a rede)
          const [pendente] = await tx.select({ id: iaTarefas.id }).from(iaTarefas).where(and(eq(iaTarefas.patientId, p.id), isNotNull(iaTarefas.laudoPath)));
          if (pendente) throw new PedidoIaError(MSG_LEITURA_BIA.jaPendente);
        },
        registrar: async (tx, salvo) => {
          // o tenant já está travado pela reserva de espaço; (2) RN-100, (3) aditivo e (6) limites são decididos aqui, na linha travada
          tarefaId = await criarTarefaDoAssistente(
            tx,
            ctx,
            patientId,
            {
              tipo: 'leitura_bioimpedancia',
              parametros: null,
              carimbo: null,
              microUsd: reservaDaLeituraBia(modelo, deps.ia.geo, arquivo.formato === 'pdf' ? 'pdf' : 'imagem'),
              promptVersao: PROMPT_VERSAO_BIOIMPEDANCIA,
              leitura: { modelo, laudoPath: salvo.caminho, aditivoMin: IA_BIA_ADITIVO_VERSAO_MIN },
            },
            { ia: deps.ia, boss, usuaria: usuariaDoPedido(ctx, tenant, patientId, deps.ia), agora },
          );
        },
      },
      { db, dataDir: deps.dataDir },
    );
  } catch (e) {
    return trataErroDoPedido(e, deps, db, agora);
  }
  return { tarefaId };
}

const REPETIVEIS: readonly MotivoFalha[] = ['provedor_indisponivel', 'resultado_incerto', 'interrompida'];

/**
 * RN-653 "Tentar de novo" e "Ler de novo com IA" (I-5): só com a tarefa em `falhou` por um motivo repetível, ou `descartada` ou
 * `expirada`, sempre com o ponteiro. Reaproveita as duas etapas do pedido, menos a 7 (o próprio relatório ocupa a vaga):
 * paciente → tenant → tarefa antiga (anula o ponteiro) → reserva → INSERT da nova com o mesmo caminho, na mesma transação.
 * Pré-condição que falha → recusa sem mudar nada. `novaCota`: a antiga tinha `saiu_em` (já foi cobrada).
 */
export async function lerDeNovo(ctx: TenantContext, tenant: TenantRow, patientId: string, tarefaId: string, deps: DepsPedido): Promise<{ tarefaId: string; novaCota: boolean }> {
  assertNutri(ctx, 'ler de novo o relatório da balança');
  const db = deps.db ?? getDb();
  const agora = deps.agora ?? new Date();
  if (!idValido(patientId) || !idValido(tarefaId)) throw new PedidoIaError(MSG_LEITURA_BIA.relatorioIndisponivelPainel);
  exigirRecurso(tenant, 'ia_leitura_laudos'); // Planos e Cobrança (E1-03): atalho barato; a decisão vale sob a trava (criarTarefaDoAssistente)
  if (!leituraBiaLiberada()) throw new PedidoIaError(MSG_IA.indisponivel);
  const estado = estadoIaComPaciente(tenant, deps.ia);
  if (estado !== 'ativa') throw new PedidoIaError(mensagemDoEstado(estado));
  const boss = deps.boss ?? (await getBoss());
  try {
    return await withTenant(
      ctx,
      async (tx) => {
        // 1) o paciente (travado): as pré-condições dele. Todo caminho que mexe no ponteiro trava o paciente antes, então o
        // ponteiro lido aqui não muda até o fim da transação.
        await preCondicoesDoPaciente(tx, patientId, tenant, deps.ia, agora);
        const [antiga] = await tx
          .select({ caminho: iaTarefas.laudoPath, mime: storedFiles.mime })
          .from(iaTarefas)
          .leftJoin(storedFiles, eq(storedFiles.caminho, iaTarefas.laudoPath))
          .where(and(eq(iaTarefas.id, tarefaId), eq(iaTarefas.patientId, patientId), eq(iaTarefas.tipo, 'leitura_bioimpedancia')));
        if (!antiga?.caminho) throw new PedidoIaError(MSG_LEITURA_BIA.relatorioIndisponivelPainel);
        const caminho = antiga.caminho;
        let novaCota = false;
        // 2) o tenant (no helper) → limites → 3) a tarefa antiga (`antesDaReserva`) → reserva → INSERT da nova com o mesmo caminho
        const nova = await criarTarefaDoAssistente(
          tx,
          ctx,
          patientId,
          {
            tipo: 'leitura_bioimpedancia',
            parametros: null,
            carimbo: null,
            microUsd: reservaDaLeituraBia(deps.ia.modelo, deps.ia.geo, antiga.mime === 'application/pdf' ? 'pdf' : 'imagem'),
            promptVersao: PROMPT_VERSAO_BIOIMPEDANCIA,
            leitura: { modelo: deps.ia.modelo, laudoPath: caminho, aditivoMin: IA_BIA_ADITIVO_VERSAO_MIN },
            antesDaReserva: async () => {
              const t = await travarImportacao(tx, { tenantId: ctx.tenantId, patientId, tarefaId });
              if (!t || t.laudoPath !== caminho) throw new PedidoIaError(MSG_LEITURA_BIA.relatorioIndisponivelPainel);
              if (t.status === 'na_fila' || t.status === 'processando') throw new PedidoIaError(MSG_IA.emAndamento);
              if (t.status === 'pronta') throw new PedidoIaError(MSG_IA.jaTemSugestao);
              const repetivel = t.status === 'descartada' || t.status === 'expirada' || (t.status === 'falhou' && REPETIVEIS.includes(t.erro as MotivoFalha));
              if (!repetivel) throw new PedidoIaError(MSG_LEITURA_BIA.relatorioIndisponivelPainel);
              novaCota = t.saiuEm !== null;
              // o ponteiro passa para a tarefa nova (UNIQUE e índice do pendente): anula na antiga antes do INSERT
              await tx.update(iaTarefas).set({ laudoPath: null, updatedAt: agora }).where(eq(iaTarefas.id, t.id));
            },
          },
          { ia: deps.ia, boss, usuaria: usuariaDoPedido(ctx, tenant, patientId, deps.ia), agora },
        );
        return { tarefaId: nova, novaCota };
      },
      db,
    );
  } catch (e) {
    return trataErroDoPedido(e, deps, db, agora);
  }
}

/**
 * RN-653 "Remover o relatório": `apagarArquivo` com o `naMesmaTransacao` que trava paciente → tenant → tarefa (RN-664), confere
 * o ponteiro e chama `encerrarImportacao`. Devolve `false` (nada apagado) se o ponteiro já mudou ou a tarefa não é do paciente.
 */
export async function removerRelatorio(ctx: TenantContext, patientId: string, tarefaId: string, deps: { db?: Db; dataDir?: string; agora?: Date } = {}): Promise<boolean> {
  assertNutri(ctx, 'remover o relatório da balança');
  if (!idValido(patientId) || !idValido(tarefaId)) return false;
  const db = deps.db ?? getDb();
  const agora = deps.agora ?? new Date();
  const [lida] = await withTenant(ctx, (tx) => tx.select({ caminho: iaTarefas.laudoPath }).from(iaTarefas).where(and(eq(iaTarefas.id, tarefaId), eq(iaTarefas.patientId, patientId), eq(iaTarefas.tipo, 'leitura_bioimpedancia'))), db);
  const caminho = lida?.caminho;
  if (!caminho) return false;
  return apagarArquivo(ctx, { caminho }, {
    db,
    dataDir: deps.dataDir,
    naMesmaTransacao: async (tx) => {
      await carregarPacienteParaEscrita(tx, patientId);
      const t = await travarImportacao(tx, { tenantId: ctx.tenantId, patientId, tarefaId });
      if (!t || t.laudoPath !== caminho) return false; // o ponteiro mudou (salvo, lido de novo, solto por outra aba)
      await encerrarImportacao(tx, t, { agora, por: ctx.actorUserId ?? null });
      return true;
    },
  });
}
