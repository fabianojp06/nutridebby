'use server';

import { revalidatePath } from 'next/cache';
import { notFound, redirect } from 'next/navigation';
import { getEnv } from '@/env';
import { requireNutri } from '@/lib/tenant-session';
import { abrirLeituraBia, descartarLeituraBia, relatorioPendente, type LeituraBiaAberta, type RelatorioPendente } from '@/modules/ia/bioimpedancia/conferencia';
import { lerDeNovo, removerRelatorio } from '@/modules/ia/bioimpedancia/pedido';
import { configIA } from '@/modules/ia/modo';
import { PedidoIaError } from '@/modules/ia/tarefas';
import { MSG_LEITURA_BIA } from '@/modules/pacientes/antropometria-constantes';
import {
  AntropometriaError,
  AvaliacaoNaoEncontradaError,
  editarAntropometria,
  entradaDoFormulario,
  excluirAntropometria,
  registrarAntropometria,
} from '@/modules/pacientes/antropometria';
import { MSG_CADASTRO_INCOMPLETO, PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';

export type AntropometriaState = {
  erros?: Record<string, string>;
  valores?: Record<string, string>;
  aviso?: string | null;
  /** RN-335, RN-356: a soma das massas e a população da fórmula (não bloqueiam). */
  avisos?: string[];
  ok?: boolean;
  /** Muda a cada resposta: o formulário se remonta com os valores de volta (erro) ou vazio (sucesso). */
  envio?: number;
};

const textos = (f: FormData) => Object.fromEntries([...f.entries()].filter((e): e is [string, string] => typeof e[1] === 'string'));
const lista = (patientId: string) => `/painel/pacientes/${patientId}/antropometria`;

export async function registrarAntropometriaAction(patientId: string, _prev: AntropometriaState, formData: FormData): Promise<AntropometriaState> {
  const { ctx, tenant } = await requireNutri(lista(patientId));
  const valores = textos(formData);
  try {
    const r = await registrarAntropometria(ctx, tenant, patientId, entradaDoFormulario(valores));
    revalidatePath(`/painel/pacientes/${patientId}`, 'layout');
    return { ok: true, aviso: r.aviso, avisos: r.avisos, envio: Date.now() };
  } catch (e) {
    if (e instanceof AntropometriaError) return { erros: e.erros, valores, envio: Date.now() };
    if (e instanceof PacienteBloqueadoError) return { erros: { geral: e.message }, valores, envio: Date.now() };
    if (e instanceof PacienteNaoEncontradoError) notFound();
    throw e;
  }
}

/**
 * US-337, RN-342: grava a versão e a alteração; o sucesso redireciona ao detalhe com `?ok=alterada` (e `recalculado` com a
 * versão das fórmulas, quando o %G foi recalculado com outra), onde um `role="status"` sempre montado dá a mensagem.
 */
export async function editarAntropometriaAction(patientId: string, avaliacaoId: string, _prev: AntropometriaState, formData: FormData): Promise<AntropometriaState> {
  const { ctx, tenant } = await requireNutri(`${lista(patientId)}/${avaliacaoId}/editar`);
  const valores = textos(formData);
  let recalculado: number | null;
  let incompleto = false;
  try {
    const r = await editarAntropometria(ctx, tenant, patientId, avaliacaoId, { ...entradaDoFormulario(valores), justificativa: valores.justificativa, updatedAt: valores.updatedAt });
    recalculado = r.recalculadoComVersao;
    incompleto = r.avisos.includes(MSG_CADASTRO_INCOMPLETO);
  } catch (e) {
    if (e instanceof AntropometriaError) return { erros: e.erros, valores, envio: Date.now() };
    if (e instanceof PacienteBloqueadoError) return { erros: { geral: e.message }, valores, envio: Date.now() };
    if (e instanceof PacienteNaoEncontradoError || e instanceof AvaliacaoNaoEncontradaError) notFound();
    throw e;
  }
  revalidatePath(`/painel/pacientes/${patientId}`, 'layout');
  // fora do try: o redirect lança
  redirect(`${lista(patientId)}/${avaliacaoId}?ok=alterada${recalculado !== null ? `&recalculado=${recalculado}` : ''}${incompleto ? '&cadastro=incompleto' : ''}`);
}

/**
 * RN-350: exclui e volta à lista com `?ok=excluida`; sem nada excluído (outro paciente, id inválido), sem a mensagem. O
 * bloqueio do paciente (inclusive no meio da exclusão, entre os arquivos — cada um sai na sua transação) não é engolido
 * (revisão da T6, T6-01): volta à página de origem com `?erro=bloqueado`, que mostra `MSG_BLOQUEADO` no `role="alert"`
 * sempre montado. `origem`: de onde veio o pedido ("detalhe" ou a lista).
 */
export async function excluirAntropometriaAction(patientId: string, id: string, origem?: unknown): Promise<void> {
  const { ctx } = await requireNutri(lista(patientId));
  let excluida = false;
  try {
    excluida = await excluirAntropometria(ctx, patientId, id);
  } catch (e) {
    if (e instanceof PacienteNaoEncontradoError) notFound();
    if (!(e instanceof PacienteBloqueadoError)) throw e;
    revalidatePath(`/painel/pacientes/${patientId}`, 'layout');
    redirect(`${origem === 'detalhe' ? `${lista(patientId)}/${id}` : lista(patientId)}?erro=bloqueado`);
  }
  revalidatePath(`/painel/pacientes/${patientId}`, 'layout');
  redirect(excluida ? `${lista(patientId)}?ok=excluida` : lista(patientId));
}

// ---------------------------------------------------------------------------------------------------------------------
// Plano 21B (T6, RN-649, RN-653, RN-669): as ações do painel de leitura do relatório da balança. São chamadas do `onClick`
// dos botões `type="button"` (nunca de um `<form>` aninhado) e devolvem dados para a tela; só a sessão `nutri`
// (`requireNutri` primeiro, SUS-128). Nada do relatório em log.

export type ResultadoDaLeituraBia = { ok: true; leitura: LeituraBiaAberta } | { ok: false; erro: string };

/** "Ver valores lidos": a sugestão e a URL assinada da imagem (`auditRead` uma vez). */
export async function abrirLeituraBiaAction(patientId: string, tarefaId: string): Promise<ResultadoDaLeituraBia> {
  const { ctx } = await requireNutri(lista(patientId));
  const leitura = await abrirLeituraBia(ctx, patientId, tarefaId);
  return leitura ? { ok: true, leitura } : { ok: false, erro: MSG_LEITURA_BIA.relatorioIndisponivelPainel };
}

export type RespostaSimples = { ok: true; mensagem: string } | { ok: false; erro: string };

/** "Descartar a sugestão": o relatório continua e será anexado ao salvar. */
export async function descartarLeituraBiaAction(patientId: string, tarefaId: string): Promise<RespostaSimples> {
  const { ctx } = await requireNutri(lista(patientId));
  try {
    const ok = await descartarLeituraBia(ctx, patientId, tarefaId);
    return ok ? { ok: true, mensagem: MSG_LEITURA_BIA.descartada } : { ok: false, erro: MSG_LEITURA_BIA.relatorioIndisponivelPainel };
  } catch (e) {
    if (e instanceof PacienteBloqueadoError) return { ok: false, erro: e.message };
    if (e instanceof PacienteNaoEncontradoError) notFound();
    throw e;
  }
}

/** "Remover o relatório": o arquivo sai, o espaço volta e a tarefa é encerrada (RN-653). */
export async function removerRelatorioAction(patientId: string, tarefaId: string): Promise<RespostaSimples> {
  const { ctx } = await requireNutri(lista(patientId));
  try {
    const ok = await removerRelatorio(ctx, patientId, tarefaId);
    return ok ? { ok: true, mensagem: MSG_LEITURA_BIA.removido } : { ok: false, erro: MSG_LEITURA_BIA.relatorioIndisponivelPainel };
  } catch (e) {
    if (e instanceof PacienteBloqueadoError) return { ok: false, erro: e.message };
    if (e instanceof PacienteNaoEncontradoError) notFound();
    throw e;
  }
}

export type RespostaLerDeNovo = { ok: true; tarefaId: string; novaCota: boolean } | { ok: false; erro: string };

/** "Tentar de novo" e "Ler de novo com IA": a tarefa nova com o mesmo relatório. */
export async function lerDeNovoBiaAction(patientId: string, tarefaId: string): Promise<RespostaLerDeNovo> {
  const { ctx, tenant } = await requireNutri(lista(patientId));
  try {
    const r = await lerDeNovo(ctx, tenant, patientId, tarefaId, { ia: configIA(getEnv()) });
    revalidatePath(lista(patientId));
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof PedidoIaError) return { ok: false, erro: e.mensagem };
    if (e instanceof PacienteBloqueadoError) return { ok: false, erro: e.message };
    if (e instanceof PacienteNaoEncontradoError) notFound();
    throw e;
  }
}

/** "Retomar": o relatório pendente do paciente, sem `auditRead`. */
export async function relatorioPendenteAction(patientId: string): Promise<RelatorioPendente | null> {
  const { ctx } = await requireNutri(lista(patientId));
  return relatorioPendente(ctx, patientId);
}
