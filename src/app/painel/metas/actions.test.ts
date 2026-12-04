import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../../test/pacientes';

/** Plano 27, Tarefa 7a (US-527): as actions da biblioteca de metas — sucesso por `?ok=` (no topo da lista) e erros por campo. */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));

const { arquivarModeloMetaAction, incluirSugestoesAction, salvarModeloMetaAction } = await import('./actions');
const { closeDb } = await import('@/db/client');
const { MSG_METAS } = await import('@/modules/metas/constantes');
const { buscarModeloMeta, listarModelosMeta } = await import('@/modules/metas/modelos');

const M = MSG_METAS.modelos;
const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
});

async function tenant(): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant } };
  return T;
}
const form = (campos: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
};

describe('actions de /painel/metas', () => {
  it('salvar: grava e volta à lista com ?ok=salvo; editar o mesmo modelo, também', async () => {
    const T = await tenant();
    await expect(salvarModeloMetaAction(null, {}, form({ titulo: 'Dormir cedo', comoFazer: '', categoria: 'sono', lembreteSugerido: '' }))).rejects.toThrow('redirect /painel/metas?ok=salvo');
    const [m] = (await listarModelosMeta(T.ctx, app.db)).modelos;
    expect(m).toMatchObject({ titulo: 'Dormir cedo', comoFazer: null, categoria: 'sono', lembreteSugerido: null });
    await expect(salvarModeloMetaAction(m.id, {}, form({ titulo: 'Dormir às 22h', categoria: 'sono', lembreteSugerido: 'livre' }))).rejects.toThrow('redirect /painel/metas?ok=salvo');
    expect(await buscarModeloMeta(T.ctx, m.id, app.db)).toMatchObject({ titulo: 'Dormir às 22h', lembreteSugerido: 'livre' });
  });

  it('salvar com erro: devolve os erros por campo (US-527) e o título repetido, sem gravar nem sair da tela', async () => {
    const T = await tenant();
    expect(await salvarModeloMetaAction(null, {}, form({ titulo: 'ab', categoria: '', lembreteSugerido: 'banho' }))).toEqual({
      erros: { titulo: M.erros.titulo, categoria: M.erros.categoria, lembreteSugerido: M.erros.lembrete },
    });
    await expect(salvarModeloMetaAction(null, {}, form({ titulo: 'Beber água', categoria: 'agua' }))).rejects.toThrow('redirect');
    expect(await salvarModeloMetaAction(null, {}, form({ titulo: 'BEBER ÁGUA', categoria: 'agua' }))).toEqual({ erros: { titulo: M.tituloRepetido } });
    expect((await listarModelosMeta(T.ctx, app.db)).modelos).toHaveLength(1);
  });

  it('arquivar volta com ?ok=arquivado; "Incluir sugestões" volta à lista com as 6', async () => {
    const T = await tenant();
    await expect(incluirSugestoesAction()).rejects.toThrow(/^redirect \/painel\/metas$/);
    const { modelos } = await listarModelosMeta(T.ctx, app.db);
    expect(modelos).toHaveLength(6);
    await expect(arquivarModeloMetaAction(modelos[0].id)).rejects.toThrow('redirect /painel/metas?ok=arquivado');
    expect((await listarModelosMeta(T.ctx, app.db)).modelos).toHaveLength(5);
    // revisão da T7a: o mesmo "Arquivar" de novo (outra aba, duplo clique) não arquiva nada e volta sem "Modelo arquivado."
    await expect(arquivarModeloMetaAction(modelos[0].id)).rejects.toThrow(/^redirect \/painel\/metas$/);
    await expect(arquivarModeloMetaAction('abc')).rejects.toThrow(/^redirect \/painel\/metas$/);
  });
});
