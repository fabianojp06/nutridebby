import { and, eq } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { consultaDireta, em, localPrincipal, novoLocal, pedidoDireto, SP, tenantAgenda } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { transporteFalso, type TransporteFalso } from '../../../test/email';
import { depsDeEnvio } from '../../../test/notificacoes';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { consultorioDoChat, mensagemDoDono, pacienteDoChat } from '../../../test/mensagens';
import { closeDb } from '@/db/client';
import { aniversarioAutorizacoes, appointments, locaisAtendimento, notifications, patientCadastro, patients, pushSubscriptions, tenants, type NotificationRow, type PatientRow, type TenantRow } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { encryptionKey } from '@/lib/crypto';
import { logger } from '@/lib/logger';
import { enviarMensagensDeAniversario } from '@/modules/agenda/aniversarios';
import { agendarPelaNutri, moverConsulta } from '@/modules/agenda/consultas';
import { lerLinkDeSaida } from '@/modules/agenda/aniversario-link';
import { chaveDosLinks, lerLinkConsulta } from '@/modules/agenda/link-consulta';
import { buscarTenant, listarTenantsParaVarredura } from '@/modules/plataforma/tenant-status';
import { partesNoFuso } from '@/modules/agenda/fuso';
import { minhaConversa } from '@/modules/mensagens/conversa';
import { carregarContexto, LOTE_POR_EXECUCAO, motivoParaIgnorar, novaTentativa, ordemDaRodada, processarNotificacoes, TRAVADA_MS, type ContextoEnvio } from './enviar';
import { textoWhatsapp } from './mensagens';
import type { ProvedorPush } from './push';

// R14 e a corrida da suspensão: conta as listagens de tenants e devolve uma leitura antiga (implementação real por baixo)
vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, buscarTenant: vi.fn(real.buscarTenant), listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});

const app = makeDb(inject('appDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
});
const chaveLinks = chaveDosLinks(encryptionKey());
const partesNoFusoSP = (d: Date) => partesNoFuso(d, 'America/Sao_Paulo').data;
const marcadaEm = new Date('2026-10-01T12:00:00Z');
const deps = (agora: Date, transport?: TransporteFalso) => depsDeEnvio(agora, { db: app.db, transport });

async function marcada(T: TenantDeTeste, extra: Record<string, string> = {}) {
  const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
  const { id } = await agendarPelaNutri(T.ctx, tenantAgenda(T), { patientId: ana.id, data: '2026-10-16', hora: '14:00', duracaoMin: '60', localId: await localPrincipal(app.db, T.ctx), ...extra }, { db: app.db, now: marcadaEm });
  return { ana, id };
}
const linha = async (T: TenantDeTeste, id: string, tipo: string, canal: string) =>
  (await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(and(eq(notifications.appointmentId, id), eq(notifications.tipo, tipo), eq(notifications.canal, canal))), app.db))[0];

describe('envio das notificações (RN-05, US-034, D6)', () => {
  it('"Consulta marcada" sai na hora; o lembrete de 24 h sai em 15/10 14:00 com o link assinado e o fuso', async () => {
    const T = await novoTenant(app.db);
    const { ana, id } = await marcada(T);
    const d1 = deps(marcadaEm);
    await processarNotificacoes(d1, { tenantId: T.tenantId });
    expect(d1.transport.enviados.map((e) => e.subject)).toEqual(['Consulta marcada: sex., 16/10/2026 às 14:00 (horário de Brasília)']);
    expect(d1.transport.enviados[0].to).toBe(ana.email);
    expect(await linha(T, id, 'consulta_marcada', 'email')).toMatchObject({ status: 'enviada', tentativas: 1 });
    const d2 = deps(em('2026-10-15', '14:00'));
    await processarNotificacoes(d2, { tenantId: T.tenantId });
    const [e] = d2.transport.enviados;
    expect(e.subject).toBe('Lembrete: sua consulta é amanhã às 14:00');
    expect(e.idempotencyKey).toBe(`notificacao:${(await linha(T, id, 'lembrete_24h', 'email')).id}:${em('2026-10-16', '14:00').toISOString()}`);
    const token = /\/consulta\/([A-Za-z0-9_-]{71})/.exec(e.text)![1];
    // o link confere com o e-mail atual da paciente (decisão do dono no fechamento: o e-mail entra na assinatura)
    expect((await lerLinkConsulta(token, chaveLinks, em('2026-10-15', '14:00'), async () => ({ email: ana.email })))?.link).toMatchObject({ tenantId: T.tenantId, appointmentId: id, expirado: false });
    expect(await lerLinkConsulta(token, chaveLinks, em('2026-10-15', '14:00'), async () => ({ email: `outro-${ana.email}` }))).toBeNull();
  });

  it('sem WhatsApp na plataforma (whatsapp: null) e sem VAPID (push: null): "ignorada" com o motivo', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcada(T);
    await processarNotificacoes(deps(em('2026-10-15', '14:00')), { tenantId: T.tenantId });
    expect(await linha(T, id, 'lembrete_24h', 'whatsapp')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'whatsapp_desligado' });
    expect(await linha(T, id, 'lembrete_24h', 'push')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'push_desligado' });
  });

  it('na hora do envio: consulta cancelada, paciente arquivado e consulta já começada viram "ignorada"', async () => {
    const T = await novoTenant(app.db);
    const a = await marcada(T);
    const b = await marcada(T, { data: '2026-10-17' });
    await withTenant(T.ctx, async (tx) => {
      await tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'nutri', canceladaEm: marcadaEm }).where(eq(appointments.id, a.id));
      await tx.update(patients).set({ status: 'arquivado' }).where(eq(patients.id, b.ana.id));
    }, app.db);
    await processarNotificacoes(deps(em('2026-10-16', '13:00')), { tenantId: T.tenantId }); // 24 h e 2 h de "a" venceram
    expect(await linha(T, a.id, 'lembrete_2h', 'email')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'consulta_cancelada' });
    expect(await linha(T, b.id, 'consulta_marcada', 'email')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'paciente_inativo' });
    const p = await novoPaciente(app.db, T.ctx);
    const c = await consultaDireta(app.db, T.ctx, p.id, em('2026-10-16', '09:00'));
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId: p.id, appointmentId: c, inicioConsulta: em('2026-10-16', '09:00'), canal: 'email', tipo: 'lembrete_2h', agendadaPara: em('2026-10-16', '07:00') }), app.db);
    await processarNotificacoes(deps(em('2026-10-16', '09:30')), { tenantId: T.tenantId });
    expect(await linha(T, c, 'lembrete_2h', 'email')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'prazo_passado' });
    // D6/D17: linha planejada para um horário que a consulta já não tem (a hora mudou depois da reserva) não sai
    const d = await consultaDireta(app.db, T.ctx, p.id, em('2026-10-20', '09:00'));
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId: p.id, appointmentId: d, inicioConsulta: em('2026-10-19', '09:00'), canal: 'email', tipo: 'lembrete_24h', agendadaPara: em('2026-10-18', '09:00') }), app.db);
    await processarNotificacoes(deps(em('2026-10-18', '09:00')), { tenantId: T.tenantId });
    expect(await linha(T, d, 'lembrete_24h', 'email')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'consulta_remarcada' });
  });

  it('horário silencioso na reserva (D7, rodada 1): o lembrete que venceu com o worker parado sai às 08:00 dizendo "hoje"; o de 2 h que só caberia depois da consulta é ignorado', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcada(T); // 16/10 às 14:00: o de 24 h venceu em 15/10 às 14:00
    const noite = deps(em('2026-10-15', '23:30'));
    await processarNotificacoes(noite, { tenantId: T.tenantId });
    expect(noite.transport.enviados.filter((e) => e.subject.startsWith('Lembrete'))).toEqual([]);
    expect(await linha(T, id, 'lembrete_24h', 'email')).toMatchObject({ status: 'pendente', tentativas: 0, agendadaPara: em('2026-10-16', '08:00') });
    const manha = deps(em('2026-10-16', '08:00'));
    await processarNotificacoes(manha, { tenantId: T.tenantId });
    expect(manha.transport.enviados.map((e) => e.subject)).toContain('Lembrete: sua consulta é hoje às 14:00');
    expect(await linha(T, id, 'lembrete_24h', 'email')).toMatchObject({ status: 'enviada' });
    // o de 2 h de uma consulta às 07:00 que venceu às 21:50: as 08:00 já seriam depois do início
    const p = await novoPaciente(app.db, T.ctx);
    const cedo = em('2026-10-17', '07:00');
    const c = await consultaDireta(app.db, T.ctx, p.id, cedo);
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId: p.id, appointmentId: c, inicioConsulta: cedo, canal: 'email', tipo: 'lembrete_2h', agendadaPara: em('2026-10-16', '21:50') }), app.db);
    await processarNotificacoes(deps(em('2026-10-16', '22:00')), { tenantId: T.tenantId });
    expect(await linha(T, c, 'lembrete_2h', 'email')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'horario_silencioso' });
  });

  it('D7 (revisão da T5): fora do silêncio, o lembrete de 24 h atrasado não sai junto do de 2 h, que cobre a reta final; com o de 2 h no silêncio, vale até 30 min antes do início', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcada(T); // 16/10 às 14:00: o worker parou antes de 15/10 14:00 e só voltou em 16/10 12:30
    const volta = deps(em('2026-10-16', '12:30'));
    await processarNotificacoes(volta, { tenantId: T.tenantId });
    expect(volta.transport.enviados.map((e) => e.subject).filter((s) => s.startsWith('Lembrete'))).toEqual(['Lembrete: sua consulta é hoje às 14:00']);
    expect(await linha(T, id, 'lembrete_24h', 'email')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'prazo_passado' });
    expect(await linha(T, id, 'lembrete_2h', 'email')).toMatchObject({ status: 'enviada' });
    // consulta às 08:30: o de 2 h (06:30) caiu no silêncio — o de 24 h atrasado ainda sai às 08:00 (30 min antes), como no adiamento
    await marcada(T, { data: '2026-10-17', hora: '08:30' });
    const as8 = deps(em('2026-10-17', '08:00'));
    await processarNotificacoes(as8, { tenantId: T.tenantId });
    expect(as8.transport.enviados.map((e) => e.subject).filter((s) => s.startsWith('Lembrete'))).toEqual(['Lembrete: sua consulta é hoje às 08:30']);
    // consulta às 08:20: às 08:00 já faltam menos de 30 min — não sai
    const tarde = await marcada(T, { data: '2026-10-18', hora: '08:20' });
    const as8b = deps(em('2026-10-18', '08:00'));
    await processarNotificacoes(as8b, { tenantId: T.tenantId });
    expect(as8b.transport.enviados.filter((e) => e.subject.startsWith('Lembrete'))).toEqual([]);
    expect(await linha(T, tarde.id, 'lembrete_24h', 'email')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'prazo_passado' });
  });

  it('14:00 → 15:00 → 14:00: cada mudança do início manda uma "Consulta marcada" nova (3 ao todo, a última diz 14:00); os lembretes de 14:00 voltam a valer sem duplicar', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcada(T);
    const t = transporteFalso();
    await processarNotificacoes(deps(marcadaEm, t), { tenantId: T.tenantId });
    const minuto = (n: number) => new Date(marcadaEm.getTime() + n * 60_000);
    for (const [n, hora] of [[1, '15:00'], [2, '14:00']] as const) {
      await moverConsulta(T.ctx, tenantAgenda(T), id, { data: '2026-10-16', hora, duracaoMin: '60', localId: await localPrincipal(app.db, T.ctx) }, { db: app.db, now: minuto(n) });
      await processarNotificacoes(deps(minuto(n), t), { tenantId: T.tenantId });
    }
    expect(t.enviados.map((e) => e.subject)).toEqual([
      'Consulta marcada: sex., 16/10/2026 às 14:00 (horário de Brasília)',
      'Consulta marcada: sex., 16/10/2026 às 15:00 (horário de Brasília)',
      'Consulta marcada: sex., 16/10/2026 às 14:00 (horário de Brasília)',
    ]);
    const todas = await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(eq(notifications.appointmentId, id)), app.db);
    const lembretes = (hora: string) => todas.filter((l) => l.tipo.startsWith('lembrete') && l.inicioConsulta?.getTime() === em('2026-10-16', hora).getTime());
    // uma linha por (canal, tipo) em cada início: as de 14:00 foram reabertas, não duplicadas
    expect(lembretes('14:00').map((l) => `${l.tipo}/${l.canal}/${l.status}`).sort()).toEqual([
      'lembrete_24h/email/pendente', 'lembrete_24h/push/pendente', 'lembrete_24h/whatsapp/pendente',
      'lembrete_2h/email/pendente', 'lembrete_2h/push/pendente', 'lembrete_2h/whatsapp/pendente',
    ]);
    expect(lembretes('15:00').every((l) => l.status === 'ignorada' && l.motivoIgnorada === 'consulta_remarcada')).toBe(true);
    expect(lembretes('15:00')).toHaveLength(6);
  });

  it('o aviso de um início que mudou antes de sair não sai: 14:00 → 15:00 → 14:00 sem envio no meio manda só o último', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcada(T);
    const t = transporteFalso();
    await processarNotificacoes(deps(marcadaEm, t), { tenantId: T.tenantId }); // a marcação (14:00) saiu
    for (const hora of ['15:00', '14:00']) {
      await moverConsulta(T.ctx, tenantAgenda(T), id, { data: '2026-10-16', hora, duracaoMin: '60', localId: await localPrincipal(app.db, T.ctx) }, { db: app.db, now: marcadaEm });
    }
    await processarNotificacoes(deps(marcadaEm, t), { tenantId: T.tenantId });
    expect(t.enviados.map((e) => e.subject)).toEqual(Array(2).fill('Consulta marcada: sex., 16/10/2026 às 14:00 (horário de Brasília)'));
    const avisos = await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(and(eq(notifications.appointmentId, id), eq(notifications.tipo, 'consulta_marcada'), eq(notifications.canal, 'email'))), app.db);
    expect(avisos.map((l) => `${l.inicioConsulta?.toISOString()}/${l.status}/${l.motivoIgnorada}`).sort()).toEqual([
      `${em('2026-10-16', '14:00').toISOString()}/enviada/null`,
      `${em('2026-10-16', '14:00').toISOString()}/enviada/null`,
      `${em('2026-10-16', '15:00').toISOString()}/ignorada/consulta_remarcada`,
    ]);
  });

  it('a volta do cron começa num tenant diferente a cada minuto (D6, rodada 1)', () => {
    expect([0, 1, 2, 3].map((m) => ordemDaRodada(['a', 'b', 'c'], new Date(m * 60_000))[0])).toEqual(['a', 'b', 'c', 'a']);
    expect(ordemDaRodada([], new Date())).toEqual([]);
  });

  it('INT-02: e-mail recusado → novas tentativas em 1, 2 e 4 min; depois "falhou"', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcada(T);
    const t = transporteFalso({ falhar: 10 });
    let agora = marcadaEm;
    for (const espera of [60, 120, 240]) {
      await processarNotificacoes(deps(agora, t), { tenantId: T.tenantId });
      const l = await linha(T, id, 'consulta_marcada', 'email');
      expect(l.status).toBe('pendente');
      expect(l.agendadaPara.getTime() - agora.getTime()).toBe(espera * 1000);
      agora = l.agendadaPara;
    }
    await processarNotificacoes(deps(agora, t), { tenantId: T.tenantId });
    expect(await linha(T, id, 'consulta_marcada', 'email')).toMatchObject({ status: 'falhou', erro: 'email', tentativas: 4 });
  });

  it('falha do transporte de e-mail: o log leva o nome do erro (RNF-11), nunca a mensagem nem o destinatário', async () => {
    const T = await novoTenant(app.db);
    const { ana } = await marcada(T);
    const recusa = Object.assign(new Error(`recusado para ${ana.email}`), { name: 'ResendError' });
    const transport: TransporteFalso = {
      enviados: [],
      async send() {
        throw recusa;
      },
    };
    const aviso = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    try {
      await processarNotificacoes(deps(marcadaEm, transport), { tenantId: T.tenantId });
      expect(aviso).toHaveBeenCalledWith(expect.objectContaining({ tenantId: T.tenantId, canal: 'email', err: 'ResendError' }), 'falha no transporte de e-mail');
      expect(JSON.stringify(aviso.mock.calls)).not.toContain(ana.email);
    } finally {
      aviso.mockRestore();
    }
  });

  it('worker caiu no meio (Review Focus 4): e-mail "enviando" há 15 min volta (mesma chave); WhatsApp vira "falhou"/"interrompido" e nunca repete', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcada(T);
    const travada = new Date(marcadaEm.getTime() - TRAVADA_MS - 1000);
    await withTenant(T.ctx, (tx) => tx.update(notifications).set({ status: 'enviando', tentativas: 1, updatedAt: travada }).where(and(eq(notifications.appointmentId, id), eq(notifications.tipo, 'consulta_marcada'))), app.db);
    await withTenant(T.ctx, (tx) => tx.update(notifications).set({ status: 'enviando', tentativas: 1, updatedAt: travada, agendadaPara: travada }).where(and(eq(notifications.appointmentId, id), eq(notifications.tipo, 'lembrete_24h'), eq(notifications.canal, 'whatsapp'))), app.db);
    const d = deps(marcadaEm);
    await processarNotificacoes(d, { tenantId: T.tenantId });
    expect(await linha(T, id, 'consulta_marcada', 'email')).toMatchObject({ status: 'enviada' });
    expect(d.transport.enviados).toHaveLength(1);
    expect(await linha(T, id, 'lembrete_24h', 'whatsapp')).toMatchObject({ status: 'falhou', erro: 'interrompido' });
  });

  it('duas varreduras ao mesmo tempo não enviam a mesma linha duas vezes (FOR UPDATE SKIP LOCKED)', async () => {
    const T = await novoTenant(app.db);
    await marcada(T);
    const t = transporteFalso();
    await Promise.all([processarNotificacoes(deps(marcadaEm, t), { tenantId: T.tenantId }), processarNotificacoes(deps(marcadaEm, t), { tenantId: T.tenantId })]);
    expect(t.enviados.filter((e) => e.subject.startsWith('Consulta marcada'))).toHaveLength(1);
  });

  it('tenant suspenso: nada sai e o pendente vira "tenant_suspenso" (RN-15)', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcada(T);
    await app.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, T.tenantId));
    const d = deps(marcadaEm);
    await processarNotificacoes(d, { tenantId: T.tenantId });
    expect(d.transport.enviados).toEqual([]);
    expect(await linha(T, id, 'lembrete_24h', 'email')).toMatchObject({ status: 'ignorada', motivoIgnorada: 'tenant_suspenso' });
  });

  it('RN-15: suspensa entre a leitura do tenant e a reserva — a reserva relê sob trava e nada sai', async () => {
    const T = await novoTenant(app.db);
    const { id } = await marcada(T);
    const ativa = await buscarTenant(app.db, T.tenantId);
    await app.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, T.tenantId));
    vi.mocked(buscarTenant).mockResolvedValueOnce(ativa); // a leitura de antes da suspensão
    const d = deps(marcadaEm);
    await processarNotificacoes(d, { tenantId: T.tenantId });
    expect(d.transport.enviados).toEqual([]);
    expect(await linha(T, id, 'consulta_marcada', 'email')).toMatchObject({ status: 'pendente', tentativas: 0 }); // a próxima volta (ou o job "suspenso") ignora
  });

  it('R14: o envio imediato ({ tenantId }) não lista os tenants; a volta do cron lista uma vez e passa por todos', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const a = await marcada(A);
    const b = await marcada(B);
    vi.mocked(listarTenantsParaVarredura).mockClear();
    const t = transporteFalso();
    await processarNotificacoes(deps(marcadaEm, t), { tenantId: A.tenantId });
    expect(listarTenantsParaVarredura).not.toHaveBeenCalled();
    expect(t.enviados.map((e) => e.to)).toEqual([a.ana.email]);
    // só os dois tenants deste teste: os outros arquivos rodam ao mesmo tempo no mesmo banco
    vi.mocked(listarTenantsParaVarredura).mockResolvedValueOnce([{ id: A.tenantId, fuso: SP }, { id: B.tenantId, fuso: SP }]);
    expect(await processarNotificacoes(deps(marcadaEm, t))).toEqual({ processadas: 2 }); // e-mail e push da "Consulta marcada" de B
    expect(listarTenantsParaVarredura).toHaveBeenCalledTimes(1);
    expect(t.enviados.map((e) => e.to)).toEqual([a.ana.email, b.ana.email]);
  });

  it('D6 (rodada 1): cada tenant tem a sua parte do lote; o que sobra vai, numa segunda passada, para quem encheu a parte', async () => {
    // o "grande" é o primeiro da volta (ids em ordem, e o minuto de `marcadaEm` não gira a lista): sem a parte, levaria o lote todo
    const [grande, pequeno] = [await novoTenant(app.db), await novoTenant(app.db)].sort((x, y) => (x.tenantId < y.tenantId ? -1 : 1));
    expect(ordemDaRodada([pequeno.tenantId, grande.tenantId].sort(), marcadaEm)[0]).toBe(grande.tenantId);
    // grande: 23 consultas → 46 linhas devidas ("Consulta marcada" por e-mail e push), mais que o lote; pequeno: 2
    for (const data of ['2026-10-16', '2026-10-17']) {
      for (let h = 8; h <= (data === '2026-10-16' ? 20 : 17); h++) await marcada(grande, { data, hora: `${String(h).padStart(2, '0')}:00` });
    }
    await marcada(pequeno);
    vi.mocked(listarTenantsParaVarredura).mockResolvedValueOnce([{ id: pequeno.tenantId, fuso: SP }, { id: grande.tenantId, fuso: SP }]);
    // parte de cada um = max(5, 40 ÷ 2) = 20: o grande leva 20, o pequeno 2 e, na segunda passada, o grande mais 18 (limite global de 40)
    expect(await processarNotificacoes(deps(marcadaEm))).toEqual({ processadas: LOTE_POR_EXECUCAO });
    const pendentes = async (T: TenantDeTeste) => (await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(and(eq(notifications.tipo, 'consulta_marcada'), eq(notifications.status, 'pendente'))), app.db)).length;
    expect(await pendentes(pequeno)).toBe(0);
    expect(await pendentes(grande)).toBe(46 - 38);
  });
});

describe('Plano 23 (T4): o worker carrega o local da consulta (US-402)', () => {
  it('"Consulta marcada" num local leva o endereço dele, não o do Perfil', async () => {
    const T = await novoTenant(app.db);
    await app.db.update(tenants).set({ enderecoConsultorio: 'Rua do Perfil, 1' }).where(eq(tenants.id, T.tenantId));
    await localPrincipal(app.db, T.ctx); // o "Consultório" principal antes (o `marcada` o procura)
    const centro = await novoLocal(app.db, T.ctx, { nome: 'Clínica Centro' });
    await withTenant(T.ctx, (tx) => tx.update(locaisAtendimento).set({ endereco: 'Av. Central, 500' }).where(eq(locaisAtendimento.id, centro)), app.db);
    const { ana } = await marcada(T, { localId: centro });
    const d = deps(marcadaEm);
    await processarNotificacoes(d, { tenantId: T.tenantId });
    const [e] = d.transport.enviados;
    expect(e.to).toBe(ana.email);
    expect(e.text).toContain('Endereço: Av. Central, 500');
    expect(e.text).not.toContain('Rua do Perfil');
  });
});

describe('push sem consulta (Plano 06: push de teste, comentário, plano novo)', () => {
  const pushFalso = (): ProvedorPush & { payloads: string[] } => {
    const payloads: string[] = [];
    return {
      payloads,
      async enviar(_i, payload) {
        payloads.push(payload);
        return { ok: true };
      },
    };
  };
  const agora = new Date('2026-10-05T15:00:00Z');
  const pushTeste = async (T: TenantDeTeste, patientId: string) => {
    const [n] = await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId, canal: 'push', tipo: 'push_teste', agendadaPara: agora }).returning(), app.db);
    return n.id;
  };
  const situacao = async (T: TenantDeTeste, id: string) => (await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(eq(notifications.id, id)), app.db))[0];

  it('com inscrição → "enviada" (texto neutro, toque no início do portal); arquivado → paciente_inativo; sem inscrição → sem_inscricao', async () => {
    const T = await novoTenant(app.db);
    const comAparelho = await novoPaciente(app.db, T.ctx);
    const arquivado = await novoPaciente(app.db, T.ctx);
    const semAparelho = await novoPaciente(app.db, T.ctx);
    for (const p of [comAparelho, arquivado]) {
      await withTenant(T.ctx, (tx) => tx.insert(pushSubscriptions).values({ tenantId: T.tenantId, patientId: p.id, endpoint: `https://push.example.test/${p.id}`, p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) }), app.db);
    }
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'arquivado' }).where(eq(patients.id, arquivado.id)), app.db);
    const ids = { ok: await pushTeste(T, comAparelho.id), arq: await pushTeste(T, arquivado.id), sem: await pushTeste(T, semAparelho.id) };
    const push = pushFalso();
    await processarNotificacoes(depsDeEnvio(agora, { db: app.db, push }), { tenantId: T.tenantId });
    expect(await situacao(T, ids.ok)).toMatchObject({ status: 'enviada', tentativas: 1 });
    expect(push.payloads.map((p) => JSON.parse(p))).toEqual([{ titulo: 'NutriDebby', corpo: 'Notificações ativadas ✅', url: `http://localhost:3000/p/inicio?v=${T.tenantId}` }]);
    expect(await situacao(T, ids.arq)).toMatchObject({ status: 'ignorada', motivoIgnorada: 'paciente_inativo' });
    expect(await situacao(T, ids.sem)).toMatchObject({ status: 'ignorada', motivoIgnorada: 'sem_inscricao' });
  });
});

describe('Plano 25 — "mensagem_lida" (RN-456, CH-D62): o carregador põe chatNaoLido; motivoParaIgnorar continua puro', () => {
  const owner = makeDb(inject('ownerDatabaseUrl'));
  afterAll(() => owner.pool.end());

  it('motivoParaIgnorar decide pelo contexto montado à mão (sem banco): só nos tipos do chat, depois do titular inativo', () => {
    const base: ContextoEnvio = { n: { tipo: 'chat_mensagem' } as NotificationRow, paciente: { status: 'ativo', anonimizadoEm: null, userId: 'u' } as PatientRow, consulta: null, tenant: {} as TenantRow, agora: new Date() };
    for (const tipo of ['chat_mensagem', 'recado']) {
      const n = { tipo } as NotificationRow;
      expect(motivoParaIgnorar({ ...base, n, chatNaoLido: false }), tipo).toEqual({ status: 'ignorada', motivo: 'mensagem_lida' });
      expect(motivoParaIgnorar({ ...base, n, chatNaoLido: true }), tipo).toBeNull();
      expect(motivoParaIgnorar({ ...base, n, paciente: { ...base.paciente, status: 'bloqueado' }, chatNaoLido: false }), tipo).toEqual({ status: 'ignorada', motivo: 'paciente_inativo' });
    }
    // os outros tipos não olham o campo
    expect(motivoParaIgnorar({ ...base, n: { tipo: 'push_teste' } as NotificationRow, chatNaoLido: false })).toBeNull();
  });

  it('carregarContexto: chatNaoLido só para chat_mensagem e recado — há mensagem da equipe depois do lida_ate do paciente', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    const tenant = (await buscarTenant(app.db, T.tenantId))!;
    const ns = await withTenant(
      T.ctx,
      (tx) =>
        tx
          .insert(notifications)
          .values(['push_teste', 'chat_mensagem', 'recado'].map((tipo) => ({ tenantId: T.tenantId, patientId: c.p, canal: 'push', tipo, agendadaPara: marcadaEm })))
          .returning(),
      app.db,
    );
    const carregar = async () => {
      const r: Record<string, boolean | 'ausente'> = {};
      for (const n of ns) {
        const x = await carregarContexto({ tenantId: T.tenantId, role: 'worker' }, tenant, n, { db: app.db, agora: () => marcadaEm });
        r[n.tipo] = 'chatNaoLido' in x ? x.chatNaoLido! : 'ausente';
      }
      return r;
    };
    expect(await carregar()).toEqual({ push_teste: 'ausente', chat_mensagem: false, recado: false }); // nada da equipe
    await mensagemDoDono(owner.pool, T, c, { autor: 'nutri', texto: 'Primeira' });
    expect(await carregar()).toEqual({ push_teste: 'ausente', chat_mensagem: true, recado: true });
    await minhaConversa(c.P, {}, app.db); // o paciente leu
    expect(await carregar()).toEqual({ push_teste: 'ausente', chat_mensagem: false, recado: false });
    await mensagemDoDono(owner.pool, T, c, { texto: 'Obrigada' }); // a do próprio paciente não conta
    expect(await carregar()).toEqual({ push_teste: 'ausente', chat_mensagem: false, recado: false });
    await mensagemDoDono(owner.pool, T, c, { autor: 'nutri', texto: 'Segunda' }); // US-445: chegou outra depois da leitura
    expect(await carregar()).toEqual({ push_teste: 'ausente', chat_mensagem: true, recado: true });
  });
});

describe('Plano 23 (T6b): o pedido no envio e o vencimento na varredura (§4.3, RN-427, RN-428, AG-D67)', () => {
  const linhaDoPedido = async (T: TenantDeTeste, appointmentId: string, patientId: string, tipo: string, inicio: Date) =>
    (
      await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId, appointmentId, inicioConsulta: inicio, canal: 'email', tipo, agendadaPara: marcadaEm }).returning(), app.db)
    )[0].id;
  const situacao = async (T: TenantDeTeste, id: string) => (await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(eq(notifications.id, id)), app.db))[0];

  it('"consulta marcada" e lembrete de um pedido `solicitada` → ignorada (consulta_nao_aceita); "não confirmado" só sai com a consulta cancelada', async () => {
    const T = await novoTenant(app.db);
    const ana = await novoPaciente(app.db, T.ctx);
    const inicio = em('2026-10-20', '09:00');
    const pedido = await pedidoDireto(app.db, T, ana.id, inicio);
    const ids = {
      marcada: await linhaDoPedido(T, pedido, ana.id, 'consulta_marcada', inicio),
      lembrete: await linhaDoPedido(T, pedido, ana.id, 'lembrete_24h', inicio),
      naoConfirmado: await linhaDoPedido(T, pedido, ana.id, 'pedido_nao_confirmado', inicio),
    };
    const d = deps(marcadaEm);
    await processarNotificacoes(d, { tenantId: T.tenantId });
    for (const id of Object.values(ids)) expect(await situacao(T, id), id).toMatchObject({ status: 'ignorada', motivoIgnorada: 'consulta_nao_aceita' });
    expect(d.transport.enviados).toEqual([]);
  });

  it('processarNotificacoes({ tenantId }) vence só os pedidos daquele consultório, e o "não confirmado" sai na mesma volta (fora do horário silencioso)', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const ana = await novoPaciente(app.db, A.ctx);
    const a = await pedidoDireto(app.db, A, ana.id, em('2026-10-16', '20:00'));
    const b = await pedidoDireto(app.db, B, (await novoPaciente(app.db, B.ctx)).id, em('2026-10-16', '20:00'));
    const d = deps(em('2026-10-16', '08:30'));
    await processarNotificacoes(d, { tenantId: A.tenantId });
    const status = async (T: TenantDeTeste, id: string) => (await withTenant(T.ctx, (tx) => tx.select({ s: appointments.status, por: appointments.canceladoPor }).from(appointments).where(eq(appointments.id, id)), app.db))[0];
    expect(await status(A, a)).toEqual({ s: 'cancelada', por: 'pedido_vencido' });
    expect(await status(B, b)).toEqual({ s: 'solicitada', por: null });
    expect(d.transport.enviados.map((e) => [e.to, e.subject])).toEqual([[ana.email, 'Seu pedido de consulta não foi confirmado']]);
  });

  it('AG-D75: vencido às 04:00 (horário silencioso), o "não confirmado" não sai na volta da madrugada; sai na volta das 08:00', async () => {
    const A = await novoTenant(app.db);
    const ana = await novoPaciente(app.db, A.ctx);
    const a = await pedidoDireto(app.db, A, ana.id, em('2026-10-16', '16:00'));
    const madrugada = deps(em('2026-10-16', '04:00'));
    await processarNotificacoes(madrugada, { tenantId: A.tenantId });
    expect((await withTenant(A.ctx, (tx) => tx.select({ s: appointments.status }).from(appointments).where(eq(appointments.id, a)), app.db))[0].s).toBe('cancelada');
    expect(madrugada.transport.enviados).toEqual([]);
    const oito = deps(em('2026-10-16', '08:00'));
    await processarNotificacoes(oito, { tenantId: A.tenantId });
    expect(oito.transport.enviados.map((e) => [e.to, e.subject])).toEqual([[ana.email, 'Seu pedido de consulta não foi confirmado']]);
  });

  it('com um vencimento que falha, o lembrete pendente de outro consultório continua saindo (AG-D67)', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    // A: no prazo pelo relógio do banco, vencido pelo `agora` da volta → o gatilho recusa o vencimento (42501)
    const futuro = new Date(Date.now() + 3 * 86_400_000);
    const pedido = await pedidoDireto(app.db, A, (await novoPaciente(app.db, A.ctx)).id, new Date(futuro.getTime() + 6 * 3_600_000));
    // B: "Consulta marcada" pendente
    const ana = await novoPaciente(app.db, B.ctx, { nome: 'Ana Souza' });
    const dia = partesNoFusoSP(new Date(futuro.getTime() + 2 * 86_400_000));
    await agendarPelaNutri(B.ctx, tenantAgenda(B), { patientId: ana.id, data: dia, hora: '14:00', duracaoMin: '60', localId: await localPrincipal(app.db, B.ctx) }, { db: app.db, now: new Date(futuro.getTime() - 60_000) });
    vi.mocked(listarTenantsParaVarredura).mockResolvedValueOnce([{ id: A.tenantId, fuso: SP }, { id: B.tenantId, fuso: SP }]);
    const d = deps(futuro);
    await processarNotificacoes(d);
    expect(d.transport.enviados.map((e) => e.to)).toEqual([ana.email]);
    expect((await withTenant(A.ctx, (tx) => tx.select({ s: appointments.status }).from(appointments).where(eq(appointments.id, pedido)), app.db))[0].s).toBe('solicitada');
  });
});

describe('Plano 23 (T10): a mensagem de aniversário no envio (RN-431, RN-432, RN-434, AG-D35, C-405)', () => {
  const aniversario = async (T: TenantDeTeste, patientId: string, agendadaPara: Date) =>
    (await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId, tipo: 'aniversario', canal: 'email', agendadaPara }).returning(), app.db))[0];
  const autorizou = (T: TenantDeTeste, patientId: string) =>
    withTenant(T.ctx, (tx) => tx.insert(aniversarioAutorizacoes).values({ tenantId: T.tenantId, patientId, evento: 'autorizou', origem: 'nutri', forma: 'escrito', registradoPor: T.nutriId }), app.db);
  const linha = async (T: TenantDeTeste, id: string) => (await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(eq(notifications.id, id)), app.db))[0];
  // o relógio do banco grava a autorização "agora"; o envio do teste é no próximo aniversário (no futuro), já com 18 anos
  const ano = new Date().getUTCFullYear() + 1;

  it('às 9h sai o e-mail com a saudação pelo primeiro nome social, o nome profissional da nutricionista, o link de saída e os cabeçalhos do RFC 8058', async () => {
    const T = await novoTenant(app.db, 'Consultório Debby');
    await app.db.update(tenants).set({ nomeProfissional: 'Débora Silva' }).where(eq(tenants.id, T.tenantId));
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Maria Souza', dataNascimento: '1990-03-15' });
    await withTenant(T.ctx, (tx) => tx.insert(patientCadastro).values({ tenantId: T.tenantId, patientId: ana.id, nomeSocial: 'Bia Souza' }), app.db);
    await autorizou(T, ana.id);
    const n = await aniversario(T, ana.id, em(`${ano}-03-15`, '09:00'));
    const d = deps(em(`${ano}-03-15`, '09:00'));
    await processarNotificacoes(d, { tenantId: T.tenantId });
    expect(await linha(T, n.id)).toMatchObject({ status: 'enviada' });
    const [e] = d.transport.enviados;
    expect(e).toMatchObject({ to: ana.email, subject: 'Uma mensagem da sua nutricionista', idempotencyKey: `notificacao:${n.id}:sem-consulta` });
    expect(e.text.split('\n\n').slice(0, 2)).toEqual(['Feliz aniversário, Bia! Débora Silva deseja a você um novo ano com muita saúde.', 'Mensagem enviada pelo NutriDebby a pedido de Débora Silva.']);
    const token = /\/aniversario\/sair\/([A-Za-z0-9_-]{66})$/.exec(e.text)![1];
    expect(lerLinkDeSaida(token)).toEqual({ tenantId: T.tenantId, patientId: ana.id });
    expect(e.headers).toEqual({ 'List-Unsubscribe': `<http://localhost:3000/api/aniversario/sair/${token}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
    expect(e.text).not.toContain('Ana');
  });

  it('sem nome profissional e sem nome social: o nome de exibição e o primeiro nome de registro', async () => {
    const T = await novoTenant(app.db, 'Consultório Debby');
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Maria Souza', dataNascimento: '1990-03-15' });
    await autorizou(T, ana.id);
    await aniversario(T, ana.id, em(`${ano}-03-15`, '09:00'));
    const d = deps(em(`${ano}-03-15`, '09:00'));
    await processarNotificacoes(d, { tenantId: T.tenantId });
    expect(d.transport.enviados[0].text.split('\n\n')[0]).toBe('Feliz aniversário, Ana! Consultório Debby deseja a você um novo ano com muita saúde.');
  });

  it('reconferência no envio (RN-431): arquivado → paciente_inativo; sem autorização → sem_autorizacao; o dia já passou → prazo_passado; nada sai', async () => {
    const T = await novoTenant(app.db);
    const arquivada = await novoPaciente(app.db, T.ctx, { dataNascimento: '1990-03-15' });
    const semAut = await novoPaciente(app.db, T.ctx, { dataNascimento: '1990-03-15' });
    const atrasada = await novoPaciente(app.db, T.ctx, { dataNascimento: '1990-03-14' });
    for (const p of [arquivada, atrasada]) await autorizou(T, p.id);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'arquivado' }).where(eq(patients.id, arquivada.id)), app.db);
    const ids = {
      arquivada: (await aniversario(T, arquivada.id, em(`${ano}-03-15`, '09:00'))).id,
      semAut: (await aniversario(T, semAut.id, em(`${ano}-03-15`, '09:00'))).id,
      atrasada: (await aniversario(T, atrasada.id, em(`${ano}-03-14`, '09:00'))).id, // o worker parou: só roda no dia seguinte
    };
    const d = deps(em(`${ano}-03-15`, '09:00'));
    await processarNotificacoes(d, { tenantId: T.tenantId });
    expect(await linha(T, ids.arquivada)).toMatchObject({ status: 'ignorada', motivoIgnorada: 'paciente_inativo' });
    expect(await linha(T, ids.semAut)).toMatchObject({ status: 'ignorada', motivoIgnorada: 'sem_autorizacao' });
    expect(await linha(T, ids.atrasada)).toMatchObject({ status: 'ignorada', motivoIgnorada: 'prazo_passado' });
    expect(d.transport.enviados).toEqual([]);
  });

  it('C-405: nada por WhatsApp — textoWhatsapp devolve null para o aniversário', async () => {
    const T = await novoTenant(app.db);
    const ana = await novoPaciente(app.db, T.ctx, { dataNascimento: '1990-03-15' });
    const n = await aniversario(T, ana.id, em(`${ano}-03-15`, '09:00'));
    const tenant = (await buscarTenant(app.db, T.tenantId))!;
    expect(textoWhatsapp({ n, paciente: ana, consulta: null, tenant, agora: em(`${ano}-03-15`, '09:00') })).toBeNull();
  });
});

describe('Plano 23 (P23-10): a nova tentativa do aniversário não cruza o ano UTC do índice', () => {
  const RB = 'America/Rio_Branco';
  /** Consultório em Rio Branco, paciente autorizada, a mensagem de 31/12 às 9h locais (14h UTC, balde de 2026). */
  async function emRioBranco() {
    const T = await novoTenant(app.db);
    await app.db.update(tenants).set({ fuso: RB }).where(eq(tenants.id, T.tenantId));
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Rio Branco', dataNascimento: '1990-12-31' });
    await withTenant(T.ctx, (tx) => tx.insert(aniversarioAutorizacoes).values({ tenantId: T.tenantId, patientId: ana.id, evento: 'autorizou', origem: 'nutri', forma: 'escrito', registradoPor: T.nutriId }), app.db);
    const [n] = await withTenant(T.ctx, (tx) => tx.insert(notifications).values({ tenantId: T.tenantId, patientId: ana.id, tipo: 'aniversario', canal: 'email', agendadaPara: em('2026-12-31', '09:00', RB) }).returning(), app.db);
    return { T, ana, n };
  }
  const linha = async (T: TenantDeTeste, id: string) => (await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(eq(notifications.id, id)), app.db))[0];

  it('falha passageira às 18h59min30s locais (23h59min30s UTC): a espera de 1 min cruzaria o ano → a nova tentativa fica em 31/12 23:59:59 UTC (mesmo ano) e sai na volta seguinte', async () => {
    const { T, n } = await emRioBranco();
    const agora = new Date('2026-12-31T23:59:30Z');
    const d = deps(agora, transporteFalso({ falhar: 1 }));
    await processarNotificacoes(d, { tenantId: T.tenantId });
    const l = await linha(T, n.id);
    expect(l).toMatchObject({ status: 'pendente', tentativas: 1, erro: 'email' });
    expect(l.agendadaPara.toISOString()).toBe('2026-12-31T23:59:59.000Z');
    const depois = deps(new Date('2027-01-01T00:00:30Z'));
    await processarNotificacoes(depois, { tenantId: T.tenantId });
    expect(await linha(T, n.id)).toMatchObject({ status: 'enviada' });
    expect(depois.transport.enviados.map((e) => e.subject)).toEqual(['Uma mensagem da sua nutricionista']);
  });

  it('falha passageira às 20h58 locais de 31/12 (01h58 UTC de 01/01): o fim do ano UTC já passou → `falhou` (virada_do_ano), sem dado pessoal; o 31/12 do ano seguinte é agendado normalmente', async () => {
    const { T, ana, n } = await emRioBranco();
    const d = deps(em('2026-12-31', '20:58', RB), transporteFalso({ falhar: 1 }));
    await processarNotificacoes(d, { tenantId: T.tenantId });
    const l = await linha(T, n.id);
    expect(l).toMatchObject({ status: 'falhou', erro: 'virada_do_ano', tentativas: 1 });
    expect(l.agendadaPara.toISOString()).toBe(em('2026-12-31', '09:00', RB).toISOString());
    const rb = tenantAgenda(T, { fuso: RB });
    expect(await enviarMensagensDeAniversario(T.ctx, rb, [ana.id], { db: app.db, agora: em('2027-12-31', '10:00', RB) })).toEqual({ agendadas: 1, agora: 1 });
  });

  it('novaTentativa: só o aniversário é limitado; os outros tipos seguem a espera de sempre', () => {
    const desejada = new Date('2027-01-01T00:02:00Z');
    const agora = new Date('2026-12-31T23:58:00Z');
    expect(novaTentativa({ tipo: 'lembrete_24h', agendadaPara: new Date('2026-12-31T12:00:00Z') }, desejada, agora)).toBe(desejada);
    expect(novaTentativa({ tipo: 'aniversario', agendadaPara: new Date('2026-12-31T12:00:00Z') }, desejada, agora)?.toISOString()).toBe('2026-12-31T23:59:59.000Z');
    expect(novaTentativa({ tipo: 'aniversario', agendadaPara: new Date('2026-12-31T12:00:00Z') }, new Date('2026-12-31T23:59:00Z'), agora)?.toISOString()).toBe('2026-12-31T23:59:00.000Z');
    expect(novaTentativa({ tipo: 'aniversario', agendadaPara: new Date('2026-12-31T12:00:00Z') }, new Date('2027-01-01T02:00:00Z'), new Date('2027-01-01T01:58:00Z'))).toBeNull();
  });
});

