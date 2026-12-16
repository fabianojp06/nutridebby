import type { Pool } from 'pg';
import { camposDoErro, logger } from '@/lib/logger';

/**
 * Conexão com o banco que cai (o Postgres reiniciou, a rede caiu): o `pg` emite `error` no pool, quando a conexão
 * estava ociosa, ou no próprio cliente, quando estava emprestada. Sem ninguém escutando, o Node derruba o processo
 * inteiro (achado de 16/12/2026: reiniciar o `nutri_db` derrubava o app). Com os ouvintes, a conexão morta sai do
 * pool, a consulta em andamento falha para quem a fez e a próxima abre uma conexão nova.
 *
 * Regra 3: só `camposDoErro` vai ao log. O erro cru do pg leva o cliente pendurado (`err.client`), com a senha da
 * conexão.
 */
export function protegerPool(pool: Pool, nome: string): Pool {
  pool.on('error', (err) => logger.warn({ ...camposDoErro(err), pool: nome }, 'conexão ociosa com o banco caiu; o pool abre outra'));
  // O erro do cliente emprestado também chega à consulta em andamento (ou à próxima, que falha); aqui só não deixa cair o processo.
  pool.on('connect', (cliente) => {
    cliente.on('error', () => undefined);
  });
  return pool;
}
