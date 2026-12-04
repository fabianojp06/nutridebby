import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../test/pacientes';

/**
 * Plano 29, T3 (US-600, RN-600, RN-606): as actions de Tarefas com o banco de verdade. Toda ação que muda tarefa chama
 * `revalidatePath('/painel', 'layout')` (o contador do menu); a sessão vem de `requireNutri` (sem ela, nada chega ao
 * módulo); erro inesperado de gravação vira `MSG_TAREFAS.erroGeral`, sem o título no log (regra 3).
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown }, recusar: false }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({
  requireNutri: vi.fn(async () => {
    // a sessão de outro papel (paciente, admin, a recepção do Plano 26) é desviada antes de qualquer coisa
    if (sessao.recusar) throw new Error('redirect /entrar');
    return sessao.atual;
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock('@/modules/tarefas/tarefas', async (orig) => {
  const m = await orig<typeof import('@/modules/tarefas/tarefas')>();
  return {
    ...m,
    criarTarefa: vi.fn(m.criarTarefa),
    atualizarTarefa: vi.fn(m.atualizarTarefa),
    concluirTarefa: vi.fn(m.concluirTarefa),
    reabrirTarefa: vi.fn(m.reabrirTarefa),
    excluirTarefa: vi.fn(m.excluirTarefa),
  };
});

const { concluirTarefaAction, criarTarefaAction, excluirTarefaAction, reabrirTarefaAction, salvarTarefaAction } = await import('./actions');
const { closeDb } = await import('@/db/client');
const { DbError } = await import('@/db/errors');
const { logger } = await import('@/lib/logger');
const tarefas = await import('@/modules/tarefas/tarefas');
const { MSG_TAREFAS: M } = await import('@/modules/tarefas/constantes');
const { revalidatePath } = await import('next/cache');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});
beforeEach(() => {
  vi.clearAllMocks();
  sessao.recusar = false;
});

async function entrar(): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
  return T;
}
const formulario = (campos: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
};
/** O destino do redirect (a action termina com redirect); falha se a action devolveu um estado. */
const destino = (p: Promise<unknown>) =>
  p.then(
    (r) => {
      throw new Error(`devia redirecionar: ${JSON.stringify(r)}`);
    },
    (e: Error) => e.message.replace(/^redirect /, ''),
  );
const ler = async (id: string) => (await owner.pool.query('select titulo, concluida_em, patient_id from tarefas where id = $1', [id])).rows[0];
const revalidouOLayout = () => expect(revalidatePath).toHaveBeenCalledWith('/painel', 'layout');

describe('actions de Tarefas (RN-606: revalidatePath do layout em toda ação que muda tarefa)', () => {
  it('criar: grava, revalida o layout e volta à lista com "?ok=criada" e um envio novo', async () => {
    const T = await entrar();
    const p = await novoPaciente(app.db, T.ctx);
    const url = await destino(criarTarefaAction({}, formulario({ titulo: 'Renovar o alvará', detalhes: '', prazo: '', paciente: p.id })));
    expect(url).toMatch(/^\/painel\/tarefas\?ok=criada&envio=\d+$/);
    revalidouOLayout();
    const { rows } = await owner.pool.query('select patient_id from tarefas where tenant_id = $1', [T.tenantId]);
    expect(rows).toEqual([{ patient_id: p.id }]);
  });

  it('criar com erro de validação: devolve os erros, o digitado e um envio novo; não revalida', async () => {
    await entrar();
    const r = await criarTarefaAction({ envio: 5 }, formulario({ titulo: '   ', detalhes: 'x', prazo: '2040-01-01', paciente: '' }));
    expect(r.erros?.titulo).toBe(M.semTitulo);
    expect(r.erros?.prazo).toMatch(/^Informe uma data entre \d{4} e \d{4}\.$/);
    expect(r.valores).toEqual({ titulo: '   ', detalhes: 'x', prazo: '2040-01-01', paciente: '' });
    expect(r.envio).toBeGreaterThan(5);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('salvar: grava, revalida e volta à lista com "?ok=salva"; tarefa de outro consultório → "Tarefa não encontrada."', async () => {
    const T = await entrar();
    const { id } = await tarefas.criarTarefa(T.ctx, { titulo: 'Antes' });
    const url = await destino(salvarTarefaAction({}, formulario({ id, titulo: 'Depois', detalhes: '', prazo: '', paciente: '' })));
    expect(url).toMatch(/^\/painel\/tarefas\?ok=salva&envio=\d+$/);
    revalidouOLayout();
    expect((await ler(id)).titulo).toBe('Depois');

    vi.clearAllMocks();
    await entrar();
    const r = await salvarTarefaAction({}, formulario({ id, titulo: 'Invasão', detalhes: '', prazo: '', paciente: '' }));
    expect(r.erros).toEqual({ geral: M.naoEncontrada });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect((await ler(id)).titulo).toBe('Depois');
  });

  it('concluir e reabrir da lista: revalidam e voltam à lista com o mesmo filtro, página e paciente', async () => {
    const T = await entrar();
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await tarefas.criarTarefa(T.ctx, { titulo: 'Ligar', paciente: p.id });
    const volta = `/painel/tarefas?filtro=hoje&pagina=2&paciente=${p.id}&outro=x`;
    const url = await destino(concluirTarefaAction({}, formulario({ id, volta })));
    expect(url).toMatch(new RegExp(`^/painel/tarefas\\?filtro=hoje&pagina=2&paciente=${p.id}&ok=concluida&envio=\\d+$`));
    revalidouOLayout();
    expect((await ler(id)).concluida_em).not.toBeNull();

    vi.clearAllMocks();
    const url2 = await destino(reabrirTarefaAction({}, formulario({ id, volta: '/painel/tarefas?filtro=concluidas' })));
    expect(url2).toMatch(/^\/painel\/tarefas\?filtro=concluidas&ok=reaberta&envio=\d+$/);
    revalidouOLayout();
    expect((await ler(id)).concluida_em).toBeNull();
  });

  it('concluir da tela da tarefa volta a ela; um "volta" de fora (outro site, outra tela) vai para a lista', async () => {
    const T = await entrar();
    const { id } = await tarefas.criarTarefa(T.ctx, { titulo: 'Ligar' });
    expect(await destino(concluirTarefaAction({}, formulario({ id, volta: `/painel/tarefas/${id}` })))).toMatch(new RegExp(`^/painel/tarefas/${id}\\?ok=concluida&envio=\\d+$`));
    for (const volta of ['https://exemplo.com/painel/tarefas', '//exemplo.com/painel/tarefas', '/painel/pacientes', `/painel/tarefas/${id}/x`, '/painel/tarefas?filtro=<b>&pagina=-1&paciente=x', ''])
      expect(await destino(reabrirTarefaAction({}, formulario({ id, volta }))), volta).toMatch(/^\/painel\/tarefas\?ok=reaberta&envio=\d+$/);
  });

  it('concluir tarefa invisível (titular bloqueado) ou de outro consultório: "Tarefa não encontrada." junto do botão; não revalida', async () => {
    const T = await entrar();
    const { id } = await tarefas.criarTarefa(T.ctx, { titulo: 'Ligar' });
    await entrar();
    expect(await concluirTarefaAction({}, formulario({ id, volta: '/painel/tarefas' }))).toMatchObject({ erros: { geral: M.naoEncontrada } });
    expect(await reabrirTarefaAction({}, formulario({ id: randomUUID(), volta: '/painel/tarefas' }))).toMatchObject({ erros: { geral: M.naoEncontrada } });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect((await ler(id)).concluida_em).toBeNull();
  });

  it('excluir: apaga, revalida e volta à lista com "?ok=excluida"; de outro consultório, "Tarefa não encontrada."', async () => {
    const T = await entrar();
    const { id } = await tarefas.criarTarefa(T.ctx, { titulo: 'Ligar' });
    await entrar();
    expect(await excluirTarefaAction(id)).toMatchObject({ erros: { geral: M.naoEncontrada } });
    expect(revalidatePath).not.toHaveBeenCalled();
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
    expect(await destino(excluirTarefaAction(id))).toMatch(/^\/painel\/tarefas\?ok=excluida&envio=\d+$/);
    revalidouOLayout();
    expect(await ler(id)).toBeUndefined();
  });

  it('sessão sem o papel nutri: requireNutri desvia antes, e nenhuma ação chega ao módulo', async () => {
    const T = await entrar();
    const { id } = await tarefas.criarTarefa(T.ctx, { titulo: 'Ligar' });
    vi.clearAllMocks();
    sessao.recusar = true;
    const fd = formulario({ id, titulo: 'X', detalhes: '', prazo: '', paciente: '', volta: '/painel/tarefas' });
    for (const p of [criarTarefaAction({}, fd), salvarTarefaAction({}, fd), concluirTarefaAction({}, fd), reabrirTarefaAction({}, fd), excluirTarefaAction(id)])
      await expect(p).rejects.toThrow('redirect /entrar');
    for (const f of [tarefas.criarTarefa, tarefas.atualizarTarefa, tarefas.concluirTarefa, tarefas.reabrirTarefa, tarefas.excluirTarefa]) expect(f).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('erro inesperado de gravação: "Não foi possível salvar a tarefa. Tente de novo.", sem revalidar e sem o título no log', async () => {
    const T = await entrar();
    const { id } = await tarefas.criarTarefa(T.ctx, { titulo: 'Ligar' });
    vi.clearAllMocks();
    const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const falha = () => new DbError({ code: '40001', origem: 'pg' });
    vi.mocked(tarefas.criarTarefa).mockRejectedValueOnce(falha());
    vi.mocked(tarefas.atualizarTarefa).mockRejectedValueOnce(falha());
    vi.mocked(tarefas.concluirTarefa).mockRejectedValueOnce(new Error('rede'));
    vi.mocked(tarefas.reabrirTarefa).mockRejectedValueOnce(falha());
    vi.mocked(tarefas.excluirTarefa).mockRejectedValueOnce(falha());
    const fd = formulario({ id, titulo: 'Segredo do título', detalhes: 'Segredo dos detalhes', prazo: '', paciente: '', volta: '/painel/tarefas' });
    const estados = [
      await criarTarefaAction({}, fd),
      await salvarTarefaAction({}, fd),
      await concluirTarefaAction({}, fd),
      await reabrirTarefaAction({}, fd),
      await excluirTarefaAction(id),
    ];
    for (const r of estados) expect(r.erros).toEqual({ geral: M.erroGeral });
    // o formulário volta com o digitado (a tela remonta com ele)
    expect(estados[0].valores?.titulo).toBe('Segredo do título');
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(5);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/Segredo/);
    expect(log.mock.calls[0][0]).toEqual({ tenantId: T.tenantId, acao: 'criar', codigo: '40001' });
    expect(log.mock.calls[2][0]).toEqual({ tenantId: T.tenantId, acao: 'concluir', codigo: undefined });
  });
});
