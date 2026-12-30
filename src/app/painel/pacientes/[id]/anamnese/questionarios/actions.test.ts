import { afterAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { consultaDireta, tenantAgenda } from '../../../../../../../test/agenda';
import { makeDb } from '../../../../../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../../../../../test/pacientes';
import { ASSINATURA_ISENTA } from '../../../../../../../test/planos';

/**
 * Plano 27, Tarefa 3 (RN-525, RN-539): a volta do "Reenviar". Do bloco da consulta, só volta à consulta quando o envio novo
 * ficou ligado a ela; se saiu sem consulta (ela foi cancelada ou passou depois de a página abrir), volta à lista da ficha,
 * onde o envio novo aparece — nunca ao bloco, que continuaria em "Cancelado"/"Vencido".
 */
const sessao = vi.hoisted(() => ({ atual: null as null | { ctx: unknown; tenant: unknown } }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/tenant-session', () => ({ requireNutri: vi.fn(async () => sessao.atual) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));

const { enviarQuestionarioAction, reenviarAction } = await import('./actions');
const { TEXTO_FORA_DO_PLANO_API } = await import('@/modules/planos/catalogo');
const { closeDb } = await import('@/db/client');
const { appointments, questionarioEnvios } = await import('@/db/schema');
const { withTenant } = await import('@/db/tenant');
const { stopBoss } = await import('@/jobs/boss');
const { cancelarEnvio, enviarQuestionario } = await import('@/modules/questionarios/envios');
const { listarQuestionarios } = await import('@/modules/questionarios/modelos');

const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});
beforeEach(() => vi.clearAllMocks());

const DIA = 86_400_000;
const deps = { db: app.db, appUrl: 'https://nutri.exemplo.com' };
const destino = (p: Promise<unknown>) =>
  p.then(
    (r) => {
      throw new Error(`devia redirecionar: ${JSON.stringify(r)}`);
    },
    (e: Error) => e.message.replace(/^redirect /, ''),
  );
let seq = 0;
async function cenario() {
  const T = await novoTenant(app.db);
  sessao.atual = { ctx: T.ctx, tenant: { ...tenantAgenda(T), ...ASSINATURA_ISENTA } };
  const [m] = await listarQuestionarios(T.ctx, app.db);
  const p = await novoPaciente(app.db, T.ctx);
  const c = await consultaDireta(app.db, T.ctx, p.id, new Date(Date.now() + 3 * DIA + ++seq * 2 * 3_600_000), 60);
  const { id } = await enviarQuestionario(T.ctx, p.id, { modeloId: m.id, appointmentId: c }, deps);
  await cancelarEnvio(T.ctx, p.id, id, deps);
  return { T, p: p.id, c, envioId: id };
}
const envios = (T: TenantDeTeste, patientId: string) =>
  owner.db.select({ appointmentId: questionarioEnvios.appointmentId, situacao: questionarioEnvios.situacao }).from(questionarioEnvios).where(eq(questionarioEnvios.patientId, patientId));

describe('reenviarAction pelo bloco da consulta (RN-539)', () => {
  it('a consulta ainda serve: envio novo ligado a ela, volta ao bloco com o aviso do envio', async () => {
    const { T, p, c, envioId } = await cenario();
    expect(await destino(reenviarAction(p, envioId, c))).toBe(`/painel/agenda/consultas/${c}?questionario=enviado#questionario-pre-consulta`);
    expect(await envios(T, p)).toContainEqual({ appointmentId: c, situacao: 'enviado' });
  });

  it('a consulta foi cancelada depois de a página abrir: o envio novo sai sem consulta e a volta é a lista da ficha', async () => {
    const { T, p, c, envioId } = await cenario();
    await withTenant(T.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() }).where(eq(appointments.id, c)), app.db);
    expect(await destino(reenviarAction(p, envioId, c))).toBe(`/painel/pacientes/${p}/anamnese/questionarios?ok=enviado`);
    expect(await envios(T, p)).toContainEqual({ appointmentId: null, situacao: 'enviado' });
  });
});

describe('plano do consultório (Planos e Cobrança, E1-03)', () => {
  it('ativa/essencial: enviar e reenviar recusam logo depois da sessão, sem gravar', async () => {
    const { T, p, c, envioId } = await cenario();
    const [m] = await listarQuestionarios(T.ctx, app.db);
    sessao.atual = { ctx: T.ctx, tenant: { ...tenantAgenda(T), plano: 'essencial', assinaturaEstado: 'ativa' } };
    const antes = (await envios(T, p)).length;
    const form = new FormData();
    form.set('modeloId', m.id);
    // a aba aberta antes da troca de plano recebe o aviso do plano (nunca a página de erro)
    expect((await enviarQuestionarioAction(p, c, {}, form)).erros).toEqual({ geral: TEXTO_FORA_DO_PLANO_API });
    await expect(reenviarAction(p, envioId, c)).rejects.toThrow(`redirect /painel/agenda/consultas/${c}`);
    expect(await envios(T, p)).toHaveLength(antes);
  });
});
