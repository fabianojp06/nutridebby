import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../../../test/pacientes';

/**
 * Plano 29, T7 (US-603, RN-622): "Gerar PDF"/"Tentar de novo" com o banco de verdade. A action pede o formulário com o tipo
 * e o modelo do formulário e volta à própria tela com a âncora da linha (e um `?envio=` novo, para o foco voltar à linha);
 * modelo que não pode ser impresso volta com `?modelo=` (o texto "indisponível"); a sessão vem de `requireNutri` (sem ela,
 * nada chega ao módulo).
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
vi.mock('@/modules/formularios/formularios', async (orig) => {
  const m = await orig<typeof import('@/modules/formularios/formularios')>();
  return { ...m, pedirFormulario: vi.fn(m.pedirFormulario) };
});

const { pedirFormularioAction } = await import('./actions');
const { closeDb } = await import('@/db/client');
const { stopBoss } = await import('@/jobs/boss');
const formularios = await import('@/modules/formularios/formularios');
const { salvarModelo } = await import('@/modules/pacientes/anamnese');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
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
const linhas = async (T: TenantDeTeste) => (await owner.pool.query('select tipo, modelo_id, status from formularios_impressao where tenant_id = $1', [T.tenantId])).rows;
const TELA = '/painel/configuracoes/formularios';

describe('pedirFormularioAction (US-603, RN-622)', () => {
  it('anamnese: pede com o tipo e o modelo e volta à tela com a âncora da linha', async () => {
    const T = await entrar();
    const m = await salvarModelo(T.ctx, null, { nome: 'Primeira consulta', perguntas: [{ tipo: 'texto_curto', rotulo: 'Queixa', obrigatoria: false }] }, app.db);
    const url = await destino(pedirFormularioAction(formulario({ tipo: 'anamnese', modelo: m })));
    expect(url).toMatch(new RegExp(`^${TELA}\\?envio=\\d+#modelo-${m}$`));
    expect(formularios.pedirFormulario).toHaveBeenCalledWith(T.ctx, { tipo: 'anamnese', modeloId: m }, expect.objectContaining({ boss: expect.anything() }));
    expect(await linhas(T)).toEqual([{ tipo: 'anamnese', modelo_id: m, status: 'pendente' }]);
  });

  it('avaliação física: sem modelo, âncora "avaliacao-fisica"', async () => {
    const T = await entrar();
    expect(await destino(pedirFormularioAction(formulario({ tipo: 'avaliacao_fisica' })))).toMatch(new RegExp(`^${TELA}\\?envio=\\d+#avaliacao-fisica$`));
    expect(formularios.pedirFormulario).toHaveBeenCalledWith(T.ctx, { tipo: 'avaliacao_fisica', modeloId: null }, expect.anything());
    expect(await linhas(T)).toEqual([{ tipo: 'avaliacao_fisica', modelo_id: null, status: 'pendente' }]);
  });

  it('modelo que não pode ser impresso (outro consultório, inexistente) e tipo desconhecido: volta com ?modelo= ("indisponível"), sem gravar', async () => {
    const T = await entrar();
    const outro = randomUUID();
    expect(await destino(pedirFormularioAction(formulario({ tipo: 'anamnese', modelo: outro })))).toMatch(new RegExp(`^${TELA}\\?modelo=${outro}&envio=\\d+$`));
    // nada da URL vai para a tela como veio: um id que não é id vira um marcador fixo (também fora da lista)
    expect(await destino(pedirFormularioAction(formulario({ tipo: 'anamnese', modelo: '<script>' })))).toMatch(new RegExp(`^${TELA}\\?modelo=indisponivel&envio=\\d+$`));
    expect(await destino(pedirFormularioAction(formulario({ tipo: 'questionario', modelo: outro })))).toMatch(new RegExp(`^${TELA}\\?modelo=${outro}&envio=\\d+$`));
    expect(await linhas(T)).toEqual([]);
  });

  it('sessão sem nutri (requireNutri redireciona): o módulo nem é chamado', async () => {
    await entrar();
    sessao.recusar = true;
    await expect(pedirFormularioAction(formulario({ tipo: 'avaliacao_fisica' }))).rejects.toThrow('redirect /entrar');
    expect(formularios.pedirFormulario).not.toHaveBeenCalled();
  });
});
