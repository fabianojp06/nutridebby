import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { makeDb } from '../../../../../../../test/db';
import { metaNoBanco } from '../../../../../../../test/metas';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../../test/pacientes';

/**
 * Plano 27, Tarefa 7b (US-528): as actions da seção Metas e do registro da meta — sucesso por código na URL (`?meta=` com a
 * âncora do título da seção; `?ok=`/`?erro=` no registro), erros por campo, e nunca o título da meta na URL (RN-551).
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));

const { atribuirMetaAction, editarMetaAction, encerrarMetaAction } = await import('./actions');
const { closeDb } = await import('@/db/client');
const { metasPaciente } = await import('@/db/schema');
const { MSG_METAS } = await import('@/modules/metas/constantes');
const { formatarData, hojeNoFuso, somarDias } = await import('@/modules/pacientes/datas');

const P = MSG_METAS.painel;
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';
const hoje = () => hojeNoFuso(FUSO);
async function tenant(): Promise<TenantDeTeste> {
  const T = await novoTenant(app.db);
  sessao.atual = { ctx: T.ctx, tenant: { id: T.tenantId, ...T.tenant, fuso: FUSO } };
  return T;
}
const form = (campos: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
};
const metas = (patientId: string) => owner.db.select().from(metasPaciente).where(eq(metasPaciente.patientId, patientId));
const MARCADOR = 'Perder 5 kg MARCADOR';

describe('actions das metas (US-528)', () => {
  it('"Adicionar meta": grava e volta à seção com ?meta=adicionada#metas-titulo (sem o título na URL); erros por campo sem gravar', async () => {
    const T = await tenant();
    const p = await novoPaciente(app.db, T.ctx);
    const base = `/painel/pacientes/${p.id}/plano-alimentar`;
    await expect(atribuirMetaAction(p.id, {}, form({ modeloId: '', titulo: MARCADOR, comoFazer: '', categoria: 'habitos', inicio: hoje(), fim: '' }))).rejects.toThrow(
      new RegExp(`^redirect ${base}\\?meta=adicionada#metas-titulo$`),
    );
    expect(await metas(p.id)).toHaveLength(1);
    const r = await atribuirMetaAction(p.id, {}, form({ modeloId: '', titulo: 'ab', categoria: '', inicio: somarDias(hoje(), 31), fim: '' }));
    expect(r.erros).toEqual({ titulo: MSG_METAS.modelos.erros.titulo, categoria: MSG_METAS.modelos.erros.categoria, inicio: P.erroInicio(formatarData(somarDias(hoje(), 30))) });
    expect(await metas(p.id)).toHaveLength(1);
    // paciente bloqueado: o texto da §6.2, sem 500
    await owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p.id}`);
    expect((await atribuirMetaAction(p.id, {}, form({ titulo: 'Beber água', categoria: 'agua', inicio: hoje() }))).erros).toEqual({ geral: P.bloqueado });
    await expect(atribuirMetaAction('abc', {}, form({ titulo: 'Beber água', categoria: 'agua', inicio: hoje() }))).rejects.toThrow('notFound');
  });

  it('"Editar": volta ao registro com ?ok=salva; erro por campo; "Encerrar" volta à seção (?meta=) ou ao registro (?ok=/?erro=)', async () => {
    const T = await tenant();
    const p = await novoPaciente(app.db, T.ctx);
    const base = `/painel/pacientes/${p.id}/plano-alimentar`;
    const id = await metaNoBanco(owner.db, T, p.id, { inicio: hoje(), titulo: MARCADOR });
    await expect(editarMetaAction(p.id, id, {}, form({ titulo: 'Beber 2 L', comoFazer: '', categoria: 'agua', inicio: hoje(), fim: '' }))).rejects.toThrow(
      new RegExp(`^redirect ${base}/metas/${id}\\?ok=salva$`),
    );
    expect((await metas(p.id))[0]).toMatchObject({ titulo: 'Beber 2 L' });
    expect((await editarMetaAction(p.id, id, {}, form({ titulo: 'Beber 2 L', categoria: 'agua', inicio: hoje(), fim: somarDias(hoje(), 400) }))).erros).toEqual({ fim: P.erroFim });
    await expect(encerrarMetaAction(p.id, id, 'alcancada', 'registro')).rejects.toThrow(new RegExp(`^redirect ${base}/metas/${id}\\?ok=encerrada$`));
    await expect(encerrarMetaAction(p.id, id, 'encerrada', 'registro')).rejects.toThrow(new RegExp(`^redirect ${base}/metas/${id}\\?erro=nao_ativa$`));
    await expect(encerrarMetaAction(p.id, id, 'encerrada', 'secao')).rejects.toThrow(new RegExp(`^redirect ${base}\\?meta=nao_ativa#metas-titulo$`));
    const outra = await metaNoBanco(owner.db, T, p.id, { inicio: hoje() });
    await expect(encerrarMetaAction(p.id, outra, 'encerrada', 'secao')).rejects.toThrow(new RegExp(`^redirect ${base}\\?meta=encerrada#metas-titulo$`));
    // meta de outro paciente → 404
    const q = await novoPaciente(app.db, T.ctx);
    await expect(encerrarMetaAction(q.id, id, 'encerrada', 'secao')).rejects.toThrow('notFound');
    await expect(editarMetaAction(q.id, id, {}, form({ titulo: 'Beber 2 L', categoria: 'agua' }))).rejects.toThrow('notFound');
  });
});
