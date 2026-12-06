import { randomUUID } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../../test/db';
import { geracaoNoBanco } from '../../../../../../test/ia';
import { novoTenant, type TenantDeTeste } from '../../../../../../test/pacientes';

/**
 * Plano 29, T7 (US-603 "Pelo editor do modelo", spec §4.1): o editor do modelo de anamnese ganha "Imprimir em branco", que
 * leva à linha do modelo em "Formulários para imprimir" (`?modelo={id}#modelo-{id}`). Some no modelo sugerido pela IA ainda
 * não aprovado (RN-125) e no arquivado (o editor nem abre: 404).
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

const { default: EditarModelo } = await import('./page');
const { closeDb } = await import('@/db/client');
const { anamnesisTemplates } = await import('@/db/schema');
const { withTenant } = await import('@/db/tenant');
const { MSG_FORMULARIOS: M } = await import('@/modules/formularios/constantes');
const { aprovarModeloAnamnese, arquivarModelo, salvarModelo } = await import('@/modules/pacientes/anamnese');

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
const html = async (modeloId: string) => renderToStaticMarkup(await EditarModelo({ params: Promise.resolve({ modeloId }) } as never));
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const link = (h: string, rotulo: string) => new RegExp(`<a ([^>]*)>${escapar(rotulo)}</a>`).exec(h)?.[1] ?? '';
const novoModelo = (T: TenantDeTeste) => salvarModelo(T.ctx, null, { nome: 'Primeira consulta', perguntas: [{ tipo: 'texto_curto', rotulo: 'Queixa', obrigatoria: false }] }, app.db);
async function sugerido(T: TenantDeTeste): Promise<string> {
  const g = await geracaoNoBanco(app.db, T.ctx, { status: 'pronta' });
  const [m] = await withTenant(
    { tenantId: T.tenantId, role: 'worker' },
    (tx) =>
      tx
        .insert(anamnesisTemplates)
        .values({ tenantId: T.tenantId, nome: 'Sugestão da IA', schema: { perguntas: [{ id: randomUUID(), tipo: 'texto_curto', rotulo: 'Glicemia', obrigatoria: false }] }, iaGeracaoId: g })
        .returning({ id: anamnesisTemplates.id }),
    app.db,
  );
  return m.id;
}

describe('/painel/anamnese/modelos/[modeloId]: "Imprimir em branco" (US-603)', () => {
  it('modelo ativo: o link leva à linha dele em "Formulários para imprimir", com a âncora', async () => {
    const T = await tenant();
    const m = await novoModelo(T);
    const a = link(await html(m), M.acoes.imprimir);
    expect(a).toContain(`href="/painel/configuracoes/formularios?modelo=${m}#modelo-${m}"`);
    expect(a).toMatch(/class="[^"]*\bmin-h-11\b/);
  });

  it('sugestão da IA não aprovada: sem o botão; depois de "Aprovar modelo", aparece', async () => {
    const T = await tenant();
    const s = await sugerido(T);
    expect(await html(s)).not.toContain(M.acoes.imprimir);
    await aprovarModeloAnamnese(T.ctx, s, { db: app.db });
    expect(link(await html(s), M.acoes.imprimir)).toContain(`href="/painel/configuracoes/formularios?modelo=${s}#modelo-${s}"`);
  });

  it('modelo arquivado: o editor não abre (404), nada de "Imprimir em branco"', async () => {
    const T = await tenant();
    const m = await novoModelo(T);
    await arquivarModelo(T.ctx, m, app.db);
    await expect(html(m)).rejects.toThrow('NOT_FOUND');
  });
});
