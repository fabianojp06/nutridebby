import { and, eq } from 'drizzle-orm';
import type { Db } from '@/db/client';
import { googleAgendaConexoes, googleAgendaEventos } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { criarApi } from './api';
import type { EnderecosGoogle } from './constantes';
import { revogar } from './oauth';
import { accessToken, lerTokenParaRevogar } from './token';

/**
 * Plano 29 (RN-620, RN-630, TN-D44): a desconexão, SÓ no worker (RN-639). Três passos, com o estado conferido sob trava:
 * (1) transação curta: `desconectando`? lê o `calendario_id` e o token; (2) SEM transação: apaga a agenda no Google e
 * revoga o token; (3) transação: trava a conexão `FOR UPDATE` e apaga só se ainda for `desconectando` DA MESMA agenda, e só
 * então os eventos. Roda mesmo com o consultório suspenso. Log só com `tenantId` e o código (nunca token nem e-mail).
 */
export async function desconectarTenant(
  d: { tenantId: string },
  deps: {
    db: Db;
    fetch?: typeof fetch;
    enderecos: EnderecosGoogle;
    /** Sem as credenciais do ambiente não há como falar com o Google: só o passo 3. */
    credenciais: { clientId: string; clientSecret: string } | null;
    /** A última tentativa faz o passo 3 mesmo com o Google fora do ar. */
    ultimaTentativa: boolean;
  },
): Promise<'apagada' | 'nada' | 'tentar_de_novo'> {
  const { tenantId } = d;
  const ctx = { tenantId, role: 'worker' as const };
  const lido = await withTenant(
    ctx,
    async (tx) => {
      const [c] = await tx.select({ estado: googleAgendaConexoes.estado, calendarioId: googleAgendaConexoes.calendarioId }).from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, tenantId));
      if (!c || c.estado !== 'desconectando') return null;
      return { calendarioId: c.calendarioId, token: await lerTokenParaRevogar(tx, tenantId) };
    },
    deps.db,
  );
  if (!lido) return 'nada';

  let falhouNoGoogle = false;
  if (deps.credenciais) {
    // sem transação aberta: o access token vem da renovação, depois a agenda é apagada e só então o token é revogado
    const t = await accessToken(deps.db, tenantId, { fetch: deps.fetch, enderecos: deps.enderecos, ...deps.credenciais });
    if ('token' in t) {
      const r = await criarApi({ fetch: deps.fetch, enderecos: deps.enderecos, accessToken: t.token }).apagarAgenda(lido.calendarioId);
      if (r !== 'ok' && r.erro !== 'token_revogado') falhouNoGoogle = true;
    } else if (t.erro === 'erro_google') {
      falhouNoGoogle = true; // token_revogado: o acesso já foi retirado, não há o que apagar nem revogar
    }
    if (!falhouNoGoogle && lido.token && !('erro' in t && t.erro === 'token_revogado')) {
      try {
        await revogar({ token: lido.token, enderecos: deps.enderecos, fetch: deps.fetch });
      } catch {
        falhouNoGoogle = true;
      }
    }
  }
  if (falhouNoGoogle && !deps.ultimaTentativa) {
    logger.warn({ tenantId, codigo: 'google_fora' }, 'google agenda: desconexão vai tentar de novo');
    return 'tentar_de_novo';
  }

  const apagada = await withTenant(
    ctx,
    async (tx) => {
      await tx.select({ id: googleAgendaConexoes.id }).from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, tenantId)).for('update');
      const saiu = await tx
        .delete(googleAgendaConexoes)
        .where(and(eq(googleAgendaConexoes.tenantId, tenantId), eq(googleAgendaConexoes.estado, 'desconectando'), eq(googleAgendaConexoes.calendarioId, lido.calendarioId)))
        .returning({ id: googleAgendaConexoes.id });
      if (!saiu.length) return false;
      await tx.delete(googleAgendaEventos).where(eq(googleAgendaEventos.tenantId, tenantId));
      return true;
    },
    deps.db,
  );
  logger.info({ tenantId, resultado: apagada ? 'apagada' : 'nada', falhouNoGoogle }, 'google agenda: desconexão');
  return apagada ? 'apagada' : 'nada';
}
