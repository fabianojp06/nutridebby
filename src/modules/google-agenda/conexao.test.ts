import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { makeDb } from '../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { ErroDoNome, estadoAntesDeConectar, lerConexao, pedirDesconexao, pedirEnvio, salvarNome, situacaoDaConexao } from './conexao';
import { MSG_GOOGLE } from './constantes';
import { gravarConexaoComToken } from './token';

/** Plano 29 (T8b, RN-615, RN-620, TN-D44, TN-D52): a conexão vista pela sessão nutri, contra o banco de verdade. */
const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());

const worker = (T: { tenantId: string }) => ({ tenantId: T.tenantId, role: 'worker' as const });
const conectar = (T: TenantDeTeste, o: { email?: string } = {}) =>
  withTenant(T.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: T.tenantId, userId: T.nutriId, email: o.email ?? 'debby@gmail.com', refreshToken: 'refresh-secreto', calendarioId: 'cal-1' }), app.db);
const boss = () => ({ send: vi.fn(async () => 'job-id') }) as unknown as PgBoss & { send: ReturnType<typeof vi.fn> };
const linha = async (T: { tenantId: string }) =>
  (await withTenant(worker(T), (tx) => tx.execute(sql`select * from google_agenda_conexoes where tenant_id = ${T.tenantId}`), app.db)).rows[0] as Record<string, unknown> | undefined;
const historico = async (T: TenantDeTeste) =>
  (await withTenant(T.ctx, (tx) => tx.execute(sql`select acao, entidade_id from audit_log where entidade = 'google_agenda' and tenant_id = ${T.tenantId} order by criado_em`), app.db)).rows as { acao: string; entidade_id: string }[];

describe('lerConexao e situação', () => {
  it('sem conexão → nao_conectado; com ela, a projeção sem token, com "Conectado por {nome}" de uma nutricionista do consultório', async () => {
    const T = await novoTenant(app.db, 'Debby Silva');
    expect(await lerConexao(T.ctx, { db: app.db })).toEqual({ estado: 'nao_conectado' });
    expect(await situacaoDaConexao(T.ctx, { db: app.db })).toEqual({ estado: 'nao_conectado', ultimoEnvioEm: null });
    await conectar(T);
    const c = await lerConexao(T.ctx, { db: app.db });
    expect(Object.keys(c).sort()).toEqual(['conectadoEm', 'conectadoPor', 'enviarNome', 'estado', 'falhandoDesde', 'googleEmail', 'motivo', 'outraUsuaria', 'ultimoEnvioEm']);
    expect(JSON.stringify(c)).not.toMatch(/refresh|selado|v1\./i);
    expect(c).toMatchObject({ estado: 'ativa', googleEmail: 'debby@gmail.com', conectadoPor: { id: T.nutriId, nome: 'Debby Silva' }, enviarNome: false, outraUsuaria: false, ultimoEnvioEm: null });
    expect(Object.keys(await situacaoDaConexao(T.ctx, { db: app.db })).sort()).toEqual(['estado', 'ultimoEnvioEm']);
  });

  it('outraUsuaria quando quem conectou é outra nutricionista do consultório, e o nome dela vem de user.name', async () => {
    const T = await novoTenant(app.db, 'Debby Silva');
    const colega = randomUUID();
    await app.db.insert(user).values({ id: colega, name: 'Colega Souza', email: `colega-${colega.slice(0, 8)}@teste.dev`, appRole: 'nutri', tenantId: T.tenantId });
    await withTenant({ ...T.ctx, actorUserId: colega }, (tx) => gravarConexaoComToken(tx, { tenantId: T.tenantId, userId: colega, email: 'colega@gmail.com', refreshToken: 'r', calendarioId: 'cal-1' }), app.db);
    const c = await lerConexao(T.ctx, { db: app.db });
    expect(c.outraUsuaria).toBe(true);
    expect(c.conectadoPor).toEqual({ id: colega, nome: 'Colega Souza' });
    expect((await lerConexao({ ...T.ctx, actorUserId: colega }, { db: app.db })).outraUsuaria).toBe(false);
  });

  it('estadoAntesDeConectar: livre, conta (ativa), reconectar e ocupado (desconectando)', async () => {
    const T = await novoTenant(app.db);
    expect(await estadoAntesDeConectar(T.ctx, { db: app.db })).toBe('livre');
    await conectar(T);
    expect(await estadoAntesDeConectar(T.ctx, { db: app.db })).toBe('conta');
    await withTenant(worker(T), (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'reconectar', motivo = 'token_revogado' where tenant_id = ${T.tenantId}`), app.db);
    expect(await estadoAntesDeConectar(T.ctx, { db: app.db })).toBe('reconectar');
    await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'desconectando' where tenant_id = ${T.tenantId}`), app.db);
    expect(await estadoAntesDeConectar(T.ctx, { db: app.db })).toBe('ocupado');
  });

  it('sessão sem nutri (recepcao, worker, publico) recusa antes de abrir a transação (RN-600)', async () => {
    const T = await novoTenant(app.db);
    for (const role of ['recepcao', 'worker', 'publico'] as const) {
      const ctx = { ...T.ctx, role };
      await expect(lerConexao(ctx, { db: app.db })).rejects.toThrow('google-agenda: só a sessão nutri');
      await expect(salvarNome(ctx, { ligar: true, confirmar: true }, { db: app.db })).rejects.toThrow('google-agenda: só a sessão nutri');
      await expect(pedirDesconexao(ctx, { boss: boss(), db: app.db })).rejects.toThrow('google-agenda: só a sessão nutri');
      await expect(pedirEnvio(ctx, { boss: boss(), db: app.db })).rejects.toThrow('google-agenda: só a sessão nutri');
      await expect(situacaoDaConexao(ctx, { db: app.db })).rejects.toThrow('google-agenda: só a sessão nutri');
    }
  });
});

describe('salvarNome (RN-615, TN-D52)', () => {
  it('desligado → ligado sem confirmar: erro e nada grava; com confirmar: ligado e histórico enviar_nome:ligado:aviso-1', async () => {
    const T = await novoTenant(app.db);
    await conectar(T);
    await expect(salvarNome(T.ctx, { ligar: true, confirmar: false }, { db: app.db })).rejects.toBeInstanceOf(ErroDoNome);
    await expect(salvarNome(T.ctx, { ligar: true, confirmar: false }, { db: app.db })).rejects.toThrow(MSG_GOOGLE.erroConfirmarNome);
    expect((await linha(T))!.enviar_nome).toBe(false);
    expect(await historico(T)).toEqual([]);
    expect(await salvarNome(T.ctx, { ligar: true, confirmar: true }, { db: app.db })).toBe('ligado');
    const l = (await linha(T))!;
    expect(l.enviar_nome).toBe(true);
    expect(l.enviar_nome_alterado_por).toBe(T.nutriId);
    expect(await historico(T)).toEqual([{ acao: 'alterar', entidade_id: 'enviar_nome:ligado:aviso-1' }]);
  });

  it('ligado → ligado: sem_mudanca, sem gravar nada (nem pedir a confirmação); desligar grava enviar_nome:desligado', async () => {
    const T = await novoTenant(app.db);
    await conectar(T);
    await salvarNome(T.ctx, { ligar: true, confirmar: true }, { db: app.db });
    const antes = (await linha(T))!.updated_at;
    expect(await salvarNome(T.ctx, { ligar: true, confirmar: false }, { db: app.db })).toBe('sem_mudanca');
    expect((await linha(T))!.updated_at).toEqual(antes);
    expect((await historico(T)).length).toBe(1);
    expect(await salvarNome(T.ctx, { ligar: false, confirmar: false }, { db: app.db })).toBe('desligado');
    expect((await historico(T)).map((h) => h.entidade_id)).toEqual(['enviar_nome:ligado:aviso-1', 'enviar_nome:desligado']);
  });

  it('sem conexão ou desconectando não muda o nome', async () => {
    const T = await novoTenant(app.db);
    await expect(salvarNome(T.ctx, { ligar: true, confirmar: true }, { db: app.db })).rejects.toThrow('sem conexão');
    await conectar(T);
    await withTenant(T.ctx, (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'desconectando' where tenant_id = ${T.tenantId}`), app.db);
    await expect(salvarNome(T.ctx, { ligar: true, confirmar: true }, { db: app.db })).rejects.toThrow('sem conexão');
  });
});

describe('pedirDesconexao e pedirEnvio (RN-620)', () => {
  it('ativa e reconectar vão a desconectando e enfileiram o job; sem conexão ou já desconectando não fazem nada', async () => {
    const T = await novoTenant(app.db);
    const b0 = boss();
    await pedirDesconexao(T.ctx, { boss: b0, db: app.db });
    expect(b0.send).not.toHaveBeenCalled();
    await conectar(T);
    const b1 = boss();
    await pedirDesconexao(T.ctx, { boss: b1, db: app.db });
    expect(b1.send.mock.calls[0]!.slice(0, 2)).toEqual(['google-agenda-desconectar', { tenantId: T.tenantId }]);
    expect((await linha(T))!.estado).toBe('desconectando');
    const b2 = boss();
    await pedirDesconexao(T.ctx, { boss: b2, db: app.db });
    expect(b2.send).not.toHaveBeenCalled();

    const R = await novoTenant(app.db);
    await conectar(R);
    await withTenant(worker(R), (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'reconectar', motivo = 'agenda_apagada' where tenant_id = ${R.tenantId}`), app.db);
    const b3 = boss();
    await pedirDesconexao(R.ctx, { boss: b3, db: app.db });
    expect(b3.send).toHaveBeenCalledTimes(1);
    expect(await linha(R)).toMatchObject({ estado: 'desconectando', motivo: null });
  });

  it('pedirEnvio enfileira com singletonKey = tenantId só com a conexão ativa', async () => {
    const T = await novoTenant(app.db);
    const b = boss();
    await pedirEnvio(T.ctx, { boss: b, db: app.db });
    expect(b.send).not.toHaveBeenCalled();
    await conectar(T);
    await pedirEnvio(T.ctx, { boss: b, db: app.db });
    expect(b.send.mock.calls[0]!.slice(0, 2)).toEqual(['google-agenda', { tenantId: T.tenantId }]);
    expect(b.send.mock.calls[0]![2]).toMatchObject({ singletonKey: T.tenantId });
  });

  it('intercalação: o retorno do OAuth e a desconexão ao mesmo tempo terminam em desconectando (retorno = ocupado), nunca ativa com o token novo apagado', async () => {
    const T = await novoTenant(app.db);
    await conectar(T);
    await withTenant(worker(T), (tx) => tx.execute(sql`update google_agenda_conexoes set estado = 'reconectar', motivo = 'token_revogado' where tenant_id = ${T.tenantId}`), app.db);
    let liberar!: () => void;
    let entrou!: () => void;
    const dentro = new Promise<void>((r) => (entrou = r));
    const barreira = new Promise<void>((r) => (liberar = r));
    // a desconexão segura a trava da linha (FOR UPDATE) até a barreira abrir
    const lento = { send: vi.fn(async () => { entrou(); await barreira; return 'id'; }) } as unknown as PgBoss;
    const desconexao = pedirDesconexao(T.ctx, { boss: lento, db: app.db });
    await dentro;
    let retornoTerminou = false;
    const retorno = withTenant(T.ctx, (tx) => gravarConexaoComToken(tx, { tenantId: T.tenantId, userId: T.nutriId, email: 'debby@gmail.com', refreshToken: 'novo', calendarioId: 'cal-2' }), app.db).then((r) => {
      retornoTerminou = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 400));
    expect(retornoTerminou).toBe(false); // esperando a trava
    liberar();
    await desconexao;
    expect((await retorno).resultado).toBe('ocupado');
    expect(await linha(T)).toMatchObject({ estado: 'desconectando', calendario_id: 'cal-1' });
  });
});
