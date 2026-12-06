'use server';

import { randomBytes, randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_MENSAGENS, MSG_RECADOS, RECADO_MAX_DESTINATARIOS } from '@/modules/mensagens/constantes';
import { alcanceDoRecado, enviarRecado, validarRecado, type CodigoErroDoRecado, type FiltroDoRecado } from '@/modules/mensagens/recados';

/**
 * O estado do formulário em dois passos (US-448, §7 item 4). `marca` muda a cada resposta: o passo remonta com os valores
 * devolvidos (`defaultValue`/`defaultChecked`, SUS-108) — o texto e as etiquetas nunca se perdem.
 */
export type EstadoDoRecado = {
  marca: string;
  passo: 'editar' | 'revisao';
  texto: string;
  para: 'todos' | 'etiquetas';
  etiquetas: string[];
  /** Erro do passo de edição, junto ao campo (`campoDoErro`); sem campo (a falha do "Revisar"), junto ao botão. */
  erro: string | null;
  campoDoErro?: 'texto' | 'etiquetas' | null;
  /** Revisão: quantos recebem e quantos ficam de fora (sem acesso ao app). */
  alcance?: { comApp: number; semApp: number };
  /** Revisão: "Enviar recado" só com alguém a receber, até 500, e sem aviso de recusa. */
  podeEnviar?: boolean;
  /** Revisão: o motivo de não enviar (ninguém, mais de 500, limite do dia, sem carimbo, falha). */
  aviso?: string | null;
};

const E = MSG_RECADOS.erros;
const DO_CAMPO: Partial<Record<CodigoErroDoRecado, 'texto' | 'etiquetas'>> = { vazio: 'texto', longo: 'texto', sem_etiqueta: 'etiquetas', etiquetas_demais: 'etiquetas' };

/** O que veio do formulário (os dois passos mandam os mesmos nomes: na revisão, em campos escondidos). */
function lerFormulario(dados: FormData): { texto: string; para: 'todos' | 'etiquetas'; etiquetas: string[]; filtro: FiltroDoRecado } {
  const texto = typeof dados.get('texto') === 'string' ? (dados.get('texto') as string) : '';
  const para = dados.get('para') === 'etiquetas' ? 'etiquetas' : 'todos';
  const etiquetas = dados.getAll('etiquetas').filter((x): x is string => typeof x === 'string');
  return { texto, para, etiquetas, filtro: para === 'todos' ? { tipo: 'todos' } : { tipo: 'etiquetas', ids: etiquetas } };
}

/**
 * US-448: o formulário de "Novo recado", uma action para os três botões (`intent`, o nome do botão: funciona sem JS, que manda
 * o botão tocado). "Revisar" confere o texto e o filtro (erro junto ao campo, no passo de edição) e calcula o alcance (a
 * revisão é a confirmação: sem ninguém ou acima de 500, sem "Enviar recado"); "Voltar e editar" devolve o texto e as
 * etiquetas; "Enviar recado" grava (o alcance é recalculado sob a trava) e volta à lista com `?ok=enviado&n=` — no erro
 * (limite do dia, ninguém, sem carimbo), a revisão com o aviso. Erro inesperado → o genérico, com log só do nome, do SQLSTATE
 * e do código (RN-470), nunca um 500 cru.
 */
export async function recadoAction(_anterior: EstadoDoRecado | null, dados: FormData): Promise<EstadoDoRecado> {
  const { ctx } = await requireNutri('/painel/mensagens/recados');
  const intent = dados.get('intent');
  const f = lerFormulario(dados);
  const base = { marca: randomUUID(), texto: f.texto, para: f.para, etiquetas: f.etiquetas, erro: null };
  if (intent === 'voltar') return { ...base, passo: 'editar' };
  const v = validarRecado({ texto: f.texto, filtro: f.filtro });
  if ('erro' in v) {
    const campo = DO_CAMPO[v.erro] ?? null;
    return campo ? { ...base, passo: 'editar', erro: v.mensagem, campoDoErro: campo } : { ...base, passo: 'revisao', podeEnviar: false, aviso: v.mensagem };
  }
  const limpo = { ...base, texto: v.texto, etiquetas: v.filtro.tipo === 'etiquetas' ? v.filtro.ids : [] };
  let enviado: number | null = null;
  try {
    if (intent === 'enviar') {
      const r = await enviarRecado(ctx, { texto: v.texto, filtro: v.filtro });
      if ('erro' in r) {
        const campo = DO_CAMPO[r.erro];
        if (campo) return { ...limpo, passo: 'editar', erro: r.mensagem, campoDoErro: campo };
        return { ...limpo, passo: 'revisao', podeEnviar: false, aviso: r.mensagem };
      }
      enviado = r.destinatarios;
    } else {
      const alcance = await alcanceDoRecado(ctx, v.filtro);
      const aviso = alcance.comApp === 0 ? E.ninguem : alcance.comApp > RECADO_MAX_DESTINATARIOS ? E.destinatariosDemais : null;
      return { ...limpo, passo: 'revisao', alcance, podeEnviar: aviso === null, aviso };
    }
  } catch (err) {
    logger.error({ err: nomeDoErro(err), sqlstate: sqlstateDoErro(err), acao: intent === 'enviar' ? 'enviar' : 'revisar' }, 'falha numa ação de Recados');
    // rodada da T10 (M7): a falha do "Revisar" volta à edição, com o erro (a revisão não tem o alcance para mostrar)
    if (intent !== 'enviar') return { ...limpo, passo: 'editar', erro: MSG_MENSAGENS.erros.falha, campoDoErro: null };
    // onda final do PR 3 (revisor-interface M5): a falha no "Enviar recado" é o mesmo caso da rede caída — não se sabe se o
    // recado saiu; a revisão volta sem o botão, com o aviso de conferir em Recados (CH-D83), nunca "Tente de novo"
    return { ...limpo, passo: 'revisao', podeEnviar: false, aviso: E.conferirEnvio };
  }
  revalidatePath('/painel', 'layout');
  redirect(`/painel/mensagens/recados?ok=enviado&n=${enviado}&r=${randomBytes(4).toString('hex')}`);
}
