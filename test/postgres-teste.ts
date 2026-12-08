import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Wait } from 'testcontainers';

// Runner próprio (docs/operacao/runner-proprio.md): o Docker do CI é rootless, e a porta publicada de um contêiner só
// existe do lado do host, onde o job não chega (de propósito). Com NUTRI_CI_REDE_DIRETA=1 o job, ligado à rede bridge,
// fala direto com o IP do contêiner na porta interna; a espera vira só o healthcheck (o padrão também testa a porta
// publicada). Fora do runner próprio, nada muda.
const REDE_DIRETA = process.env.NUTRI_CI_REDE_DIRETA === '1';

export function novoPostgres(): PostgreSqlContainer {
  const container = new PostgreSqlContainer('postgres:16-alpine');
  return REDE_DIRETA ? container.withWaitStrategy(Wait.forHealthCheck()) : container;
}

export function uriDoPostgres(container: StartedPostgreSqlContainer): string {
  const uri = container.getConnectionUri();
  if (!REDE_DIRETA) return uri;
  const direta = new URL(uri);
  direta.hostname = container.getIpAddress('bridge');
  direta.port = '5432';
  return direta.toString();
}

/** A mesma URL (usuário, senha, host e porta) apontando para outro banco do cluster — `postgres` para CREATE/DROP DATABASE. */
export function urlDoBanco(ownerUrl: string, nome: string): string {
  const u = new URL(ownerUrl);
  u.pathname = `/${nome}`;
  return u.toString();
}

/**
 * Teto de `statement_timeout` do papel da aplicação (`nutri_app`) no Postgres de teste. Medido em 08/12/2026 (src/db,
 * src/modules/questionarios, agenda, alimentos, google-agenda, isolamento; `log_min_duration_statement` no papel): a maior
 * consulta legítima levou 2,2 s (um `commit`) e as demais ficaram abaixo de 1,1 s. 60 s é 27x isso, cobre o steal de CPU
 * do CI e ainda estoura antes do `hookTimeout` (120 s) e do limite do job: o 57014 chega com o `afterAll` ainda vivo.
 */
export const STATEMENT_TIMEOUT_APP = '60s';

/** `ALTER ROLE nutri_app SET statement_timeout`: vale para as conexões novas, em qualquer banco do cluster (inclusive os clones de test/ddl.ts). */
export async function aplicarStatementTimeoutDoApp(owner: { query: (sql: string) => Promise<unknown> }, valor: string): Promise<void> {
  if (!/^\d+(ms|s|min)?$/.test(valor)) throw new Error(`statement_timeout inválido: ${valor}`);
  await owner.query(`ALTER ROLE nutri_app SET statement_timeout = '${valor}'`);
}
