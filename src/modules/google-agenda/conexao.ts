import { and, eq, sql } from 'drizzle-orm';
import { fromDrizzle, type PgBoss } from 'pg-boss';
import { getDb, type Db } from '@/db/client';
import { googleAgendaConexoes, user } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { recordAudit } from '@/modules/plataforma/audit';
import { AVISO_NOME_VERSAO, MSG_GOOGLE } from './constantes';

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

export type ConexaoNaTela = {
  estado: EstadoNaTela;
  googleEmail?: string;
  conectadoEm?: string;
  conectadoPor?: { id: string; nome: string };
  enviarNome?: boolean;
  ultimoEnvioEm?: string | null;
  falhandoDesde?: string | null;
  motivo?: 'token_revogado' | 'agenda_apagada' | null;
  /** `conectado_por` é outra usuária do consultório (o texto da agenda antiga na conta dela, RN-620). */
  outraUsuaria?: boolean;
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * A conexão para a tela, SEM o token (a projeção não tem a coluna; teste das chaves, RN-638). O nome de quem conectou vem de
 * `user.name` (regra 1 do CLAUDE.md, TN-D45): só o `name`, do mesmo consultório e com `app_role = 'nutri'`.
 */
export async function lerConexao(ctx: TenantContext, deps: Deps = {}): Promise<ConexaoNaTela> {
  soNutri(ctx);
  const db = deps.db ?? getDb();
  const [c] = await withTenant(
    ctx,
    (tx) =>
      tx
        .select({
          estado: googleAgendaConexoes.estado,
          googleEmail: googleAgendaConexoes.googleEmail,
          conectadoEm: googleAgendaConexoes.conectadoEm,
          conectadoPor: googleAgendaConexoes.conectadoPor,
          enviarNome: googleAgendaConexoes.enviarNome,
          ultimoEnvioEm: googleAgendaConexoes.ultimoEnvioEm,
          falhandoDesde: googleAgendaConexoes.falhandoDesde,
          motivo: googleAgendaConexoes.motivo,
        })
        .from(googleAgendaConexoes)
        .where(eq(googleAgendaConexoes.tenantId, ctx.tenantId)),
    db,
  );
  if (!c) return { estado: 'nao_conectado' };
  const [quem] = await db
    .select({ nome: user.name })
    .from(user)
    .where(and(eq(user.id, c.conectadoPor), eq(user.tenantId, ctx.tenantId), eq(user.appRole, 'nutri')));
  return {
    estado: c.estado,
    googleEmail: c.googleEmail,
    conectadoEm: c.conectadoEm.toISOString(),
    conectadoPor: { id: c.conectadoPor, nome: quem?.nome ?? '' },
    enviarNome: c.enviarNome,
    ultimoEnvioEm: iso(c.ultimoEnvioEm),
    falhandoDesde: iso(c.falhandoDesde),
    motivo: c.motivo,
    outraUsuaria: c.conectadoPor !== ctx.actorUserId,
  };
}

/** Erro com texto próprio da tela (o `?erro=`/o campo mostra a mensagem, nunca outro dado). */
export class ErroDoNome extends Error {
  override name = 'ErroDoNome';
}

/**
 * TN-D52, RN-615: liga ou desliga o primeiro nome nos eventos. A confirmação vale só na transição desligado → ligado e é
 * conferida AQUI, sob a trava da linha (RNF-607: o JavaScript da tela é só conveniência). Sem mudança, não grava nada. Ligar e
 * desligar vão ao histórico (`enviar_nome:ligado:aviso-1` / `enviar_nome:desligado`), a prova da instrução da controladora.
 */
export async function salvarNome(ctx: TenantContext, o: { ligar: boolean; confirmar: boolean }, deps: Deps = {}): Promise<'ligado' | 'desligado' | 'sem_mudanca'> {
  soNutri(ctx);
  return withTenant(
    ctx,
    async (tx) => {
      const [c] = await tx.select().from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, ctx.tenantId)).for('update');
      if (!c || c.estado === 'desconectando') throw new Error('google-agenda: sem conexão para mudar');
      if (c.enviarNome === o.ligar) return 'sem_mudanca';
      if (o.ligar && !o.confirmar) throw new ErroDoNome(MSG_GOOGLE.erroConfirmarNome);
      await tx.update(googleAgendaConexoes).set({ enviarNome: o.ligar, updatedAt: new Date() }).where(eq(googleAgendaConexoes.id, c.id));
      await recordAudit(tx, {
        acao: 'alterar',
        entidade: 'google_agenda',
        entidadeId: o.ligar ? `enviar_nome:ligado:${AVISO_NOME_VERSAO}` : 'enviar_nome:desligado',
        patientId: null,
      });
      return o.ligar ? 'ligado' : 'desligado';
    },
    deps.db ?? getDb(),
  );
}

/** "Enviar agora": enfileira a varredura do consultório (um job por vez: `singletonKey` = tenantId). Só com a conexão `ativa`. */
export async function pedirEnvio(ctx: TenantContext, deps: { boss: PgBoss; db?: Db }): Promise<void> {
  soNutri(ctx);
  await withTenant(
    ctx,
    async (tx) => {
      const [c] = await tx.select({ estado: googleAgendaConexoes.estado }).from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, ctx.tenantId));
      if (c?.estado !== 'ativa') return;
      await deps.boss.send('google-agenda', { tenantId: ctx.tenantId }, { singletonKey: ctx.tenantId, db: fromDrizzle(tx, sql) });
    },
    deps.db ?? getDb(),
  );
}

/**
 * RN-620: leva `ativa` ou `reconectar` a `desconectando` e enfileira o job que apaga a agenda no Google e a conexão. O UPDATE
 * e o job vão na mesma transação, sob a trava da linha (a reconexão do retorno espera: ou termina `ativa` e a desconexão vem
 * depois, ou recebe `ocupado`).
 */
export async function pedirDesconexao(ctx: TenantContext, deps: { boss: PgBoss; db?: Db }): Promise<void> {
  soNutri(ctx);
  await withTenant(
    ctx,
    async (tx) => {
      const [c] = await tx.select().from(googleAgendaConexoes).where(eq(googleAgendaConexoes.tenantId, ctx.tenantId)).for('update');
      if (!c || (c.estado !== 'ativa' && c.estado !== 'reconectar')) return;
      await tx.update(googleAgendaConexoes).set({ estado: 'desconectando', motivo: null, updatedAt: new Date() }).where(eq(googleAgendaConexoes.id, c.id));
      await deps.boss.send('google-agenda-desconectar', { tenantId: ctx.tenantId }, { singletonKey: ctx.tenantId, db: fromDrizzle(tx, sql) });
    },
    deps.db ?? getDb(),
  );
}
