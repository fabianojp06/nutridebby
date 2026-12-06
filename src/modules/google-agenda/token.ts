import { eq } from 'drizzle-orm';
import type { Db, Tx } from '@/db/client';
import { googleAgendaConexoes } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { openSecret, sealSecret } from '@/lib/crypto';
import { recordAudit } from '@/modules/plataforma/audit';
import { TEMPO_LIMITE_MS, type EnderecosGoogle } from './constantes';

/**
 * Plano 29 (CS-602, RN-638, TN-D85): o ÚNICO arquivo que lê ou grava `refresh_token_selado` (guarda de grep em
 * `guardas.test.ts`). O refresh token é selado com a finalidade `google-agenda-refresh:{tenantId}` (AES-GCM, como os outros
 * segredos); o access token só vive em memória. Nada daqui vai para log, Sentry ou mensagem de erro.
 */

export const finalidadeDoRefresh = (tenantId: string) => `google-agenda-refresh:${tenantId}`;

export type ResultadoDaGravacao = 'conectado' | 'conta' | 'ocupado';

/**
 * RN-621: grava a conexão do retorno do OAuth sob a trava da linha. Sem linha → INSERT `ativa` (`ON CONFLICT (tenant_id) DO
 * NOTHING`, alvo do `unique`); `reconectar` → reconexão (troca conta, token e agenda); `ativa` → `conta`; `desconectando` →
 * `ocupado`. `outraConta`: a reconexão veio com outro e-mail Google; o gatilho desliga o nome (TN-D82) e aqui vai o registro.
 * `tx` é da sessão `nutri` (o gatilho confere a usuária da sessão).
 */
export async function gravarConexaoComToken(
  tx: Tx,
  d: { tenantId: string; userId: string; email: string; refreshToken: string; calendarioId: string },
): Promise<{ resultado: ResultadoDaGravacao; outraConta: boolean }> {
  const selado = sealSecret(d.refreshToken, finalidadeDoRefresh(d.tenantId));
  const novas = await tx
    .insert(googleAgendaConexoes)
    .values({ tenantId: d.tenantId, conectadoPor: d.userId, googleEmail: d.email, refreshTokenSelado: selado, calendarioId: d.calendarioId, estado: 'ativa' })
    .onConflictDoNothing({ target: googleAgendaConexoes.tenantId })
    .returning({ id: googleAgendaConexoes.id });
  if (novas.length) return { resultado: 'conectado', outraConta: false };

  const [atual] = await tx.select().from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, d.tenantId)).for('update');
  if (!atual) return { resultado: 'ocupado', outraConta: false }; // saiu entre o conflito e a trava: o usuário tenta de novo
  if (atual.estado === 'ativa') return { resultado: 'conta', outraConta: false };
  if (atual.estado === 'desconectando') return { resultado: 'ocupado', outraConta: false };

  const outraConta = atual.googleEmail !== d.email;
  await tx
    .update(googleAgendaConexoes)
    .set({ googleEmail: d.email, refreshTokenSelado: selado, calendarioId: d.calendarioId, estado: 'ativa', motivo: null, falhandoDesde: null, updatedAt: new Date() })
    .where(eq(googleAgendaConexoes.id, atual.id));
  if (outraConta && atual.enviarNome) {
    await recordAudit(tx, { acao: 'alterar', entidade: 'google_agenda', entidadeId: 'enviar_nome:desligado:outra-conta', patientId: null });
  }
  return { resultado: 'conectado', outraConta };
}

type DepsDoToken = { fetch?: typeof fetch; enderecos: EnderecosGoogle; clientId: string; clientSecret: string };

/**
 * Um access token novo. Lê o selado numa transação `worker` curta, fecha, e só então chama o Google (TN-D85, RN-616: nenhuma
 * chamada HTTP com transação aberta). `invalid_grant` → `token_revogado`; qualquer outra falha → `erro_google`.
 */
export async function accessToken(db: Db, tenantId: string, deps: DepsDoToken): Promise<{ token: string } | { erro: 'token_revogado' | 'erro_google' }> {
  const selado = await withTenant(
    { tenantId, role: 'worker' },
    async (tx) => (await tx.select({ s: googleAgendaConexoes.refreshTokenSelado }).from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, tenantId)))[0]?.s ?? null,
    db,
  );
  if (!selado) return { erro: 'erro_google' };
  let refresh: string;
  try {
    refresh = openSecret(selado, finalidadeDoRefresh(tenantId));
  } catch {
    return { erro: 'erro_google' };
  }
  const f = deps.fetch ?? fetch;
  let r: Response;
  try {
    r = await f(deps.enderecos.token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: deps.clientId, client_secret: deps.clientSecret, refresh_token: refresh, grant_type: 'refresh_token' }),
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
  } catch {
    return { erro: 'erro_google' };
  }
  const corpo = (await r.json().catch(() => null)) as { access_token?: unknown; error?: unknown } | null;
  if (r.ok && typeof corpo?.access_token === 'string') return { token: corpo.access_token };
  if (r.status === 400 && corpo?.error === 'invalid_grant') return { erro: 'token_revogado' };
  return { erro: 'erro_google' };
}

/** O refresh token em claro, só para o job de desconexão revogar no Google. Selo que não abre → `null`. */
export async function lerTokenParaRevogar(tx: Tx, tenantId: string): Promise<string | null> {
  const [l] = await tx.select({ s: googleAgendaConexoes.refreshTokenSelado }).from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, tenantId));
  if (!l) return null;
  try {
    return openSecret(l.s, finalidadeDoRefresh(tenantId));
  } catch {
    return null;
  }
}
