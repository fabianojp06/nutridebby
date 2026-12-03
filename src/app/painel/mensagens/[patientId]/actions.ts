'use server';

import { randomBytes, randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { FORMAS_TCLE, type FormaTcle } from '@/db/schema';
import { logger, nomeDoErro, sqlstateDoErro } from '@/lib/logger';
import { requireNutri } from '@/lib/tenant-session';
import { MSG_MENSAGENS } from '@/modules/mensagens/constantes';
import { liberarConversa, pausarConversa, retomarConversa } from '@/modules/mensagens/conversa';
import { enviarComoNutri, responderDuvidaPelaConversa } from '@/modules/mensagens/envio';

const M = MSG_MENSAGENS;
const caminho = (patientId: string) => `/painel/mensagens/${patientId}`;
/** O retorno de um ato com o marcador `r` (novo a cada ato): a região viva refoca e reanuncia o mesmo texto (rodada da T6c). */
const comRetorno = (patientId: string, q: string) => `${caminho(patientId)}?${q}&r=${randomBytes(4).toString('hex')}`;

/**
 * O estado do campo (useActionState): o texto volta sempre (o que foi escrito nunca se perde no erro; no sucesso, vazio) e
 * `marca` muda a cada resposta, para o campo remontar com o texto devolvido.
 */
export type EstadoDoEnvio = {
  marca: string;
  erro: string | null;
  texto: string;
  enviada: boolean;
  /** T9: a resposta à dúvida gravada (com JS) — a tela vai para cá (`?ok=respondida`), e o foco vai à região viva, não ao campo. */
  irPara?: string;
};
/** O estado do diálogo de liberação: a forma e a confirmação voltam marcadas; `semCarimbo` mostra o link ao Perfil. */
export type EstadoDaLiberacao = { marca: string; erro: string | null; forma: string; confirmou: boolean; semCarimbo: boolean };
/** O estado do diálogo de pausa (só o erro do carimbo, com o link ao Perfil, ou o genérico). */
export type EstadoDaPausa = { marca: string; erro: string | null; semCarimbo: boolean };

/** RN-470: o erro inesperado vai ao log só com o nome, o SQLSTATE e o id (nunca texto); a tela mostra o texto genérico. */
function registrarFalha(acao: string, err: unknown, patientId: string) {
  logger.error({ err: nomeDoErro(err), sqlstate: sqlstateDoErro(err), patientId, acao }, 'falha numa ação da conversa no painel');
}

/**
 * US-441: envia texto ao paciente. Erros do módulo (vazio, longo, conversa fechada, carimbo) com o texto da §6.2 e o texto
 * de volta; erro inesperado (paciente de outro consultório, o 42501 do gatilho quando o carimbo some entre a conferência e
 * o INSERT) → "Não foi possível enviar. Tente de novo.", nunca um 500 cru. Enviou → o menu e a conversa refazem
 * (revalidatePath do layout). Sem JS (RNF-443), o campo não manda `js=1`: a página volta pelo redirect (POST → GET).
 * T9 (US-447, RN-460): com o campo `duvida` (a faixa de `?duvida=`), a mensagem responde à dúvida e a resolve
 * (responderDuvidaPelaConversa, com o paciente da tela). Gravou → `?ok=respondida` ("Resposta enviada. A dúvida saiu da
 * fila.", com o marcador `r`): sem JS pelo redirect; com JS pelo `irPara` do estado (o campo esvazia e a tela vai para lá).
 * Já tratada → "Esta dúvida já foi tratada."; sumiu ou de outro paciente → "Esta dúvida não está mais disponível."; conversa
 * fechada → o erro da conversa — sempre com o texto de volta e nada enviado.
 * Rodada da T9: com JS, a resposta à dúvida NÃO refaz a página atual (I2: a página `?duvida=` refeita mostraria "Esta dúvida
 * já foi tratada." por um instante) — o campo vai a `irPara` e refaz a árvore (router.replace + router.refresh). Sem JS, a
 * dúvida já tratada ou indisponível volta só com o texto (M1: o aviso fica na região viva da página, uma vez só). Com o selo
 * `risco` (revisão CFN, DP-18), a dúvida continua na fila: `?ok=respondida_risco`, que não diz "A dúvida saiu da fila.".
 */
export async function enviarAction(patientId: string, _anterior: EstadoDoEnvio | null, dados: FormData): Promise<EstadoDoEnvio> {
  const { ctx } = await requireNutri('/painel/mensagens');
  const texto = typeof dados.get('texto') === 'string' ? (dados.get('texto') as string) : '';
  const duvida = typeof dados.get('duvida') === 'string' ? (dados.get('duvida') as string) : '';
  const comJs = dados.get('js') === '1';
  const falhou = (erro: string): EstadoDoEnvio => ({ marca: randomUUID(), erro, texto, enviada: false });
  let r: Awaited<ReturnType<typeof enviarComoNutri>> | Awaited<ReturnType<typeof responderDuvidaPelaConversa>>;
  try {
    r = duvida ? await responderDuvidaPelaConversa(ctx, duvida, { texto, patientId }) : await enviarComoNutri(ctx, patientId, { texto });
  } catch (err) {
    registrarFalha(duvida ? 'responder' : 'enviar', err, patientId);
    return falhou(M.erros.falha);
  }
  if (r === 'ja_tratada' || r === 'indisponivel') {
    // M1: sem JS, a página volta com o aviso na região viva (a dúvida da URL é relida) — o campo só recebe o texto de volta
    return comJs ? falhou(r === 'ja_tratada' ? M.duvida.jaTratada : M.duvida.indisponivel) : { marca: randomUUID(), erro: null, texto, enviada: false };
  }
  if (r === 'nao_liberada') return falhou(M.erros.conversaFechada);
  if ('erro' in r) return falhou(r.mensagem);
  if ('risco' in r) {
    const irPara = comRetorno(patientId, r.risco ? 'ok=respondida_risco' : 'ok=respondida');
    if (comJs) return { marca: randomUUID(), erro: null, texto: '', enviada: true, irPara };
    revalidatePath('/painel', 'layout');
    redirect(irPara);
  }
  revalidatePath('/painel', 'layout');
  if (!comJs) redirect(caminho(patientId));
  return { marca: randomUUID(), erro: null, texto: '', enviada: true };
}

/**
 * US-440 (RN-441): libera com a forma do TCLE e a confirmação. Sem uma delas, o erro junto ao campo (nada gravado). Liberou
 * → `?ok=liberada`; já liberada ou titular inativo → a conversa como está; sem carimbo → o texto com o link ao Perfil.
 */
export async function liberarAction(patientId: string, _anterior: EstadoDaLiberacao | null, dados: FormData): Promise<EstadoDaLiberacao> {
  const { ctx } = await requireNutri('/painel/mensagens');
  const forma = typeof dados.get('forma') === 'string' ? (dados.get('forma') as string) : '';
  const confirmou = dados.get('confirmacao') === 'sim';
  const estado = (erro: string, semCarimbo = false): EstadoDaLiberacao => ({ marca: randomUUID(), erro, forma, confirmou, semCarimbo });
  if (!(FORMAS_TCLE as readonly string[]).includes(forma) || !confirmou) return estado(M.liberacao.erro);
  let r: Awaited<ReturnType<typeof liberarConversa>>;
  try {
    r = await liberarConversa(ctx, patientId, { forma: forma as FormaTcle, confirmou: true });
  } catch (err) {
    registrarFalha('liberar', err, patientId);
    return estado(M.liberacao.falha);
  }
  if (r === 'sem_carimbo') return estado(M.liberacao.semCarimbo, true);
  revalidatePath('/painel', 'layout');
  redirect(r === 'ok' ? comRetorno(patientId, 'ok=liberada') : caminho(patientId));
}

/**
 * US-450 (RN-442): pausa. Pausou → `?ok=pausada`; não liberada, já pausada ou titular inativo → a conversa como está;
 * sem carimbo (CH-D74: a pausa guarda o nome e o CRN) → o texto com o link ao Perfil.
 */
export async function pausarAction(patientId: string): Promise<EstadoDaPausa> {
  const { ctx } = await requireNutri('/painel/mensagens');
  let r: Awaited<ReturnType<typeof pausarConversa>>;
  try {
    r = await pausarConversa(ctx, patientId);
  } catch (err) {
    registrarFalha('pausar', err, patientId);
    return { marca: randomUUID(), erro: M.pausa.falha, semCarimbo: false };
  }
  if (r === 'sem_carimbo') return { marca: randomUUID(), erro: M.pausa.semCarimbo, semCarimbo: true };
  revalidatePath('/painel', 'layout');
  redirect(r === 'ok' ? comRetorno(patientId, 'ok=pausada') : caminho(patientId));
}

/**
 * US-450: retoma, sem novo TCLE. Retomou → `?ok=retomada`; não pausada ou titular inativo → a conversa como está; erro
 * inesperado → `?erro=retomar` ("Não foi possível retomar a conversa. Tente de novo.", CH-D75).
 */
export async function retomarAction(patientId: string): Promise<void> {
  const { ctx } = await requireNutri('/painel/mensagens');
  let r: Awaited<ReturnType<typeof retomarConversa>> | 'falha';
  try {
    r = await retomarConversa(ctx, patientId);
  } catch (err) {
    registrarFalha('retomar', err, patientId);
    r = 'falha';
  }
  revalidatePath('/painel', 'layout');
  redirect(r === 'ok' ? comRetorno(patientId, 'ok=retomada') : r === 'falha' ? comRetorno(patientId, 'erro=retomar') : caminho(patientId));
}

/**
 * Rodada da T8a (I3): o envio com anexo vai à rota do anexo por `fetch`; depois dele, o campo AGUARDA esta action, que refaz
 * a conversa e o menu (revalidatePath do layout) na mesma transição — a lista chega com a mensagem nova antes do foco e da
 * rolagem (um `router.refresh()` solto rolava antes de ela chegar). Não lê nem grava nada.
 */
export async function revalidarConversaAction(): Promise<void> {
  await requireNutri('/painel/mensagens');
  revalidatePath('/painel', 'layout');
}
