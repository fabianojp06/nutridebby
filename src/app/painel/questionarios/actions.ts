'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ModeloState } from '@/app/painel/anamnese/modelos/actions';
import { requireNutri } from '@/lib/tenant-session';
import { TEXTO_FORA_DO_PLANO_API } from '@/modules/planos/catalogo';
import { podeUsar } from '@/modules/planos/recursos';
import { arquivarQuestionario, configurarEnvioAutomatico, QuestionarioError, salvarQuestionario } from '@/modules/questionarios/modelos';

const LISTA = '/painel/questionarios';

/** US-520: o editor manda o modelo inteiro em JSON (com o "Texto de abertura"); o módulo valida tudo de novo. */
export async function salvarQuestionarioAction(id: string | null, _prev: ModeloState, formData: FormData): Promise<ModeloState> {
  const { ctx, tenant } = await requireNutri(id ? `${LISTA}/${id}` : `${LISTA}/novo`);
  if (!podeUsar(tenant, 'questionarios_pre_consulta')) return { erros: { geral: TEXTO_FORA_DO_PLANO_API } }; // a aba aberta antes da troca de plano
  let modelo: { nome?: unknown; perguntas?: unknown; introducao?: unknown } = {};
  try {
    modelo = JSON.parse(String(formData.get('modelo') ?? '{}'));
  } catch {
    // corpo adulterado: cai na validação como modelo vazio
  }
  try {
    await salvarQuestionario(ctx, id, { nome: modelo.nome, perguntas: modelo.perguntas, introducao: modelo.introducao });
  } catch (e) {
    if (e instanceof QuestionarioError) return { erros: e.erros };
    throw e;
  }
  revalidatePath(LISTA);
  redirect(`${LISTA}?ok=salvo`);
}

export async function arquivarQuestionarioAction(id: string): Promise<void> {
  const { ctx } = await requireNutri(LISTA);
  await arquivarQuestionario(ctx, id);
  revalidatePath(LISTA);
}

export type EnvioAutomaticoState = { erros?: Record<string, string> };

/** US-522: o cartão "Envio automático". Desligado, os outros campos não importam; ligado, o módulo confere cada um. */
export async function configurarEnvioAutomaticoAction(_prev: EnvioAutomaticoState, formData: FormData): Promise<EnvioAutomaticoState> {
  const { ctx, tenant } = await requireNutri(LISTA);
  // desligar o envio automático continua liberado (só encerra); ligar exige o recurso
  if (formData.get('ligado') === 'sim' && !podeUsar(tenant, 'questionarios_pre_consulta')) return { erros: { geral: TEXTO_FORA_DO_PLANO_API } };
  const quando = formData.get('quando');
  const dias = String(formData.get('dias') ?? '');
  try {
    await configurarEnvioAutomatico(ctx, {
      ligado: formData.get('ligado') === 'sim',
      modeloId: String(formData.get('modeloId') ?? '') || undefined,
      quando: quando === 'primeira' || quando === 'todas' ? quando : undefined,
      dias: /^\d{1,2}$/.test(dias) ? Number(dias) : undefined,
    });
  } catch (e) {
    if (e instanceof QuestionarioError) return { erros: e.erros };
    throw e;
  }
  revalidatePath(LISTA);
  redirect(`${LISTA}?ok=automatico`);
}
