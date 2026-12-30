import type { ReactNode } from 'react';
import type { PropsDaSecao } from './secao';

/**
 * Troca de plano (E3-05, Task 7): vazio até a trilha preenchê-lo. A página `/conta/pagamento` (só da Task 5) o chama como função
 * (`await SecaoTroca(props)`), então ele pode virar assíncrono e ler o que precisar sem mudar a página.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function SecaoTroca(_props: PropsDaSecao): Promise<ReactNode> {
  return null;
}
