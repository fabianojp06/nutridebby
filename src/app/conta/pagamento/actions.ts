'use server';

import { redirect } from 'next/navigation';
import { requireNutri } from '@/lib/tenant-session';
import { PAGAMENTO_PATH } from '@/modules/assinatura/acesso';
import { iniciarPagamento, type PedidoDePagamento } from '@/modules/cobranca/pagamento';
import { MSG_COBRANCA } from '@/modules/cobranca/textos';

/** O que o formulário mostra depois do envio. `versao` remonta os campos com os valores enviados (sem JS e com o reset do React 19). */
export type EstadoDoPagamento = {
  erro?: string;
  valores?: { plano: string; ciclo: string; forma: string; parcelas: number; nomeNaNota: string };
  versao?: number;
};

const texto = (form: FormData, nome: string, max: number) => {
  const v = form.get(nome);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
};

/**
 * E3-03: "Gerar a cobrança" e "Trocar a forma de pagamento". Tudo conferido de novo no servidor: a sessão `nutri` (com o DPA
 * pendente, como a página) antes de ler o formulário, e o pedido inteiro em `iniciarPagamento`. Deu certo, ou a cobrança
 * está sendo confirmada com o Asaas: a própria página, que mostra a cobrança aberta. O CPF/CNPJ nunca volta no estado.
 */
export async function pagarAction(prev: EstadoDoPagamento, form: FormData): Promise<EstadoDoPagamento> {
  const { ctx } = await requireNutri(PAGAMENTO_PATH, { permitirDpaPendente: true });
  const parcelas = Number(texto(form, 'parcelas', 2) || '1');
  const valores = { plano: texto(form, 'plano', 20), ciclo: texto(form, 'ciclo', 20), forma: texto(form, 'forma', 20), parcelas, nomeNaNota: texto(form, 'nomeNaNota', 120) };
  const documento = texto(form, 'documento', 32);
  const pedido: PedidoDePagamento = {
    plano: valores.plano as PedidoDePagamento['plano'],
    ciclo: valores.ciclo as PedidoDePagamento['ciclo'],
    forma: valores.forma as PedidoDePagamento['forma'],
    parcelas,
    ...(documento ? { documento } : {}),
    ...(valores.nomeNaNota ? { nomeNaNota: valores.nomeNaNota } : {}),
  };
  const r = await iniciarPagamento(ctx, pedido);
  if ('ok' in r || r.erro === MSG_COBRANCA.confirmando) redirect(PAGAMENTO_PATH);
  return { erro: r.erro, valores, versao: (prev.versao ?? 0) + 1 };
}
