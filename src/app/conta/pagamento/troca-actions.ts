'use server';

import { redirect } from 'next/navigation';
import { getDb } from '@/db/client';
import { agora } from '@/lib/agora';
import { requireNutri } from '@/lib/tenant-session';
import { PAGAMENTO_PATH } from '@/modules/assinatura/acesso';
import { asaasDoApp, pagamentoLiberadoPara } from '@/modules/cobranca/pagamento';
import type { Ciclo, Forma } from '@/modules/cobranca/regras/periodo';
import { MSG_COBRANCA } from '@/modules/cobranca/textos';
import { subirDePlano } from '@/modules/cobranca/troca';
import type { Plano } from '@/modules/planos/catalogo';
import { agendarNaRenovacao, desfazerAgendamento } from '@/modules/plataforma/renovacao';

/** O que o formulário da troca mostra depois do envio. `versao` remonta os campos (sem JS e com o reset do React 19). */
export type EstadoDaTroca = { erro?: string; versao?: number };

const texto = (form: FormData, nome: string, max: number) => {
  const v = form.get(nome);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
};
const opcional = (form: FormData, nome: string) => texto(form, nome, 20) || undefined;

/**
 * E3-05: "Pagar a diferença" (subir de plano). A sessão `nutri` (com o DPA pendente, como a página) antes de ler o formulário;
 * tudo conferido de novo em `subirDePlano`. Deu certo (ou a cobrança está sendo confirmada com o Asaas): a própria página,
 * que mostra a cobrança aberta ou o plano novo.
 */
export async function subirDePlanoAction(prev: EstadoDaTroca, form: FormData): Promise<EstadoDaTroca> {
  const { ctx } = await requireNutri(PAGAMENTO_PATH, { permitirDpaPendente: true });
  const r = await subirDePlano(ctx, {
    plano: texto(form, 'plano', 20) as Plano,
    forma: texto(form, 'forma', 20) as Forma,
    parcelas: Number(texto(form, 'parcelas', 2) || '1'),
  });
  if ('ok' in r || r.erro === MSG_COBRANCA.confirmando) redirect(PAGAMENTO_PATH);
  return { erro: r.erro, versao: (prev.versao ?? 0) + 1 };
}

/** E3-05: "Agendar para a renovação" (descer de plano, Decisão 14) e "Mudar o ciclo ou a forma na renovação" (Decisão 13). */
export async function agendarNaRenovacaoAction(prev: EstadoDaTroca, form: FormData): Promise<EstadoDaTroca> {
  const { ctx } = await requireNutri(PAGAMENTO_PATH, { permitirDpaPendente: true });
  const { cfg, emProducao } = asaasDoApp();
  if (!(await pagamentoLiberadoPara(ctx.tenantId, { asaas: cfg, emProducao }))) return { erro: MSG_COBRANCA.indisponivel, versao: (prev.versao ?? 0) + 1 };
  if (!ctx.actorUserId) return { erro: MSG_COBRANCA.soANutricionista, versao: (prev.versao ?? 0) + 1 };
  const r = await agendarNaRenovacao(
    getDb(),
    {
      tenantId: ctx.tenantId,
      userId: ctx.actorUserId,
      plano: opcional(form, 'plano') as Plano | undefined,
      ciclo: opcional(form, 'ciclo') as Ciclo | undefined,
      forma: opcional(form, 'forma') as Forma | undefined,
      agora: agora(),
    },
    { ambiente: cfg?.ambiente ?? null },
  );
  if ('ok' in r) redirect(PAGAMENTO_PATH);
  return { erro: r.erro, versao: (prev.versao ?? 0) + 1 };
}

/** E3-05: "Desfazer" o agendamento da renovação. */
export async function desfazerAgendamentoAction(): Promise<void> {
  const { ctx } = await requireNutri(PAGAMENTO_PATH, { permitirDpaPendente: true });
  if (ctx.actorUserId) await desfazerAgendamento(getDb(), { tenantId: ctx.tenantId, userId: ctx.actorUserId });
  redirect(PAGAMENTO_PATH);
}
