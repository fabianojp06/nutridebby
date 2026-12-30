import type { ReactNode } from 'react';
import type { PropsDaSecao } from './secao';

/**
 * Histórico de cobranças e notas fiscais (E3-07, Task 9): vazio até a trilha preenchê-lo. A página `/conta/pagamento` (só da Task 5) o chama como função
 * (`await Historico(props)`), então ele pode virar assíncrono e ler o que precisar sem mudar a página.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function Historico(_props: PropsDaSecao): Promise<ReactNode> {
  return null;
}
