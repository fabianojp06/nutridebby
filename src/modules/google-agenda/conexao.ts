import { eq } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { googleAgendaConexoes } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';

/**
 * Plano 29 (spec §4.2): a conexão do Google Agenda vista pela sessão `nutri`. Todas conferem `ctx.role === 'nutri'` ANTES de
 * abrir a transação (RN-600). Nada daqui devolve o token: as projeções não têm a coluna (guarda de chaves, RN-638).
 *
 * CLAUDE.md regra 1 (Plano 29, TN-D45): `lerConexao` é o único leitor novo da tabela `user`, só para o `name` de quem conectou
 * (do próprio tenant e `app_role = 'nutri'`).
 */

export type EstadoNaTela = 'nao_conectado' | 'ativa' | 'reconectar' | 'desconectando';

export type Deps = { db?: Db };

export function soNutri(ctx: TenantContext): void {
  if (ctx.role !== 'nutri') throw new Error('google-agenda: só a sessão nutri');
}

/** Lido depois da troca do código e antes de `calendars.insert` (TN-D69): `ativa` e `desconectando` recusam sem criar agenda. */
export async function estadoAntesDeConectar(ctx: TenantContext, deps: Deps = {}): Promise<'livre' | 'reconectar' | 'conta' | 'ocupado'> {
  soNutri(ctx);
  const [c] = await withTenant(ctx, (tx) => tx.select({ estado: googleAgendaConexoes.estado }).from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, ctx.tenantId)), deps.db ?? getDb());
  if (!c) return 'livre';
  if (c.estado === 'reconectar') return 'reconectar';
  return c.estado === 'ativa' ? 'conta' : 'ocupado';
}

/** O `calendario_id` guardado, para a reconexão reaproveitar a agenda se ela ainda existir (TN-D70). */
export async function calendarioDaConexao(ctx: TenantContext, deps: Deps = {}): Promise<string | null> {
  soNutri(ctx);
  const [c] = await withTenant(ctx, (tx) => tx.select({ id: googleAgendaConexoes.calendarioId }).from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, ctx.tenantId)), deps.db ?? getDb());
  return c?.id ?? null;
}

/** A rota de situação: só o estado e o último envio (sem e-mail nem token). */
export async function situacaoDaConexao(ctx: TenantContext, deps: Deps = {}): Promise<{ estado: EstadoNaTela; ultimoEnvioEm: string | null }> {
  soNutri(ctx);
  const [c] = await withTenant(
    ctx,
    (tx) => tx.select({ estado: googleAgendaConexoes.estado, ultimoEnvioEm: googleAgendaConexoes.ultimoEnvioEm }).from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, ctx.tenantId)),
    deps.db ?? getDb(),
  );
  if (!c) return { estado: 'nao_conectado', ultimoEnvioEm: null };
  return { estado: c.estado, ultimoEnvioEm: c.ultimoEnvioEm ? c.ultimoEnvioEm.toISOString() : null };
}
