import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { anthropometry, anthropometryFiles, patients } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../test/pacientes';

// Revisão da T6 (T6-01, RN-350): a exclusão da avaliação com arquivos roda em várias transações (um apagarArquivo por
// arquivo); o bloqueio no meio não pode ser engolido — a action volta à página de origem com `?erro=bloqueado`.
const h = vi.hoisted(() => ({ sessao: null as unknown, depoisDoPrimeiro: null as null | (() => Promise<void>) }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => h.sessao) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));
// o gancho: depois do primeiro arquivo apagado, o paciente é bloqueado (pedido de exclusão chegando no meio)
vi.mock('@/modules/plataforma/armazenamento', async (orig) => {
  const real = await orig<typeof import('@/modules/plataforma/armazenamento')>();
  return {
    ...real,
    apagarArquivo: vi.fn(async (...a: Parameters<typeof real.apagarArquivo>) => {
      const r = await real.apagarArquivo(...a);
      const gancho = h.depoisDoPrimeiro;
      h.depoisDoPrimeiro = null;
      if (gancho) await gancho();
      return r;
    }),
  };
});
const { entradaDoFormulario, registrarAntropometria } = await import('@/modules/pacientes/antropometria');
const { incluirArquivoDaAvaliacao } = await import('@/modules/pacientes/avaliacao-arquivos');
const { excluirAntropometriaAction } = await import('./actions');

const db = getDb();
afterAll(() => closeDb());
const now = new Date('2026-11-17T15:00:00Z');

async function cenario() {
  const T = await novoTenant(db);
  const p = await novoPaciente(db, T.ctx);
  h.sessao = { ctx: T.ctx, tenant: T.tenant };
  const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum' }), { db, now });
  const jpeg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#777777' } }).jpeg().toBuffer();
  for (const posicao of ['frente', 'costas']) await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'foto', posicao, concordou: 'on', conteudo: jpeg }, { db });
  return { T, p, id };
}
const bloquear = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, patientId)), db);
const restantes = (T: TenantDeTeste, id: string) =>
  withTenant(T.ctx, async (tx) => ({ avaliacao: await tx.select().from(anthropometry).where(eq(anthropometry.id, id)), arquivos: await tx.select().from(anthropometryFiles).where(eq(anthropometryFiles.anthropometryId, id)) }), db);

describe('excluirAntropometriaAction (RN-350, T6-01)', () => {
  it('bloqueio no meio da exclusão (entre os arquivos): volta à lista com ?erro=bloqueado, nunca com ?ok=excluida; a avaliação e o arquivo restante ficam', async () => {
    const { T, p, id } = await cenario();
    h.depoisDoPrimeiro = async () => {
      await bloquear(T, p.id);
    };
    await expect(excluirAntropometriaAction(p.id, id)).rejects.toThrow(`redirect /painel/pacientes/${p.id}/antropometria?erro=bloqueado`);
    const r = await restantes(T, id);
    expect(r.avaliacao).toHaveLength(1);
    expect(r.arquivos).toHaveLength(1);
  });

  it('pelo detalhe: volta ao detalhe com ?erro=bloqueado; sem bloqueio, à lista com ?ok=excluida', async () => {
    const a = await cenario();
    await bloquear(a.T, a.p.id);
    await expect(excluirAntropometriaAction(a.p.id, a.id, 'detalhe')).rejects.toThrow(`redirect /painel/pacientes/${a.p.id}/antropometria/${a.id}?erro=bloqueado`);
    expect((await restantes(a.T, a.id)).arquivos).toHaveLength(2);
    const b = await cenario();
    await expect(excluirAntropometriaAction(b.p.id, b.id, 'detalhe')).rejects.toThrow(`redirect /painel/pacientes/${b.p.id}/antropometria?ok=excluida`);
    expect(await restantes(b.T, b.id)).toEqual({ avaliacao: [], arquivos: [] });
  });
});
