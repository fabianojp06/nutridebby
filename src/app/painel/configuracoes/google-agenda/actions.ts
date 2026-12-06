'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getEnv } from '@/env';
import { getBoss } from '@/jobs/boss';
import { requireNutri } from '@/lib/tenant-session';
import { credenciaisDoGoogle } from '@/modules/google-agenda/ambiente';
import { MSG_GOOGLE } from '@/modules/google-agenda/constantes';
import { ErroDoNome, pedirDesconexao, pedirEnvio, salvarNome } from '@/modules/google-agenda/conexao';
import { comOk, TELA_DO_GOOGLE } from './url';

/** O formulário do nome: erro junto da caixa e o que foi marcado (React 19 zera o formulário depois da action, SUS-108). */
export type NomeState = { erro?: string; valores?: { nome: boolean; confirmar: boolean }; envio?: number };

const disponivel = () => credenciaisDoGoogle(getEnv()) !== null;

/** RN-615, TN-D52, RNF-607: a confirmação é conferida no servidor, sob a trava da linha, só na transição desligado → ligado. */
export async function salvarNomeAction(prev: NomeState, fd: FormData): Promise<NomeState> {
  const { ctx } = await requireNutri(TELA_DO_GOOGLE);
  const nome = fd.get('nome') === 'on';
  const confirmar = fd.get('confirmar') === 'sim';
  if (!disponivel()) redirect(TELA_DO_GOOGLE);
  let r: Awaited<ReturnType<typeof salvarNome>>;
  try {
    r = await salvarNome(ctx, { ligar: nome, confirmar });
  } catch (e) {
    if (e instanceof ErroDoNome) return { erro: MSG_GOOGLE.erroConfirmarNome, valores: { nome, confirmar }, envio: Math.max(Date.now(), (prev.envio ?? 0) + 1) };
    throw e;
  }
  revalidatePath(TELA_DO_GOOGLE);
  redirect(r === 'sem_mudanca' ? TELA_DO_GOOGLE : comOk(r === 'ligado' ? 'nome-ligado' : 'nome-desligado'));
}

/** "Enviar agora": enfileira a varredura; a tela consulta a situação até o último envio mudar. */
export async function enviarAgoraAction(): Promise<void> {
  const { ctx } = await requireNutri(TELA_DO_GOOGLE);
  if (!disponivel()) redirect(TELA_DO_GOOGLE);
  await pedirEnvio(ctx, { boss: await getBoss() });
  redirect(comOk('enviando'));
}

/** "Desconectar": `desconectando` + o job (RN-620); a tela fica no progresso até a conexão sumir. */
export async function desconectarAction(): Promise<void> {
  const { ctx } = await requireNutri(TELA_DO_GOOGLE);
  await pedirDesconexao(ctx, { boss: await getBoss() });
  revalidatePath(TELA_DO_GOOGLE);
  redirect(comOk('desconectando'));
}
