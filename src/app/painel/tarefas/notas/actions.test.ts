import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../../../test/pacientes';

/**
 * Plano 29, T4 (US-602, RN-600, RN-610, TN-D58): as actions de Notas com o banco de verdade. Deu certo → a lista com o
 * `?ok=` e um `?envio=` novo; a 11ª fixada → a lista com `?erro=fixadas&nota={id}`; a sessão vem de `requireNutri` (sem
 * ela, nada chega ao módulo); erro inesperado de gravação → `MSG_NOTAS.erroGeral`, sem o título nem o texto no log (regra 3).
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown }, recusar: false }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({
  requireNutri: vi.fn(async () => {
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
vi.mock('@/modules/tarefas/notas', async (orig) => {
  const m = await orig<typeof import('@/modules/tarefas/notas')>();
  return {
    ...m,
    criarNota: vi.fn(m.criarNota),
    atualizarNota: vi.fn(m.atualizarNota),
    fixarNota: vi.fn(m.fixarNota),
    excluirNota: vi.fn(m.excluirNota),
  };
});

const { criarNotaAction, excluirNotaAction, fixarNotaAction, salvarNotaAction } = await import('./actions');
const { closeDb } = await import('@/db/client');
const { DbError } = await import('@/db/errors');
const { logger } = await import('@/lib/logger');
const notas = await import('@/modules/tarefas/notas');
const { MSG_NOTAS: M, NOTAS_FIXADAS_MAX } = await import('@/modules/tarefas/constantes');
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
const destino = (p: Promise<unknown>) =>
  p.then(
    (r) => {
      throw new Error(`devia redirecionar: ${JSON.stringify(r)}`);
    },
    (e: Error) => e.message.replace(/^redirect /, ''),
  );
const ler = async (id: string) => (await owner.pool.query('select titulo, texto, fixada from notas where id = $1', [id])).rows[0];
const revalidou = () => expect(revalidatePath).toHaveBeenCalledWith('/painel/tarefas', 'layout');

describe('actions de Notas (US-602)', () => {
  it('criar: grava e volta à lista com "?ok=criada"; erro de validação devolve os erros, o digitado e um envio novo', async () => {
    const T = await entrar();
    expect(await destino(criarNotaAction({}, formulario({ titulo: 'Fornecedores', texto: 'Laboratório' })))).toMatch(/^\/painel\/tarefas\/notas\?ok=criada&envio=\d+$/);
    revalidou();
    expect((await owner.pool.query('select titulo from notas where tenant_id = $1', [T.tenantId])).rows).toEqual([{ titulo: 'Fornecedores' }]);

    vi.clearAllMocks();
    const r = await criarNotaAction({ envio: 5 }, formulario({ titulo: ' ', texto: 'x' }));
    expect(r).toMatchObject({ erros: { titulo: M.erros.semTitulo }, valores: { titulo: ' ', texto: 'x' } });
    expect(r.envio).toBeGreaterThan(5);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('salvar: grava e volta à lista com "?ok=salva"; nota de outro consultório → "Nota não encontrada."', async () => {
    const T = await entrar();
    const { id } = await notas.criarNota(T.ctx, { titulo: 'Antes', texto: 'x' });
    expect(await destino(salvarNotaAction({}, formulario({ id, titulo: 'Depois', texto: 'y' })))).toMatch(/^\/painel\/tarefas\/notas\?ok=salva&envio=\d+$/);
    revalidou();
    expect(await ler(id)).toMatchObject({ titulo: 'Depois', texto: 'y' });
    vi.clearAllMocks();
    await entrar();
    expect(await salvarNotaAction({}, formulario({ id, titulo: 'Invasão', texto: 'z' }))).toMatchObject({ erros: { geral: M.naoEncontrada } });
    expect(await ler(id)).toMatchObject({ titulo: 'Depois' });
  });

  it('fixar e desafixar voltam à lista com "?ok=fixada"/"?ok=desafixada"; a 11ª volta com "?erro=fixadas&nota={id}"', async () => {
    const T = await entrar();
    const ids: string[] = [];
    for (let i = 0; i <= NOTAS_FIXADAS_MAX; i++) ids.push((await notas.criarNota(T.ctx, { titulo: `N${i}`, texto: 'x' })).id);
    expect(await destino(fixarNotaAction(formulario({ id: ids[0], fixar: '1' })))).toMatch(/^\/painel\/tarefas\/notas\?ok=fixada&envio=\d+$/);
    revalidou();
    expect(await ler(ids[0])).toMatchObject({ fixada: true });
    expect(await destino(fixarNotaAction(formulario({ id: ids[0], fixar: '0' })))).toMatch(/^\/painel\/tarefas\/notas\?ok=desafixada&envio=\d+$/);
    expect(await ler(ids[0])).toMatchObject({ fixada: false });
    for (const id of ids.slice(0, NOTAS_FIXADAS_MAX)) await notas.fixarNota(T.ctx, id, true);
    vi.clearAllMocks();
    const ultima = ids[NOTAS_FIXADAS_MAX];
    expect(await destino(fixarNotaAction(formulario({ id: ultima, fixar: '1' })))).toMatch(new RegExp(`^/painel/tarefas/notas\\?erro=fixadas&nota=${ultima}&envio=\\d+$`));
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(await ler(ultima)).toMatchObject({ fixada: false });
    // "fixar" desconhecido não fixa; nota que não existe mais volta à lista sem mensagem
    expect(await destino(fixarNotaAction(formulario({ id: ids[0], fixar: 'sim' })))).toMatch(/^\/painel\/tarefas\/notas\?ok=desafixada&envio=\d+$/);
    expect(await destino(fixarNotaAction(formulario({ id: randomUUID(), fixar: '1' })))).toBe('/painel/tarefas/notas');
  });

  it('excluir: apaga e volta à lista com "?ok=excluida"; de outro consultório, "Nota não encontrada."', async () => {
    const T = await entrar();
    const { id } = await notas.criarNota(T.ctx, { titulo: 'Fornecedores', texto: 'x' });
    await entrar();
    expect(await excluirNotaAction(id)).toMatchObject({ erros: { geral: M.naoEncontrada } });
    expect(await ler(id)).toBeTruthy();
    sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
    expect(await destino(excluirNotaAction(id))).toMatch(/^\/painel\/tarefas\/notas\?ok=excluida&envio=\d+$/);
    revalidou();
    expect(await ler(id)).toBeUndefined();
  });

  it('sessão sem o papel nutri: requireNutri desvia antes, e nenhuma ação chega ao módulo', async () => {
    const T = await entrar();
    const { id } = await notas.criarNota(T.ctx, { titulo: 'Fornecedores', texto: 'x' });
    vi.clearAllMocks();
    sessao.recusar = true;
    const fd = formulario({ id, titulo: 'X', texto: 'Y', fixar: '1' });
    for (const p of [criarNotaAction({}, fd), salvarNotaAction({}, fd), fixarNotaAction(fd), excluirNotaAction(id)]) await expect(p).rejects.toThrow('redirect /entrar');
    for (const f of [notas.criarNota, notas.atualizarNota, notas.fixarNota, notas.excluirNota]) expect(f).not.toHaveBeenCalled();
  });

  it('erro inesperado de gravação: "Não foi possível salvar a nota. Tente de novo.", sem revalidar e sem o título nem o texto no log', async () => {
    const T = await entrar();
    const { id } = await notas.criarNota(T.ctx, { titulo: 'Fornecedores', texto: 'x' });
    vi.clearAllMocks();
    const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const falha = () => new DbError({ code: '40001', origem: 'pg' });
    vi.mocked(notas.criarNota).mockRejectedValueOnce(falha());
    vi.mocked(notas.atualizarNota).mockRejectedValueOnce(falha());
    vi.mocked(notas.excluirNota).mockRejectedValueOnce(new Error('rede'));
    vi.mocked(notas.fixarNota).mockRejectedValueOnce(falha());
    const fd = formulario({ id, titulo: 'Segredo do título', texto: 'Segredo do texto', fixar: '1' });
    const estados = [await criarNotaAction({}, fd), await salvarNotaAction({}, fd), await excluirNotaAction(id)];
    for (const r of estados) expect(r.erros).toEqual({ geral: M.erroGeral });
    expect(estados[0].valores).toEqual({ titulo: 'Segredo do título', texto: 'Segredo do texto' });
    // o "Fixar no topo" (sem JavaScript, formulário do cartão) volta à lista com a mensagem geral
    expect(await destino(fixarNotaAction(fd))).toMatch(/^\/painel\/tarefas\/notas\?erro=falha&envio=\d+$/);
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/Segredo/);
    expect(log.mock.calls[0][0]).toEqual({ tenantId: T.tenantId, acao: 'criar', codigo: '40001' });
    expect(log.mock.calls[2][0]).toEqual({ tenantId: T.tenantId, acao: 'excluir', codigo: undefined });
  });
});
