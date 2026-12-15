import { and, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDb, getDb } from '@/db/client';
import { auditLog, notifications } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { getAuth } from '@/lib/auth';
import { recepcaoComLogin } from '../../../../../../test/equipe';
import { nutriComDpa } from '../../../../../../test/nutri';
import type { TenantDeTeste } from '../../../../../../test/pacientes';
import { planoPublicado } from '../../../../../../test/plano';
import { pacienteComConta } from '../../../../../../test/portal';
import { conexaoDeTeste, whatsappFalso } from '../../../../../../test/whatsapp';

/**
 * PD-134 (Opção A): `avisarPorWhatsappAction` pelo caminho real (requireNutri → Postgres do Testcontainers), como
 * actions.test.ts; simulados só o runtime do Next (cabeçalhos, navegação, revalidatePath) e o provedor do ambiente
 * (`provedorDoApp`: o WhatsApp ligado na plataforma, com o provedor falso — o envio de verdade é do motor).
 */
const req = vi.hoisted(() => ({ headers: new Headers() }));
const revalidatePath = vi.hoisted(() => vi.fn());
const ambiente = vi.hoisted(() => ({ ligado: true }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => req.headers }));
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('@/modules/notificacoes/whatsapp/conexao', async (orig) => ({
  ...(await orig<typeof import('@/modules/notificacoes/whatsapp/conexao')>()),
  provedorDoApp: () => (ambiente.ligado ? whatsappFalso() : null),
}));

const { avisarPorWhatsappAction } = await import('./actions');
const { MSG_AVISO_PLANO_WHATSAPP: M } = await import('@/modules/notificacoes/aviso-plano');

const db = getDb();
const auth = getAuth();
afterAll(async () => {
  await stopBoss();
  await closeDb();
});
beforeEach(() => {
  revalidatePath.mockClear();
  ambiente.ligado = true;
});

const comWhats = { nome: 'Ana Souza', telefoneE164: '+5511912345678', whatsappOptinEm: new Date('2026-10-01T12:00:00Z'), whatsappOptinOrigem: 'nutri' };

async function cenario(paciente: Record<string, unknown> = {}) {
  const N = await nutriComDpa(db, auth);
  req.headers = new Headers({ cookie: N.cookie });
  const T: TenantDeTeste = { tenantId: N.tenantId, nutriId: N.ctx.actorUserId, ctx: N.ctx, tenant: { fuso: 'America/Sao_Paulo', nomeExibicao: 'PA' } };
  await conexaoDeTeste(db, N.ctx, 'conectada');
  const { paciente: p } = await pacienteComConta(db, T, { ...comWhats, ...paciente });
  const { planId } = await planoPublicado(db, T, p.id);
  return { N, T, p, planId };
}
const avisos = (N: Awaited<ReturnType<typeof nutriComDpa>>, patientId: string) =>
  withTenant(N.ctx, (tx) => tx.select().from(notifications).where(and(eq(notifications.patientId, patientId), eq(notifications.tipo, 'plano_novo'), eq(notifications.canal, 'whatsapp'))), db);

describe('avisarPorWhatsappAction (PD-134, Opção A)', () => {
  it('sessão da nutricionista: grava o aviso, registra quem avisou, revalida a página e confirma em texto (na fila, ou a hora das 8h no silêncio)', async () => {
    const { N, p, planId } = await cenario();
    const r = await avisarPorWhatsappAction(p.id, planId);
    expect(r.erro).toBeUndefined();
    expect(r.ok === M.naFila || /^Fora do horário de envio \(21h às 8h\): o aviso sai em .+ às 08:00\.$/.test(r.ok ?? '')).toBe(true);
    expect(await avisos(N, p.id)).toHaveLength(1);
    const reg = await withTenant(N.ctx, (tx) => tx.select({ ator: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.entidade, 'plano_aviso_whatsapp'))), db);
    expect(reg).toEqual([{ ator: N.ctx.actorUserId }]);
    expect(revalidatePath).toHaveBeenCalledWith(`/painel/pacientes/${p.id}/plano-alimentar/${planId}`);
    // o segundo clique, logo depois: o limite de 6 h, sem gravar
    const de = await avisarPorWhatsappAction(p.id, planId);
    expect(de.erro).toMatch(/^Este plano já foi avisado por WhatsApp há menos de 6 horas\./);
    expect(await avisos(N, p.id)).toHaveLength(1);
  });

  it('sem opt-in, sem telefone, WhatsApp desligado na plataforma: o motivo da tela, nada gravado nem revalidado', async () => {
    for (const [paciente, ligado, motivo] of [
      [{ whatsappOptinEm: null }, true, 'sem_optin'],
      [{ telefoneE164: null }, true, 'sem_telefone'],
      [{}, false, 'whatsapp_desligado'],
    ] as const) {
      const { N, p, planId } = await cenario(paciente);
      ambiente.ligado = ligado;
      revalidatePath.mockClear();
      expect(await avisarPorWhatsappAction(p.id, planId), motivo).toEqual({ erro: M.motivos[motivo] });
      expect(await avisos(N, p.id), motivo).toHaveLength(0);
      expect(revalidatePath).not.toHaveBeenCalled();
    }
  });

  it('plano de outro paciente: "Plano não encontrado."; paciente de outro consultório: 404; nada gravado', async () => {
    const a = await cenario();
    const outro = await pacienteComConta(db, { tenantId: a.N.tenantId, nutriId: a.N.ctx.actorUserId, ctx: a.N.ctx, tenant: { fuso: 'America/Sao_Paulo', nomeExibicao: 'PA' } }, comWhats);
    expect(await avisarPorWhatsappAction(outro.paciente.id, a.planId)).toEqual({ erro: 'Plano não encontrado.' });
    const b = await cenario(); // a sessão agora é a da nutricionista do consultório B
    await expect(avisarPorWhatsappAction(a.p.id, a.planId)).rejects.toThrow('notFound');
    expect(await avisos(a.N, a.p.id)).toHaveLength(0);
    expect(await avisos(a.N, outro.paciente.id)).toHaveLength(0);
    expect(await avisos(b.N, b.p.id)).toHaveLength(0);
  });

  it('sem sessão ou com a sessão da recepção do consultório: não chega ao aviso (redirect) e nada é gravado', async () => {
    const { N, p, planId } = await cenario();
    req.headers = new Headers();
    await expect(avisarPorWhatsappAction(p.id, planId)).rejects.toThrow(/^redirect /);
    const rec = await recepcaoComLogin(db, auth, N.tenantId, { nutriId: N.ctx.actorUserId });
    req.headers = new Headers({ cookie: rec.cookie });
    await expect(avisarPorWhatsappAction(p.id, planId)).rejects.toThrow(/^redirect /);
    expect(await avisos(N, p.id)).toHaveLength(0);
  });
});
