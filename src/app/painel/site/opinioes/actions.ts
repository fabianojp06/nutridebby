'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { TEXTO_FORA_DO_PLANO_API } from '@/modules/planos/catalogo';
import { podeUsar } from '@/modules/planos/recursos';
import { requireNutri } from '@/lib/tenant-session';
import { CANAIS_DO_PEDIDO, FILTROS_DAS_OPINIOES, MSG_OPINIOES } from '@/modules/site/constantes';
import {
  apagarOpiniaoAPedido,
  apagarResposta,
  naoPublicarOpiniao,
  OpiniaoError,
  publicarOpiniao,
  responderOpiniao,
  salvarConfigDasOpinioes,
} from '@/modules/site/opinioes';

const CAMINHO = '/painel/site/opinioes';

const texto = (fd: FormData, campo: string) => {
  const v = fd.get(campo);
  return typeof v === 'string' ? v : '';
};
const marcada = (fd: FormData, campo: string) => fd.get(campo) === 'on';
/** O filtro que a tela tinha (lista fechada); qualquer outro valor → o padrão. */
const filtroDe = (fd: FormData) => FILTROS_DAS_OPINIOES.find((f) => f === texto(fd, 'situacao')) ?? 'nova';
const uuid = (s: string) => (/^[0-9a-f-]{36}$/i.test(s) ? s : '');

/** Volta à tela com o retorno (`ok`/`erro`), o filtro e o `foco` (a próxima opinião); `n` muda a cada ação (a região viva). */
function voltar(fd: FormData, extra: Record<string, string>): never {
  const p = new URLSearchParams({ situacao: filtroDe(fd), ...extra, n: String(Date.now()) });
  const mais = texto(fd, 'mais');
  if (/^\d{1,2}$/.test(mais) && mais !== '1') p.set('mais', mais);
  revalidatePath(CAMINHO, 'layout');
  redirect(`${CAMINHO}?${p.toString()}`);
}

/** A falha do banco (já sem texto, regra 3) vira o aviso genérico da tela; nada do que foi digitado vai à URL. */
async function comFalha<T>(fd: FormData, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof OpiniaoError) return voltar(fd, { erro: 'falhou' });
    throw e;
  }
}

/** "Salvar configuração" (US-564): as chaves e "Li o aviso"; sem ele, com o site ligado, volta com a mensagem e as caixas como estavam. */
export async function salvarConfigAction(fd: FormData): Promise<void> {
  const { ctx, tenant } = await requireNutri(CAMINHO);
  if (!podeUsar(tenant, 'site_profissional')) voltar(fd, {}); // fora do plano: a página mostra o convite
  const entrada = { ativas: marcada(fd, 'pedir'), noSite: marcada(fd, 'noSite'), liAviso: marcada(fd, 'liAviso') };
  const r = await comFalha(fd, () => salvarConfigDasOpinioes(ctx, entrada));
  if (!r.ok) return voltar(fd, { erro: 'aviso', ...(entrada.ativas ? { pedir: '1' } : {}), noSite: '1' });
  voltar(fd, { ok: 'config' });
}

/** Cada ação da lista é um formulário com o `id` e a `versao` da opinião (RN-579) e a `proxima` (o foco depois da ação). */
async function moderar(fd: FormData, quem: 'publicar' | 'nao'): Promise<void> {
  const { ctx, tenant } = await requireNutri(CAMINHO);
  // "Não publicar" só tira do site: continua liberado fora do plano
  if (quem === 'publicar' && !podeUsar(tenant, 'site_profissional')) voltar(fd, {});
  const id = uuid(texto(fd, 'id'));
  const foco = uuid(texto(fd, 'proxima'));
  const r = await comFalha(fd, () => (quem === 'publicar' ? publicarOpiniao(ctx, id, texto(fd, 'versao')) : naoPublicarOpiniao(ctx, id, texto(fd, 'versao'))));
  if (!r.ok) return voltar(fd, { erro: r.erro });
  voltar(fd, { ok: quem === 'publicar' ? 'publicada' : 'nao-publicada', ...(r.foraDoSite ? { fora: '1' } : {}), ...(foco ? { foco } : {}) });
}
export async function publicarAction(fd: FormData): Promise<void> {
  await moderar(fd, 'publicar');
}
export async function naoPublicarAction(fd: FormData): Promise<void> {
  await moderar(fd, 'nao');
}

/** O estado do formulário da resposta: o erro (e o que foi digitado) volta ao formulário, nunca vai à URL (regra 3). */
export type RespostaState = { id?: string; erro?: string; texto?: string };

export async function responderAction(_: RespostaState, fd: FormData): Promise<RespostaState> {
  const { ctx, tenant } = await requireNutri(CAMINHO);
  const id = uuid(texto(fd, 'id'));
  const digitado = texto(fd, 'texto');
  if (!podeUsar(tenant, 'site_profissional')) return { id, erro: TEXTO_FORA_DO_PLANO_API, texto: digitado };
  let r;
  try {
    r = await responderOpiniao(ctx, id, texto(fd, 'versao'), digitado);
  } catch (e) {
    if (e instanceof OpiniaoError) return { id, erro: MSG_OPINIOES.falhou, texto: digitado };
    throw e;
  }
  if (!r.ok) {
    if (r.erro === 'mudou') return voltar(fd, { erro: 'mudou' });
    const erro = r.erro === 'resultado' ? `${MSG_OPINIOES.respostaComSinal}${r.trechos.join(', ')}.` : r.erro === 'nome_anonimo' ? MSG_OPINIOES.respostaComNomeAnonimo : MSG_OPINIOES.respostaMuitoLonga;
    return { id, erro, texto: digitado };
  }
  voltar(fd, { ok: 'resposta', ref: id, ...(r.avisos.length ? { aviso: r.avisos.join(',') } : {}), foco: id });
}

/** "Apagar resposta" (com confirmação na tela). */
export async function apagarRespostaAction(fd: FormData): Promise<void> {
  const { ctx } = await requireNutri(CAMINHO);
  const id = uuid(texto(fd, 'id'));
  await comFalha(fd, () => apagarResposta(ctx, id));
  voltar(fd, { ok: 'resposta-apagada', ...(id ? { foco: id } : {}) });
}

/** "Apagar a pedido do paciente" (RN-580): só o titular sem acesso ao portal; o canal é de uma lista fechada. */
export async function apagarAPedidoAction(fd: FormData): Promise<void> {
  const { ctx } = await requireNutri(CAMINHO);
  const canal = CANAIS_DO_PEDIDO.find((c) => c === texto(fd, 'canal'));
  if (!canal) return voltar(fd, { erro: 'canal' });
  const r = await comFalha(fd, () => apagarOpiniaoAPedido(ctx, uuid(texto(fd, 'id')), canal));
  voltar(fd, r.ok ? { ok: 'apagada-a-pedido' } : { erro: 'mudou' });
}
