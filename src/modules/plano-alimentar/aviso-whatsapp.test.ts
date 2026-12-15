import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { depsDeEnvio } from '../../../test/notificacoes';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { planoPublicado } from '../../../test/plano';
import { pacienteComConta } from '../../../test/portal';
import { conexaoDeTeste, whatsappFalso } from '../../../test/whatsapp';
import { closeDb } from '@/db/client';
import { auditLog, notifications, patients } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { MSG_AVISO_PLANO_WHATSAPP as M } from '@/modules/notificacoes/aviso-plano';
import { processarNotificacoes } from '@/modules/notificacoes/enviar';
import { usoDoMes } from '@/modules/notificacoes/whatsapp/cota';
import { PacienteBloqueadoError, PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { ENTIDADE_ROTULO, rotuloDaAcao } from '@/modules/plataforma/audit';
import { avisarPlanoPorWhatsapp, situacaoDoAvisoDoPlano, type TenantDoAviso } from './aviso-whatsapp';
import { PlanoNaoEncontradoError } from './erros';

/**
 * PD-134, proposta 1, Opção A (decisão do dono de 15/12/2026): o "Avisar por WhatsApp" do plano publicado, com o banco de
 * verdade — a linha `plano_novo`/`whatsapp` no motor de sempre, o registro de quem avisou, os motivos, a cota, o limite de
 * 6 h por plano, o horário silencioso, os papéis e o envio pelo provedor falso (o motor; nada chama a Evolution daqui).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const FUSO = 'America/Sao_Paulo';
// meio-dia em São Paulo de amanhã: fora do horário silencioso e depois da publicação (que usa o relógio real)
const amanhaMeioDia = () => new Date(`${new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}T15:00:00Z`);
const H = 3_600_000;
const comWhats = { telefoneE164: '+5511912345678', whatsappOptinEm: new Date('2026-10-01T12:00:00Z'), whatsappOptinOrigem: 'nutri' };
const tenantDe = (T: TenantDeTeste, extra: Partial<TenantDoAviso> = {}): TenantDoAviso => ({ id: T.tenantId, fuso: FUSO, waCotaMensal: 500, nomeExibicao: T.tenant.nomeExibicao, ...extra });

async function cenario(o: { paciente?: Record<string, unknown>; conexao?: 'conectada' | 'desconectada' | null; semConta?: boolean } = {}) {
  const T = await novoTenant(app.db, 'Debby Silva');
  if (o.conexao !== null) await conexaoDeTeste(app.db, T.ctx, o.conexao ?? 'conectada');
  const paciente = o.semConta ? await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza', ...comWhats, ...o.paciente }) : (await pacienteComConta(app.db, T, { nome: 'Ana Souza', ...comWhats, ...o.paciente })).paciente;
  const { planId } = await planoPublicado(app.db, T, paciente.id);
  return { T, paciente, planId };
}
const avisos = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.select().from(notifications).where(and(eq(notifications.patientId, patientId), eq(notifications.tipo, 'plano_novo'), eq(notifications.canal, 'whatsapp'))), app.db);
const avisar = (T: TenantDeTeste, patientId: string, planId: string, agora: Date, o: { ligado?: boolean; tenant?: Partial<TenantDoAviso>; ctx?: TenantContext } = {}) =>
  avisarPlanoPorWhatsapp(o.ctx ?? T.ctx, tenantDe(T, o.tenant), patientId, planId, { ligado: o.ligado ?? true, agora, db: app.db, appUrl: 'http://localhost:3000' });

describe('avisarPlanoPorWhatsapp (PD-134)', () => {
  it('grava UMA linha plano_novo no canal whatsapp, sem texto guardado, e o registro de quem avisou (entidade plano_aviso_whatsapp, com o plano)', async () => {
    const { T, paciente, planId } = await cenario();
    const agora = amanhaMeioDia();
    expect(await avisar(T, paciente.id, planId, agora)).toEqual({ ok: true, agendadoPara: null });
    const ls = await avisos(T, paciente.id);
    expect(ls).toHaveLength(1);
    expect(ls[0]).toMatchObject({ status: 'pendente', appointmentId: null, conteudoSelado: null, agendadaPara: agora });
    const reg = await owner.db.select().from(auditLog).where(and(eq(auditLog.patientId, paciente.id), eq(auditLog.entidade, 'plano_aviso_whatsapp')));
    expect(reg).toHaveLength(1);
    expect(reg[0]).toMatchObject({ acao: 'criar', entidadeId: planId, actorUserId: T.nutriId, tenantId: T.tenantId });
    // no Histórico de acessos do paciente: "Plano alimentar" · "Avisou o plano por WhatsApp"
    expect(ENTIDADE_ROTULO.plano_aviso_whatsapp).toBe('Plano alimentar');
    expect(rotuloDaAcao({ acao: 'criar', entidade: 'plano_aviso_whatsapp', tipoIa: null })).toBe('Avisou o plano por WhatsApp');
  });

  it('limite: 1 aviso por plano a cada 6 h — o segundo volta com a hora em que pode, sem gravar; 6 h depois pode; o aviso "ignorado" não conta', async () => {
    const { T, paciente, planId } = await cenario();
    const agora = amanhaMeioDia();
    expect((await avisar(T, paciente.id, planId, agora)).ok).toBe(true);
    const r = await avisar(T, paciente.id, planId, new Date(agora.getTime() + H));
    if (r.ok) throw new Error('não devia avisar');
    expect(r.erro).toMatch(/^Este plano já foi avisado por WhatsApp há menos de 6 horas\. Você pode avisar de novo a partir de .+ às 18:00\.$/);
    expect(await avisos(T, paciente.id)).toHaveLength(1);
    expect((await avisar(T, paciente.id, planId, new Date(agora.getTime() + 6 * H))).ok).toBe(true);
    expect(await avisos(T, paciente.id)).toHaveLength(2);
    // um aviso que o motor ignorou (ex.: desconectou depois) não segura o próximo
    const { T: T2, paciente: p2, planId: plano2 } = await cenario();
    expect((await avisar(T2, p2.id, plano2, agora)).ok).toBe(true);
    await withTenant(T2.ctx, (tx) => tx.update(notifications).set({ status: 'ignorada', motivoIgnorada: 'whatsapp_desconectado' }).where(eq(notifications.patientId, p2.id)), app.db);
    expect((await avisar(T2, p2.id, plano2, new Date(agora.getTime() + H))).ok).toBe(true);
  });

  it('o limite é por plano: a versão nova publicada pode ser avisada já; a versão arquivada não é mais "o plano publicado"', async () => {
    const { T, paciente, planId } = await cenario();
    const agora = amanhaMeioDia();
    expect((await avisar(T, paciente.id, planId, agora)).ok).toBe(true);
    // publicada agora (relógio real), antes do "agora" do teste: o aviso da versão anterior foi criado depois dela — por isso
    // a publicação nova vai depois do aviso, no relógio real, gravando o aviso anterior com created_at antigo
    await withTenant(T.ctx, (tx) => tx.update(notifications).set({ createdAt: new Date(Date.now() - H) }).where(eq(notifications.patientId, paciente.id)), app.db);
    const { planId: v2 } = await planoPublicado(app.db, T, paciente.id);
    expect((await avisar(T, paciente.id, v2, new Date(agora.getTime() + H))).ok).toBe(true);
    await expect(avisar(T, paciente.id, planId, new Date(agora.getTime() + 2 * H))).rejects.toBeInstanceOf(PlanoNaoEncontradoError);
  });

  it('cada motivo volta com o texto da tela e nada é gravado (sem opt-in, opt-out, sem telefone, sem conta, arquivado, desconectado, desligado, cota)', async () => {
    const agora = amanhaMeioDia();
    const casos: [Parameters<typeof cenario>[0], { ligado?: boolean; tenant?: Partial<TenantDoAviso> }, keyof typeof M.motivos][] = [
      [{ paciente: { whatsappOptinEm: null } }, {}, 'sem_optin'],
      [{ paciente: { whatsappOptoutEm: new Date() } }, {}, 'sem_optin'],
      [{ paciente: { telefoneE164: null, whatsappOptinEm: null } }, {}, 'sem_optin'],
      [{ paciente: { telefoneE164: null } }, {}, 'sem_telefone'],
      [{ semConta: true }, {}, 'sem_acesso_app'],
      [{ conexao: 'desconectada' }, {}, 'whatsapp_desconectado'],
      [{ conexao: null }, {}, 'whatsapp_desconectado'],
      [{}, { ligado: false }, 'whatsapp_desligado'],
      [{}, { tenant: { waCotaMensal: 0 } }, 'cota_esgotada'],
    ];
    for (const [c, o, motivo] of casos) {
      const { T, paciente, planId } = await cenario(c);
      expect(await avisar(T, paciente.id, planId, agora, o), motivo).toEqual({ ok: false, erro: M.motivos[motivo] });
      expect(await avisos(T, paciente.id), motivo).toHaveLength(0);
    }
    // arquivado: o paciente continua editável, mas não é avisado
    const { T, paciente, planId } = await cenario();
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'arquivado' }).where(eq(patients.id, paciente.id)), app.db);
    expect(await avisar(T, paciente.id, planId, agora)).toEqual({ ok: false, erro: M.motivos.paciente_inativo });
  });

  it('cota: os avisos do plano enviados no mês contam (cota 1 já usada por outro aviso → esgotada)', async () => {
    const { T, paciente, planId } = await cenario();
    const outro = await pacienteComConta(app.db, T, comWhats);
    const agora = amanhaMeioDia();
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId: outro.paciente.id, canal: 'whatsapp', tipo: 'plano_novo', status: 'enviada', agendadaPara: agora, enviadaEm: agora }), app.db);
    expect(await withTenant(T.ctx, (tx) => usoDoMes(tx, FUSO, agora), app.db)).toBe(1);
    expect(await avisar(T, paciente.id, planId, agora, { tenant: { waCotaMensal: 1 } })).toEqual({ ok: false, erro: M.motivos.cota_esgotada });
    expect((await avisar(T, paciente.id, planId, agora, { tenant: { waCotaMensal: 2 } })).ok).toBe(true);
  });

  it('horário silencioso (21h–8h no fuso): a linha fica para as 08:00 e a resposta diz quando sai', async () => {
    const { T, paciente, planId } = await cenario();
    const noite = new Date(amanhaMeioDia().getTime() + 11 * H); // 23:00 em São Paulo
    const r = await avisar(T, paciente.id, planId, noite);
    const oito = new Date(amanhaMeioDia().getTime() + 20 * H); // 08:00 do dia seguinte em São Paulo (11:00Z)
    expect(r).toEqual({ ok: true, agendadoPara: oito });
    expect((await avisos(T, paciente.id))[0].agendadaPara).toEqual(oito);
  });

  it('papéis e isolamento: recepção e worker recusados antes do banco; plano de outro paciente e paciente de outro consultório não são encontrados; bloqueado recusa', async () => {
    const { T, paciente, planId } = await cenario();
    const agora = amanhaMeioDia();
    for (const ctx of [{ tenantId: T.tenantId, role: 'recepcao', actorUserId: randomUUID() }, { tenantId: T.tenantId, role: 'worker' }] as TenantContext[])
      await expect(avisar(T, paciente.id, planId, agora, { ctx })).rejects.toThrow('só da sessão da nutricionista');
    const outro = await pacienteComConta(app.db, T, comWhats);
    await expect(avisar(T, outro.paciente.id, planId, agora)).rejects.toBeInstanceOf(PlanoNaoEncontradoError);
    await expect(avisar(T, paciente.id, randomUUID(), agora)).rejects.toBeInstanceOf(PlanoNaoEncontradoError);
    await expect(avisar(T, paciente.id, 'nao-e-uuid', agora)).rejects.toBeInstanceOf(PlanoNaoEncontradoError);
    const X = await novoTenant(app.db);
    await expect(avisarPlanoPorWhatsapp(X.ctx, tenantDe(X), paciente.id, planId, { ligado: true, agora, db: app.db })).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado' }).where(eq(patients.id, paciente.id)), app.db);
    await expect(avisar(T, paciente.id, planId, agora)).rejects.toBeInstanceOf(PacienteBloqueadoError);
    expect(await avisos(T, paciente.id)).toHaveLength(0);
  });

  it('a recepção não lê nem grava o aviso do plano (TIPOS_FORA_DA_RECEPCAO, recepcao_cond_notificacoes_da_agenda)', async () => {
    const { T, paciente, planId } = await cenario();
    expect((await avisar(T, paciente.id, planId, amanhaMeioDia())).ok).toBe(true);
    const rec: TenantContext = { tenantId: T.tenantId, role: 'recepcao', actorUserId: randomUUID() };
    expect(await withTenant(rec, (tx) => tx.select({ id: notifications.id }).from(notifications).where(eq(notifications.patientId, paciente.id)), app.db)).toHaveLength(0);
    await expect(
      withTenant(rec, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId: paciente.id, canal: 'whatsapp', tipo: 'plano_novo', agendadaPara: new Date() }), app.db),
    ).rejects.toSatisfy((e: unknown) => /row-level security|42501/.test(String((e as { cause?: unknown }).cause ?? e)));
  });
});

describe('o envio pelo motor (PD-134): texto sem dado de saúde, registro e cota', () => {
  it('sai pelo provedor com o texto do aviso, fica "enviada" com o id do provedor e conta no uso do mês', async () => {
    const { T, paciente, planId } = await cenario();
    const agora = amanhaMeioDia();
    expect((await avisar(T, paciente.id, planId, agora)).ok).toBe(true);
    const w = whatsappFalso();
    await processarNotificacoes(depsDeEnvio(agora, { db: app.db, whatsapp: w }), { tenantId: T.tenantId });
    expect(w.enviados).toHaveLength(1);
    expect(w.enviados[0]).toMatchObject({ instancia: `nd-${T.tenantId}`, numero: '5511912345678' });
    expect(w.enviados[0].texto).toBe(`Debby Silva: olá, Ana! Seu plano alimentar foi atualizado. Abra no app: http://localhost:3000/p/plano?v=${T.tenantId}`);
    const [l] = await avisos(T, paciente.id);
    expect(l).toMatchObject({ status: 'enviada', providerJid: '5511912345678@s.whatsapp.net' });
    expect(await withTenant(T.ctx, (tx) => usoDoMes(tx, FUSO, agora), app.db)).toBe(1);
  });

  it('a conta do paciente desligada depois do clique: o motor ignora com "sem_acesso_app" e nada sai', async () => {
    const { T, paciente, planId } = await cenario();
    const agora = amanhaMeioDia();
    expect((await avisar(T, paciente.id, planId, agora)).ok).toBe(true);
    await owner.db.update(patients).set({ userId: null }).where(eq(patients.id, paciente.id));
    const w = whatsappFalso();
    await processarNotificacoes(depsDeEnvio(agora, { db: app.db, whatsapp: w }), { tenantId: T.tenantId });
    expect(w.enviados).toHaveLength(0);
    expect((await avisos(T, paciente.id))[0]).toMatchObject({ status: 'ignorada', motivoIgnorada: 'sem_acesso_app' });
  });
});

describe('situacaoDoAvisoDoPlano (a tela)', () => {
  it('prévia, motivo, limite e o último aviso; plano não publicado → null; só a sessão nutri', async () => {
    const { T, paciente, planId } = await cenario({ paciente: { telefoneE164: null } });
    const agora = amanhaMeioDia();
    const s = await situacaoDoAvisoDoPlano(T.ctx, tenantDe(T), paciente, planId, { ligado: true, agora, db: app.db, appUrl: 'http://localhost:3000' });
    expect(s).toEqual({ previa: `Debby Silva: olá, Ana! Seu plano alimentar foi atualizado. Abra no app: http://localhost:3000/p/plano?v=${T.tenantId}`, motivo: 'sem_telefone', proximoEm: null, ultimo: null });
    expect(await situacaoDoAvisoDoPlano(T.ctx, tenantDe(T), paciente, randomUUID(), { ligado: true, agora, db: app.db })).toBeNull();
    await expect(situacaoDoAvisoDoPlano({ tenantId: T.tenantId, role: 'recepcao', actorUserId: randomUUID() }, tenantDe(T), paciente, planId, { ligado: true, agora, db: app.db })).rejects.toThrow();

    const ok = await cenario();
    expect((await avisar(ok.T, ok.paciente.id, ok.planId, agora)).ok).toBe(true);
    const depois = await situacaoDoAvisoDoPlano(ok.T.ctx, tenantDe(ok.T), ok.paciente, ok.planId, { ligado: true, agora: new Date(agora.getTime() + H), db: app.db });
    expect(depois).toMatchObject({ motivo: null, proximoEm: new Date(agora.getTime() + 6 * H), ultimo: { status: 'pendente', motivoIgnorada: null, enviadaEm: null } });
  });
});
