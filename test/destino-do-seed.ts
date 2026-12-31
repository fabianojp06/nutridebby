/**
 * Trava do `pnpm e2e:seed` (BB-13): o seed grava contas de senha pública (uma delas de admin, com o TOTP do repositório) e
 * conteúdo fictício, então só roda em banco local ou no do CI (serviço `postgres`). Pura: decide sem abrir conexão. O critério
 * é o do `scripts/sessao-paralela.sh`: o `pg` deixa a query da URL sobrescrever host, porta e usuário, por isso só `sslmode`
 * passa. O erro diz o nome da variável, nunca o valor.
 */
const VARIAVEIS = ['DATABASE_URL', 'DATABASE_URL_MIGRATOR'] as const;
const HOSTS = ['localhost', '127.0.0.1', 'postgres'];

function destino(nome: (typeof VARIAVEIS)[number], valor: string | undefined): string {
  const recusar = (motivo: string): never => {
    throw new Error(`Seed E2E: ${nome} ${motivo}. Nada foi gravado.`);
  };
  if (!valor) return recusar('é obrigatória');
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    return recusar('não é uma URL válida');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return recusar('não é uma URL do Postgres');
  if (!HOSTS.includes(url.hostname)) return recusar(`não aponta para um banco local (${HOSTS.join(', ')})`);
  for (const chave of url.searchParams.keys()) if (chave !== 'sslmode') return recusar('tem parâmetro na query além de sslmode');
  if (url.pathname.length < 2) return recusar('não diz o banco');
  return `${url.hostname}:${url.port || '5432'}${url.pathname}`;
}

export function exigirBancoDoSeed(env: Record<string, string | undefined>): { urlDoDono: string } {
  const [app, dono] = VARIAVEIS.map((nome) => destino(nome, env[nome]));
  if (app !== dono) throw new Error('Seed E2E: DATABASE_URL e DATABASE_URL_MIGRATOR apontam para bancos diferentes. Nada foi gravado.');
  return { urlDoDono: env.DATABASE_URL_MIGRATOR! };
}
