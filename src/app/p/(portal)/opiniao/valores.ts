import { unstable_rethrow } from 'next/navigation';
import type { MostrarComo } from '@/db/schema/site';

/** O que o formulário da opinião mostra e devolve no erro (RN-575: os valores digitados voltam; nada volta ao padrão). */
export type ValoresDaOpiniao = { nota: string; comentario: string; autorizar: boolean; mostrarComo: MostrarComo };

/** Lê o formulário (puro: a ação no servidor e a recusa da rede no cliente usam a mesma leitura). */
export function valoresDoFormulario(fd: FormData): ValoresDaOpiniao {
  const texto = (k: string) => {
    const v = fd.get(k);
    return typeof v === 'string' ? v : '';
  };
  return { nota: texto('nota'), comentario: texto('comentario'), autorizar: fd.get('autorizar') === 'on', mostrarComo: texto('mostrarComo') === 'iniciais' ? 'iniciais' : 'anonimo' };
}

type Estado = { ok?: string; erros?: Partial<Record<'nota' | 'comentario' | 'geral', string>>; valores?: ValoresDaOpiniao };

/**
 * US-565 ("Quando a rede falha"): a ação do servidor que não volta (rede, sessão caída no meio) vira a mensagem de falha
 * com o que foi digitado de volta, em vez de derrubar a tela (o error.tsx perderia o texto). O redirect do Next (sessão
 * caída, termo novo, outro consultório) segue o caminho dele (`unstable_rethrow`, como em `plano/ia/conversa.tsx`).
 */
export function comRecusaDaRede<E extends Estado>(acao: (anterior: E, fd: FormData) => Promise<E>, falhou: string) {
  return async (anterior: E, fd: FormData): Promise<E> => {
    try {
      return await acao(anterior, fd);
    } catch (e) {
      unstable_rethrow(e);
      return { erros: { geral: falhou }, valores: valoresDoFormulario(fd) } as E;
    }
  };
}
