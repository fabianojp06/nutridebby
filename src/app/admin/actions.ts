'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { emProducao, getEnv } from '@/env';
import { configDoAsaas } from '@/modules/cobranca/asaas/config';
import { MSG_COBRANCA } from '@/modules/cobranca/textos';
import { requireUser } from '@/lib/session';
import { ContaError, criarContaNutri, definirDocumentosLiberados, definirIaLiberada, IaProvisoriaError, reenviarConvite, type ErrosDeCampo } from '@/modules/plataforma/contas';
import { definirAssinatura, ESTADOS_DA_ADMIN, MANTER_A_SITUACAO, retomarCiclo, type EstadoDaAdmin } from '@/modules/plataforma/assinatura';
import { definirBloqueio, definirConsultoriosDeTeste, definirNotaFiscal, ligarCobranca } from '@/modules/plataforma/cobranca';
import { PLANOS, type Plano } from '@/modules/planos/catalogo';
import { pausarIaNutri, retomarIaNutri } from '@/modules/plataforma/ia-nutri-pausa';
import { ajustarCotaIa, ajustarCotaIaNutri, ajustarCotaWhatsapp, CotaIaAdminError, CotaWhatsappError, MSG_METRICAS, salvarMetricasBase } from '@/modules/plataforma/metricas';
import { mensagemDoReinicio, Reiniciar2faError, reiniciarPeloAdmin } from '@/modules/plataforma/reiniciar-2fa';
import { reativarConta, suspenderConta } from '@/modules/plataforma/suspensao';
import { ContaNaoEncontradaError, MSG_CONTA_NAO_ENCONTRADA } from '@/modules/plataforma/tenant-status';
import { MSG_ASSINATURA } from '@/modules/assinatura/textos';

/** E2-08: o aviso da lista para cada recusa de `ligarCobranca` (a "já ligada" tem a data e cai no padrão). */
const AVISO_DA_LIGACAO: Record<string, string> = {
  [MSG_ASSINATURA.erroPagamentoIndisponivel]: 'cobranca_sem_pagamento',
  [MSG_ASSINATURA.erroNenhumaIsenta]: 'cobranca_sem_isentas',
  [MSG_COBRANCA.admin.ligarSoComProducao]: 'cobranca_so_producao',
  [MSG_COBRANCA.admin.configureANota]: 'cobranca_sem_nota',
};

export type CriarContaState = { erros?: ErrosDeCampo; valores?: Record<string, string> };

const campo = (f: FormData, k: string) => String(f.get(k) ?? '');
const uuid = z.guid(); // G5: mesmo formato do tipo uuid do Postgres (z.uuid() exige versão RFC)

/**
 * P16-17: as ações de uma conta voltam para a página dela; id que não é uuid ou conta que não existe (apagada, id antigo
 * numa aba aberta) voltam para a lista com o aviso (M9). `revalidatePath('/admin', 'layout')` (R19 do pre-flight): vale
 * para a lista e para `/admin/contas/[id]` — com `'/admin'` só, a página da conta mostraria o valor velho.
 */
const NAO_ENCONTRADA = '/admin?aviso=nao_encontrada';
const paginaDaConta = (tenantId: string, aviso: string) => (aviso === 'nao_encontrada' ? NAO_ENCONTRADA : `/admin/contas/${tenantId}?aviso=${aviso}`);
const revalidarAdmin = () => revalidatePath('/admin', 'layout');

export async function criarContaAction(_prev: CriarContaState, formData: FormData): Promise<CriarContaState> {
  await requireUser(['admin'], '/admin/contas/nova');
  const valores = {
    nomeExibicao: campo(formData, 'nomeExibicao'),
    email: campo(formData, 'email'),
    crn: campo(formData, 'crn'),
    slug: campo(formData, 'slug'),
  };
  try {
    await criarContaNutri(valores);
  } catch (e) {
    if (e instanceof ContaError) return { erros: e.erros, valores };
    throw e;
  }
  revalidarAdmin();
  redirect('/admin?aviso=criada');
}

export async function reenviarConviteAction(tenantId: string): Promise<void> {
  await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) redirect(NAO_ENCONTRADA);
  let aviso = 'reenviado';
  try {
    await reenviarConvite(tenantId);
  } catch (e) {
    if (!(e instanceof ContaError)) throw e;
    // T5-R2: cada código do ContaError vira seu próprio aviso (a Tarefa 7 acrescenta o código
    // de "conta suspensa" — basta uma entrada nova em AVISOS, `/admin/contas/[id]/page.tsx`, nada aqui).
    aviso = e.code;
  }
  revalidarAdmin();
  redirect(paginaDaConta(tenantId, aviso));
}

/** M9: tenant inexistente (apagado, id antigo numa aba aberta) vira aviso próprio, não página de erro. */
async function naoEncontradaVira(ok: string, fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return ok;
  } catch (e) {
    if (e instanceof ContaNaoEncontradaError) return 'nao_encontrada';
    throw e;
  }
}

export async function suspenderAction(tenantId: string): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) redirect(NAO_ENCONTRADA);
  const aviso = await naoEncontradaVira('suspensa', () => suspenderConta(tenantId, user.id));
  revalidarAdmin();
  redirect(paginaDaConta(tenantId, aviso));
}

export async function reativarAction(tenantId: string): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) redirect(NAO_ENCONTRADA);
  const aviso = await naoEncontradaVira('reativada', () => reativarConta(tenantId, user.id));
  revalidarAdmin();
  redirect(paginaDaConta(tenantId, aviso));
}

/** D20 (Plano 10A): liga/desliga os documentos assinados do consultório (a confirmação fica no botão da página da conta). */
export async function definirDocumentosAction(tenantId: string, liberar: boolean): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) redirect(NAO_ENCONTRADA);
  try {
    await definirDocumentosLiberados(getDb(), tenantId, liberar, user.id);
  } catch (e) {
    if (e instanceof ContaNaoEncontradaError) redirect(NAO_ENCONTRADA); // M9: aviso, não página de erro
    throw e;
  }
  revalidarAdmin();
}

/** US-100 (A-06): libera/bloqueia a IA do consultório; a confirmação do botão lembra as condições do uso real. */
export async function definirIaAction(tenantId: string, liberar: boolean): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) redirect(NAO_ENCONTRADA);
  try {
    await definirIaLiberada(getDb(), tenantId, liberar, user.id, { producao: emProducao(getEnv()) });
  } catch (e) {
    if (e instanceof ContaNaoEncontradaError) redirect(NAO_ENCONTRADA);
    if (e instanceof IaProvisoriaError) redirect(paginaDaConta(tenantId, 'ia_provisoria')); // D22
    throw e;
  }
  revalidarAdmin();
}

/** Planos e Cobrança (E1-07): a admin marca situação e plano da conta (isenta, ativa, pausada; E2-09: ou "manter" a do ciclo). */
export async function definirAssinaturaAction(tenantId: string, form: FormData): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) redirect(NAO_ENCONTRADA);
  const estado = String(form.get('estado') ?? '');
  const plano = String(form.get('plano') ?? '');
  if (estado !== MANTER_A_SITUACAO && !(ESTADOS_DA_ADMIN as readonly string[]).includes(estado)) redirect(paginaDaConta(tenantId, 'assinatura_invalida'));
  const r = await definirAssinatura(getDb(), {
    adminUserId: user.id,
    tenantId,
    estado: estado as EstadoDaAdmin | typeof MANTER_A_SITUACAO,
    plano: (PLANOS as readonly string[]).includes(plano) ? (plano as Plano) : null,
  });
  if ('erro' in r) {
    if (r.erro === MSG_CONTA_NAO_ENCONTRADA) redirect(NAO_ENCONTRADA);
    // E2-08: a recusa do Essencial (a página monta o texto com a contagem atual dos pacientes ativos)
    if (r.codigo === 'essencial') redirect(paginaDaConta(tenantId, 'assinatura_essencial'));
    redirect(paginaDaConta(tenantId, 'assinatura_sem_plano'));
  }
  revalidarAdmin();
}

/** E2-08: retoma o ciclo da conta pausada (o estado e o dia de antes da pausa). */
export async function retomarCicloAction(tenantId: string): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) redirect(NAO_ENCONTRADA);
  const r = await retomarCiclo(getDb(), { adminUserId: user.id, tenantId, agora: new Date() });
  if ('erro' in r) redirect(r.erro === MSG_CONTA_NAO_ENCONTRADA ? NAO_ENCONTRADA : paginaDaConta(tenantId, 'retomar_sem_pausa'));
  revalidarAdmin();
  redirect(paginaDaConta(tenantId, 'ciclo_retomado'));
}

/**
 * E2-08 (Decisão 3): liga a cobrança em lote. Volta para a lista com o aviso: os erros são o da cobrança já ligada, o do
 * pagamento ainda indisponível (rev.) e o de nenhuma conta isenta pela admin (rev.).
 */
export async function ligarCobrancaAction(): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  // E3-09a: a ligação só vale com o Asaas de produção configurado (`prontoParaCobrar`) e a nota fiscal
  const r = await ligarCobranca(getDb(), { adminUserId: user.id, agora: new Date() }, { asaas: configDoAsaas(getEnv()) });
  revalidarAdmin();
  if ('erro' in r) redirect(`/admin?aviso=${AVISO_DA_LIGACAO[r.erro] ?? 'cobranca_ja_ligada'}`);
  redirect('/admin?aviso=cobranca_ligada');
}

/** E3-09a: liga ou desliga o bloqueio automático. O erro volta à lista com o texto da recusa (a data vem do módulo). */
export async function definirBloqueioAction(ligado: boolean): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  const r = await definirBloqueio(getDb(), { adminUserId: user.id, ligado: ligado === true, agora: new Date() });
  revalidarAdmin();
  if ('erro' in r) redirect(`/admin?aviso=${r.erro === MSG_COBRANCA.admin.ligueACobranca ? 'bloqueio_sem_cobranca' : 'bloqueio_antes_da_semana'}`);
  redirect(`/admin?aviso=${ligado ? 'bloqueio_ligado' : 'bloqueio_desligado'}`);
}

/** E3-09a: os dados fiscais da nota (formulário sem JS). A alíquota aceita vírgula ("2,5"). */
export async function definirNotaFiscalAction(form: FormData): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  const aliquota = campo(form, 'aliquotaIss').trim().replace(',', '.');
  const r = await definirNotaFiscal(getDb(), {
    adminUserId: user.id,
    servicoId: campo(form, 'servicoId'),
    servicoCodigo: campo(form, 'servicoCodigo'),
    servicoNome: campo(form, 'servicoNome'),
    aliquotaIss: aliquota === '' ? Number.NaN : Number(aliquota),
    descricao: campo(form, 'descricao'),
  });
  revalidarAdmin();
  if ('erro' in r) redirect(`/admin?aviso=nota_${AVISO_DA_NOTA[r.erro] ?? 'invalida'}`);
  redirect('/admin?aviso=nota_salva');
}
const AVISO_DA_NOTA: Record<string, string> = {
  [MSG_COBRANCA.admin.notaAliquotaInvalida]: 'aliquota',
  [MSG_COBRANCA.admin.notaNomeObrigatorio]: 'nome',
  [MSG_COBRANCA.admin.notaDescricaoObrigatoria]: 'descricao',
  [MSG_COBRANCA.admin.notaServicoObrigatorio]: 'servico',
};

/** E3-09a (Decisão 28): os consultórios de teste do sandbox (`<input type="checkbox" name="consultorio" value="{id}">`). */
export async function definirConsultoriosDeTesteAction(form: FormData): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin');
  const r = await definirConsultoriosDeTeste(getDb(), { adminUserId: user.id, tenantIds: form.getAll('consultorio').map(String) });
  revalidarAdmin();
  redirect(`/admin?aviso=${'erro' in r ? 'teste_inexistente' : 'teste_salvo'}`);
}

export type CotaState = { erro?: string; ok?: boolean };

export async function ajustarCotaAction(tenantId: string, _prev: CotaState, formData: FormData): Promise<CotaState> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) return { erro: 'Conta inválida' };
  try {
    await ajustarCotaWhatsapp(tenantId, String(formData.get('cota') ?? ''), user.id);
  } catch (e) {
    if (e instanceof CotaWhatsappError) return { erro: e.message };
    if (e instanceof ContaNaoEncontradaError) return { erro: MSG_CONTA_NAO_ENCONTRADA };
    throw e;
  }
  revalidarAdmin();
  return { ok: true };
}

/** US-100: "Limite de IA (US$/mês)". */
export async function ajustarCotaIaAction(tenantId: string, _prev: CotaState, formData: FormData): Promise<CotaState> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) return { erro: 'Conta inválida' };
  try {
    await ajustarCotaIa(tenantId, String(formData.get('cotaIa') ?? ''), user.id);
  } catch (e) {
    if (e instanceof CotaIaAdminError) return { erro: e.message };
    if (e instanceof ContaNaoEncontradaError) return { erro: MSG_CONTA_NAO_ENCONTRADA };
    throw e;
  }
  revalidarAdmin();
  return { ok: true };
}

/** Plano 15 (D3, §13.2): "Limite da IA Nutri (US$/mês)" — a cota própria da IA Nutri do consultório (escopo `paciente`). */
export async function ajustarCotaIaNutriAction(tenantId: string, _prev: CotaState, formData: FormData): Promise<CotaState> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) return { erro: 'Conta inválida' };
  try {
    await ajustarCotaIaNutri(tenantId, String(formData.get('cotaIaNutri') ?? ''), user.id);
  } catch (e) {
    if (e instanceof CotaIaAdminError) return { erro: e.message };
    if (e instanceof ContaNaoEncontradaError) return { erro: MSG_CONTA_NAO_ENCONTRADA };
    throw e;
  }
  revalidarAdmin();
  return { ok: true };
}

/**
 * Plano 15 (RN-185, DP-1, ★ DO-1 = não, ★ DO-5): o desligamento de EMERGÊNCIA da IA Nutri em todos os consultórios e a
 * volta dele. Só a linha de `admin_actions` (quem e quando), sem coluna nova. A confirmação fica no botão (`textos.ts`).
 */
export async function pausarIaNutriAction(): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin/servidor');
  await pausarIaNutri(user.id);
  revalidarAdmin();
}

export async function retomarIaNutriAction(): Promise<void> {
  const { user } = await requireUser(['admin'], '/admin/servidor');
  await retomarIaNutri(user.id);
  revalidarAdmin();
}

export type MetricasState = { ok?: boolean; erro?: string; campo?: 'taxaBase' | 'goLiveEm' };

/** D15: base do CS-03 (P-15) e início do uso (CS-01) do tenant. */
export async function salvarMetricasAction(tenantId: string, _prev: MetricasState, formData: FormData): Promise<MetricasState> {
  const { user } = await requireUser(['admin'], '/admin');
  if (!uuid.safeParse(tenantId).success) return { erro: MSG_CONTA_NAO_ENCONTRADA };
  try {
    await salvarMetricasBase(tenantId, { taxaBase: campo(formData, 'taxaBase'), goLiveEm: campo(formData, 'goLiveEm') }, user.id);
  } catch (e) {
    if (e instanceof Error && e.message === MSG_METRICAS.taxa) return { erro: e.message, campo: 'taxaBase' };
    if (e instanceof Error && e.message === MSG_METRICAS.data) return { erro: e.message, campo: 'goLiveEm' };
    if (e instanceof ContaNaoEncontradaError) return { erro: MSG_CONTA_NAO_ENCONTRADA };
    throw e;
  }
  revalidarAdmin();
  return { ok: true };
}

export type Reiniciar2faState = { erro?: string; ok?: string; valor?: string; campo?: 'email' | 'codigo' };

/**
 * P09-02 (b): reinicia o 2FA de outra conta. Code review do PR #22, item 1: exige o código atual do 2FA da própria admin
 * (reiniciarPeloAdmin, com a sessão dela nos cabeçalhos); a confirmação do botão fica.
 */
export async function reiniciar2faAction(_prev: Reiniciar2faState, formData: FormData): Promise<Reiniciar2faState> {
  const { user } = await requireUser(['admin'], '/admin/seguranca');
  const email = campo(formData, 'email');
  try {
    const r = await reiniciarPeloAdmin(email, { adminId: user.id, codigo: formData.get('codigo'), headers: new Headers(await headers()) });
    return { ok: mensagemDoReinicio(r.papel) };
  } catch (e) {
    if (e instanceof Reiniciar2faError) return { erro: e.message, valor: email, campo: e.codigo === 'codigo' || e.codigo === 'tentativas' ? 'codigo' : 'email' };
    throw e;
  }
}
