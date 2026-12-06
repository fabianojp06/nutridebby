import { readFile } from 'node:fs/promises';
import { and, eq, isNull } from 'drizzle-orm';
import { iaTarefas, patients, storedFiles, tenants } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { resolverCaminho } from '@/modules/plataforma/armazenamento';
import { recordAudit } from '@/modules/plataforma/audit';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { buscarTenant } from '@/modules/plataforma/tenant-status';
import { avisarCredencialInvalida, avisarTetoGlobal } from '../alertas';
import { autorizacaoDaTarefa, motivoDoPaciente, type SituacaoAutorizacao } from '../autorizacao';
import { PRAZO_SUGESTAO_DIAS, USO_DA_TAREFA, type ModeloIA, type MotivoFalha } from '../constantes';
import { acertar, avisarSeChegou80Ia, reduzirReserva } from '../cota';
import { encerrarComFalha, RepetirIaError } from '../job-comum';
import type { DadosJobIA, DepsJobIA, FimDoJob } from '../leitura-job';
import { estadoIaComPaciente } from '../modo';
import { custoMaximoDoArquivo, custoMicroUsd } from '../precos';
import { prepararLaudo, PreparoError } from '../preparar-arquivo';
import { ErroProvedor, type ArquivoPreparado, type PedidoLeitura, type RespostaLeitura } from '../provedor';
import { IA_BIA_ADITIVO_VERSAO_MIN, versaoAtende } from '../textos-legais';
import { ESFORCO_BIA, INSTRUCAO_BIA, MAX_TOKENS_BIA, SISTEMA_BIA } from './instrucoes';
import { leituraBiaLiberada } from './liberacao';
import { PAGINAS_MAX_BIA } from '../precos';
import { SCHEMA_BIA, validarRespostaBia } from './resposta';

/**
 * Plano 21B (T5, RN-645, RN-664): o job `ia` da leitura do relatório da balança — o desenho de `leitura-job.ts` com o
 * relatório (`ia_tarefas.laudo_path`) no lugar do exame. Só o worker importa. Payload só ids; nada de conteúdo em log
 * (RN-662): o erro loga o código, o motivo técnico e o id da tarefa.
 *
 * Portão e gravação do resultado travam paciente → tenant → tarefa (RN-664) e conferem, além do que o exame confere:
 * a função liberada (`leituraBiaLiberada()`), o aditivo do consultório >= 1.3 e a autorização vigente PARA O USO NOVO
 * (`autorizacaoDaTarefa` + `USO_DA_TAREFA`: a 1.1 não o tem), o ponteiro igual ao lido no preparo e o tipo do arquivo
 * (`avaliacao_laudo`). Tarefa encerrada no meio (Remover, Salvar: `encerrarImportacao`) → `ignorada`, nada sai.
 */
const uso = USO_DA_TAREFA.leitura_bioimpedancia;

export async function processarLeituraBioimpedancia(d: DadosJobIA, deps: DepsJobIA): Promise<FimDoJob> {
  const agora = deps.agora ?? (() => new Date());
  const { db } = deps;
  const ctx: TenantContext = { tenantId: d.tenantId, role: 'worker' };
  const alertas = deps.alertas ?? { credencial: (a: Date) => avisarCredencialInvalida(db, a, deps.appUrl), teto: (a: Date) => avisarTetoGlobal(db, a, deps.appUrl) };
  const falhar = async (motivo: MotivoFalha, reserva: 'estornar' | 'manter' = 'estornar'): Promise<FimDoJob> => {
    await encerrarComFalha(db, ctx, d.tarefaId, motivo, reserva, agora());
    if (motivo === 'credencial_invalida') await alertas.credencial(agora()).catch(() => undefined);
    if (motivo === 'teto_plataforma') await alertas.teto(agora()).catch(() => undefined);
    return 'falhou';
  };

  // (1) pega a tarefa: "na_fila", ou "processando" sem envio (nova tentativa de antes do envio). Só a trava da tarefa.
  const lida = await withTenant(
    ctx,
    async (tx) => {
      const [t] = await tx.select().from(iaTarefas).where(eq(iaTarefas.id, d.tarefaId)).for('update');
      if (!t || t.tipo !== 'leitura_bioimpedancia' || (t.status !== 'na_fila' && t.status !== 'processando')) return null;
      if (t.enviadoEm) return { t, jaEnviada: true as const, paciente: null, situacao: null };
      await tx.update(iaTarefas).set({ status: 'processando', iniciadoEm: t.iniciadoEm ?? agora(), tentativas: t.tentativas + 1, updatedAt: agora() }).where(eq(iaTarefas.id, t.id));
      const [p] = await tx.select().from(patients).where(eq(patients.id, t.patientId));
      // RN-108 (D14): a autorização da tarefa — a criada antes da última retirada não vale, mesmo com o paciente autorizado de novo
      const situacao: SituacaoAutorizacao | null = p ? await autorizacaoDaTarefa(tx, t, deps.destino) : null;
      return { t, jaEnviada: false as const, paciente: p ?? null, situacao };
    },
    db,
  );
  if (!lida) return 'ignorada';
  if (lida.jaEnviada) return falhar('resultado_incerto', 'manter'); // D4: nunca reenviar o que pode ter sido processado
  const { t } = lida;
  const caminho = t.laudoPath;

  // (2) RN-100 de novo (conferência barata; o portão relê com travas), mais a função liberada e o aditivo >= 1.3
  const tenant = await buscarTenant(db, d.tenantId);
  if (!tenant || estadoIaComPaciente(tenant, deps) !== 'ativa' || !deps.destino) return falhar('ia_desligada');
  if (!leituraBiaLiberada() || !versaoAtende(tenant.iaAditivoVersao, IA_BIA_ADITIVO_VERSAO_MIN)) return falhar('ia_desligada');
  const motivoPaciente = lida.paciente && lida.situacao ? motivoDoPaciente(lida.paciente, lida.situacao, uso) : 'paciente_indisponivel';
  if (motivoPaciente) return falhar(motivoPaciente);
  if (!caminho) return falhar('exame_indisponivel');
  if (!deps.provedor) return falhar(deps.modo === 'anthropic' || deps.modo === 'bedrock-eu' ? 'credencial_invalida' : 'ia_desligada');
  if (!deps.provedor.aceita(t.modelo as ModeloIA, deps.geo)) {
    logger.warn({ tarefaId: t.id, tenantId: d.tenantId, modelo: t.modelo, provedor: deps.provedor.nome, geo: deps.geo }, 'provedor de IA do worker não atende o modelo da tarefa');
    return falhar('ia_desligada');
  }

  // (3) prepara o relatório (regra 9: lê pelo caminho da tarefa); nada sai se não der
  let arquivo: ArquivoPreparado;
  try {
    arquivo = await prepararLaudo(await readFile(resolverCaminho(deps.dataDir, caminho)), { limitePedidoBytes: deps.provedor.limitePedidoBytes, maxPaginas: PAGINAS_MAX_BIA });
  } catch (e) {
    if (e instanceof PreparoError) return falhar(e.motivo === 'laudo_longo' ? 'relatorio_longo' : e.motivo);
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return falhar('exame_indisponivel');
    throw e;
  }
  const pedido: PedidoLeitura = {
    modelo: t.modelo as ModeloIA, geo: deps.geo, finalidade: 'bioimpedancia', sistema: SISTEMA_BIA, instrucao: INSTRUCAO_BIA, arquivo,
    schema: SCHEMA_BIA, maxTokens: MAX_TOKENS_BIA, esforco: ESFORCO_BIA,
  };
  await deps.depoisDoPreparo?.();
  if (deps.abortado?.()) return 'ignorada';

  // (4) PORTÃO DO ENVIO (RN-645, RN-664): paciente FOR SHARE → tenant FOR SHARE → tarefa (UPDATE condicionado ao ponteiro lido).
  // Reconfere tudo; só então grava `enviado_em`, `saiu_em`, `destino`, reduz a reserva às páginas reais e audita a saída.
  const teto = custoMaximoDoArquivo(pedido.modelo, pedido.geo, arquivo, MAX_TOKENS_BIA);
  const portao = await withTenant(
    ctx,
    async (tx): Promise<MotivoFalha | 'ignorada' | null> => {
      const [p] = await tx.select().from(patients).where(eq(patients.id, t.patientId)).for('share');
      const [tn] = await tx.select().from(tenants).where(eq(tenants.id, d.tenantId)).for('share');
      if (!tn || estadoIaComPaciente(tn, deps) !== 'ativa' || !deps.destino) return 'ia_desligada';
      // PR 1, revisão item 1: função liberada, aditivo do consultório >= 1.3 e autorização para o uso novo, juntos
      if (!leituraBiaLiberada() || !versaoAtende(tn.iaAditivoVersao, IA_BIA_ADITIVO_VERSAO_MIN)) return 'ia_desligada';
      if (t.destino && t.destino !== deps.destino) return 'ia_desligada'; // D6 (RN-109)
      if (!p) return 'paciente_indisponivel';
      const doPaciente = motivoDoPaciente(p, await autorizacaoDaTarefa(tx, t, deps.destino), uso);
      if (doPaciente) return doPaciente;
      // o relatório ainda é o que a tarefa guarda? (tarefa encerrada no meio, ponteiro nulo ou diferente → nada sai)
      const [atual] = await tx.select({ status: iaTarefas.status, laudoPath: iaTarefas.laudoPath }).from(iaTarefas).where(eq(iaTarefas.id, t.id)).for('update');
      if (!atual || atual.status !== 'processando' || atual.laudoPath !== caminho) return 'ignorada';
      const [arq] = await tx.select({ tipo: storedFiles.tipo }).from(storedFiles).where(eq(storedFiles.caminho, caminho)).for('share');
      if (arq?.tipo !== 'avaliacao_laudo') return 'exame_indisponivel';
      const marcada = await tx
        .update(iaTarefas)
        .set({ enviadoEm: agora(), saiuEm: t.saiuEm ?? agora(), destino: t.destino ?? deps.destino, updatedAt: agora() })
        .where(and(eq(iaTarefas.id, t.id), eq(iaTarefas.status, 'processando'), isNull(iaTarefas.enviadoEm), eq(iaTarefas.laudoPath, caminho)))
        .returning({ id: iaTarefas.id });
      if (!marcada.length) return 'ignorada';
      await reduzirReserva(tx, t.id, teto, agora());
      await recordAudit(tx, { acao: 'exportar', entidade: 'ia', entidadeId: t.id, patientId: t.patientId });
      return null;
    },
    db,
  );
  if (portao === 'ignorada') return 'ignorada';
  if (portao) return falhar(portao);

  // (5) chama, uma vez (o SDK não repete: maxRetries 0)
  const inicio = Date.now();
  let r: RespostaLeitura;
  try {
    r = await deps.provedor.lerDocumento(pedido);
  } catch (e) {
    const tipo = e instanceof ErroProvedor ? e.tipo : 'incerto';
    logger.warn({ tarefaId: t.id, tenantId: d.tenantId, tipo, status: e instanceof ErroProvedor ? e.status : null, requestId: e instanceof ErroProvedor ? e.requestId : null }, 'provedor de IA recusou ou falhou');
    if (tipo === 'nao_enviado' || tipo === 'repetir') {
      await withTenant(ctx, (tx) => tx.update(iaTarefas).set({ enviadoEm: null, updatedAt: agora() }).where(and(eq(iaTarefas.id, t.id), eq(iaTarefas.status, 'processando'))), db);
      if (deps.ultimaTentativa) return falhar('provedor_indisponivel');
      throw new RepetirIaError(`provedor: ${tipo}`);
    }
    const motivo: Record<Exclude<typeof tipo, 'nao_enviado' | 'repetir'>, MotivoFalha> = {
      incerto: 'resultado_incerto', credencial: 'credencial_invalida', limite_de_gasto: 'teto_plataforma', grande_demais: 'arquivo_invalido', pedido_invalido: 'resposta_invalida',
    };
    return falhar(motivo[tipo], tipo === 'incerto' ? 'manter' : 'estornar');
  }

  // (6) valida e grava, com as MESMAS travas do portão (paciente → tenant → tarefa). Tarefa encerrada durante a chamada
  // (Remover, Salvar) → resultado descartado, nada gravado (o custo é acertado). Retirada da autorização, IA desativada ou
  // paciente bloqueado → não grava (RN-108, RN-100).
  const custo = custoMicroUsd(pedido.modelo, pedido.geo, r.uso);
  const fim = await withTenant(
    ctx,
    async (tx): Promise<{ status: 'pronta' | 'falhou'; motivo: MotivoFalha | null }> => {
      const [p] = await tx.select().from(patients).where(eq(patients.id, t.patientId)).for('share');
      const [tn] = await tx.select().from(tenants).where(eq(tenants.id, d.tenantId)).for('share');
      const [atual] = await tx.select({ status: iaTarefas.status, laudoPath: iaTarefas.laudoPath }).from(iaTarefas).where(eq(iaTarefas.id, t.id)).for('update');
      const doPaciente = p ? motivoDoPaciente(p, await autorizacaoDaTarefa(tx, t, deps.destino), uso) : 'paciente_indisponivel';
      let validada: ReturnType<typeof validarRespostaBia> | null = null;
      if (r.tipo === 'ok' && tn) {
        try {
          validada = validarRespostaBia(JSON.parse(r.texto), { hoje: hojeNoFuso(tn.fuso, agora()) });
        } catch {
          validada = { ok: false, motivo: 'resposta_invalida' };
        }
      }
      let motivo: MotivoFalha | null = null;
      if (atual?.status !== 'processando' || atual.laudoPath !== caminho) motivo = 'interrompida';
      else if (!tn || estadoIaComPaciente(tn, deps) !== 'ativa') motivo = 'ia_desligada';
      else if (doPaciente) motivo = doPaciente;
      else if (r.tipo === 'recusa') motivo = 'recusa';
      else if (r.tipo === 'cortada' || !validada) motivo = 'resposta_invalida';
      else if (!validada.ok) motivo = validada.motivo;
      const base = { custoMicroUsd: custo, concluidoEm: agora(), updatedAt: agora() };
      if (motivo === null && validada?.ok) {
        await tx.update(iaTarefas).set({ ...base, status: 'pronta', resultado: validada.resultado, expiraEm: new Date(agora().getTime() + PRAZO_SUGESTAO_DIAS * 86_400_000) }).where(eq(iaTarefas.id, t.id));
      } else if (atual?.status === 'processando') {
        await tx.update(iaTarefas).set({ ...base, status: 'falhou', erro: motivo, resultado: null }).where(eq(iaTarefas.id, t.id));
      }
      await acertar(tx, { tarefaId: t.id, custoMicroUsd: custo, uso: r.uso, recusaCategoria: r.tipo === 'recusa' ? r.categoria : null, requestId: r.requestId, agora: agora() });
      return motivo === null ? { status: 'pronta', motivo: null } : { status: 'falhou', motivo };
    },
    db,
  );
  // RN-662: nada do relatório no log (nem valores, nem equipamento, nem nome de arquivo)
  logger.info(
    { tarefaId: t.id, tenantId: d.tenantId, modelo: pedido.modelo, promptVersao: t.promptVersao, tokensEntrada: r.uso.entrada, tokensSaida: r.uso.saida, custoMicroUsd: custo, duracaoMs: Date.now() - inicio, status: fim.status, motivo: fim.motivo, requestId: r.requestId },
    'leitura do relatório da balança pela IA',
  );
  await avisarSeChegou80Ia(db, d.tenantId, agora(), deps.appUrl).catch((err: unknown) => logger.error({ tenantId: d.tenantId, err: err instanceof Error ? err.name : 'erro' }, 'falha no aviso de 80% da IA'));
  return fim.status;
}
