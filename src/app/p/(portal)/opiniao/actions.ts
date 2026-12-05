'use server';
import { revalidatePath } from 'next/cache';
import { requirePaciente } from '@/lib/paciente-session';
import { TELA_DA_OPINIAO, TELA_TERMO_PENDENTE, type RetornoDaOpiniao } from '@/modules/site/constantes';
import { alterarOpiniao, apagarOpiniao, enviarOpiniao, OpiniaoError, retirarAutorizacao, type CampoDaOpiniao, type EntradaDaOpiniao } from '@/modules/site/opinioes';
import { valoresDoFormulario, type ValoresDaOpiniao } from './valores';

/**
 * `ok`: o retorno que a tela mostra (`?ok=`); `erros` + `valores`: a recusa, com o que foi digitado de volta (RN-575: o
 * formulário não volta ao padrão).
 */
export type OpiniaoState = { ok?: RetornoDaOpiniao; erros?: Partial<Record<CampoDaOpiniao, string>>; valores?: ValoresDaOpiniao };

const TELA = TELA_DA_OPINIAO;

const entrada = (v: ValoresDaOpiniao, fd: FormData): EntradaDaOpiniao => ({
  nota: v.nota,
  comentario: v.comentario,
  autorizar: v.autorizar,
  mostrarComo: v.mostrarComo,
  versao: fd.get('versao'),
  manter: fd.get('manter'),
});

/**
 * Plano 28 (US-565, US-566): as ações do portal. O paciente vem da sessão (`requirePaciente`), nunca do formulário; a recusa
 * do módulo (`OpiniaoError`, já sem o texto em caso de falha do banco, regra 3) volta como estado. Outro erro sobe.
 */
async function executar(fd: FormData | null, fn: (e: EntradaDaOpiniao) => Promise<RetornoDaOpiniao>): Promise<OpiniaoState> {
  const valores = fd ? valoresDoFormulario(fd) : undefined;
  try {
    const ok = await fn(valores && fd ? entrada(valores, fd) : ({} as EntradaDaOpiniao));
    revalidatePath(TELA);
    revalidatePath(TELA_TERMO_PENDENTE);
    return { ok };
  } catch (e) {
    if (e instanceof OpiniaoError) return { erros: e.erros, valores };
    throw e;
  }
}

/** Enviar e alterar exigem o termo do app aceito (como todo o portal); `requirePaciente` leva ao termo. */
export async function enviarOpiniaoAction(_: OpiniaoState, fd: FormData): Promise<OpiniaoState> {
  const { ctx } = await requirePaciente(TELA);
  return executar(fd, async (e) => {
    await enviarOpiniao(ctx, e);
    return 'enviada';
  });
}

export async function alterarOpiniaoAction(_: OpiniaoState, fd: FormData): Promise<OpiniaoState> {
  const { ctx } = await requirePaciente(TELA);
  return executar(fd, (e) => alterarOpiniao(ctx, e));
}

/**
 * Retirar e apagar valem também com o termo do app pendente (normas I-2 da T7; LGPD, art. 8º, § 5º: revogação por
 * procedimento gratuito e facilitado). Só estas duas ações e a visão mínima usam `permitirTermoPendente` (guarda em
 * `src/app/p/termo-pendente.test.ts`).
 */
export async function retirarAutorizacaoAction(): Promise<OpiniaoState> {
  const { ctx } = await requirePaciente(TELA, { permitirTermoPendente: true });
  return executar(null, async () => {
    await retirarAutorizacao(ctx);
    return 'retirada';
  });
}

export async function apagarOpiniaoAction(): Promise<OpiniaoState> {
  const { ctx } = await requirePaciente(TELA, { permitirTermoPendente: true });
  return executar(null, async () => {
    await apagarOpiniao(ctx);
    return 'apagada';
  });
}
