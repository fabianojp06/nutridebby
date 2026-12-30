import type { ReactNode } from 'react';
import type { PropsDaSecao } from './secao';

/**
 * Renovação e cancelamento (E3-06, Task 8): vazio até a trilha preenchê-lo. A página `/conta/pagamento` (só da Task 5) o chama como função
 * (`await SecaoRenovacao(props)`), então ele pode virar assíncrono e ler o que precisar sem mudar a página.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function SecaoRenovacao(_props: PropsDaSecao): Promise<ReactNode> {
  return null;
}
