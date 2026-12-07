import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inject } from 'vitest';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { consultaDireta, pedidoDireto } from '../../../test/agenda';
import { documentoNoBanco, pdfDeTeste } from '../../../test/documentos';
import { cobrancasDoPaciente } from '../../../test/financeiro';
import { novoConteudo } from '../../../test/conteudos';
import { makeDb } from '../../../test/db';
import { relatorioPendente, arquivoExiste } from '../../../test/bia';
import { tarefaNoBanco } from '../../../test/ia';
import { iaNutriPronta, liberarNoBanco, mensagemNoBanco } from '../../../test/ia-nutri';
import { consultorioDoChat, pacienteDoChat } from '../../../test/mensagens';
import { metaNoBanco, registroNoBanco } from '../../../test/metas';
import { ctxPaciente, emailsNaFila, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { envioDireto, RESPOSTAS_OK } from '../../../test/questionarios';
import { closeDb } from '@/db/client';
import { logger } from '@/lib/logger';
import { accessEvents, account, aniversarioAutorizacoes, appointments, auditLog, patientCadastro, consents, diaryEntries, examInterpretacoes, exams, examVersoes, finLancamentos, iaAutorizacoes, iaNutriConsentimentos, iaTarefas, iaUso, invites, lembretesRotina, lembretesRotinaEnvios, notifications, patients, privacyRequests, metasPaciente, metasRegistros, pushSubscriptions, questionarioEnvios, session, storedFiles, user } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { sealSecret } from '@/lib/crypto';
import { MSG_FINANCEIRO } from '@/modules/financeiro/constantes';
import { FinanceiroError } from '@/modules/financeiro/erros';
import { cancelarLancamento } from '@/modules/financeiro/lancamentos';
import { reservar } from '@/modules/ia/cota';
import { FINALIDADE_CONTEUDO } from '@/modules/notificacoes/mensagens';
import { getBoss, stopBoss } from '@/jobs/boss';
import { apagarArquivo, resolverCaminho, salvarArquivo } from '@/modules/plataforma/armazenamento';
import { registrarVerificacao, consultarVerificacao } from '@/modules/documentos/verificacao';
import { anonimizarDocumentosDoPaciente } from '@/modules/documentos/lgpd-documentos';
import { apagarIaNutriDoTitular } from '@/modules/ia/nutri-paciente/lgpd';
import { enviarComoNutri, enviarComoPaciente } from '@/modules/mensagens/envio';
import { listarTenantsParaVarredura } from '@/modules/plataforma/tenant-status';
import { cancelarEnvio } from '@/modules/questionarios/envios';
import { responderQuestionario } from '@/modules/questionarios/paciente';
import { criarTarefa } from '@/modules/tarefas/tarefas';
import { entradaDoFormulario, registrarAntropometria } from './antropometria';
import { registrarAtendimento } from './atendimentos';
import { PacienteBloqueadoError } from './base';
import { criarExame } from './exames';
import { anexosDoPaciente, anonimizarVencidos, apagarFotosDoDiario, apagarTarefasDosAnonimizados, arquivarPaciente, atenderPedidoExclusao, concluirExclusaoAtendida, desarquivarPaciente, LgpdError, MSG_LGPD, pedidosDoTitularAbertos, PRAZO_GUARDA_ANOS } from './lgpd';
import { gravarCadastro } from './cadastro';
import { criarPaciente } from './pacientes';
import { hojeNoFuso, somarDias } from './datas';
import { anthropometry, anthropometryFiles, anthropometryVersoes } from '@/db/schema';
import { apagarArquivosDasAvaliacoes, apagarArquivosDosAnonimizados, arquivosDeAvaliacaoRestantes, incluirArquivoDaAvaliacao } from './avaliacao-arquivos';
import type { Tx } from '@/db/client';

// Rodada 2 da T13: a varredura da anonimização (listarTenantsParaVarredura) só passa pelos tenants deste arquivo — os
// arquivos de teste rodam em paralelo no mesmo banco, cada um com o seu dataDir (implementação real por baixo)
vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});
// Plano 10A (T14): a ordem dos apagarArquivo (documentos antes dos anexos) e a falha simulada da etapa dos documentos
vi.mock('@/modules/plataforma/armazenamento', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/armazenamento')>();
  return { ...real, apagarArquivo: vi.fn(real.apagarArquivo) };
});
vi.mock('@/modules/documentos/lgpd-documentos', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/documentos/lgpd-documentos')>();
  return { ...real, anonimizarDocumentosDoPaciente: vi.fn(real.anonimizarDocumentosDoPaciente) };
});
// Plano 15 (P15-10): a falha simulada da etapa da IA Nutri no job exclusao-atendida
vi.mock('@/modules/ia/nutri-paciente/lgpd', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/ia/nutri-paciente/lgpd')>();
  return { ...real, apagarIaNutriDoTitular: vi.fn(real.apagarIaNutriDoTitular) };
});

// Plano 18 (RN-283): falhas simuladas na varredura, pelo `withTenant` de verdade — no contexto worker de um tenant
// marcado, a transação recusa um método do `tx`: `select` (a listagem dos vencidos usa; a rede do cadastro, as fotos e os
// envios não) ou, uma vez só, `execute` (a rede do cadastro, o primeiro passo do tenant)
// Plano 29: também `delete`, uma vez só (a rede das tarefas, o primeiro DELETE do tenant)
const falhas = vi.hoisted(() => ({ porTenant: new Map<string, { metodo: 'select' | 'execute' | 'delete'; umaVez: boolean }>() }));
vi.mock('./avaliacao-arquivos', async (importOriginal) => {
  const real = await importOriginal<typeof import('./avaliacao-arquivos')>();
  return {
    ...real,
    apagarArquivosDasAvaliacoes: vi.fn(real.apagarArquivosDasAvaliacoes),
    arquivosDeAvaliacaoRestantes: vi.fn(real.arquivosDeAvaliacaoRestantes),
    apagarArquivosDosAnonimizados: vi.fn(real.apagarArquivosDosAnonimizados),
  };
});

vi.mock('@/db/tenant', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/db/tenant')>();
  const withTenant: typeof real.withTenant = (ctx, fn, db) => {
    const f = ctx.role === 'worker' ? falhas.porTenant.get(ctx.tenantId) : undefined;
    if (!f) return real.withTenant(ctx, fn, db);
    const comFalha = (tx: Parameters<typeof fn>[0]) =>
      new Proxy(tx, {
        get(alvo, chave) {
          if (chave === f.metodo) {
            if (f.umaVez) falhas.porTenant.delete(ctx.tenantId);
            throw new Error(`falha simulada (${f.metodo}) 52998224725`);
          }
          const v = Reflect.get(alvo, chave, alvo) as unknown;
          return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(alvo) : v;
        },
      });
    return real.withTenant(ctx, (tx) => fn(comFalha(tx)), db);
  };
  return { ...real, withTenant };
});

const app = makeDb(inject('appDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-lgpd-'));
const now = new Date('2026-10-01T15:00:00Z');
const deps = { db: app.db, now, appUrl: 'http://localhost:3000', dataDir };
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});

/** Anonimização (job retencao-lgpd) só destes tenants. */
const anonimizarSo = (...ts: TenantDeTeste[]) => {
  vi.mocked(listarTenantsParaVarredura).mockResolvedValueOnce(ts.map((t) => ({ id: t.tenantId, fuso: t.tenant.fuso })));
  return anonimizarVencidos(app.db, now, { dataDir });
};
/** F-13: os jobs `exclusao-atendida` (aviso ao paciente depois das fotos) deste paciente. */
const jobsDaExclusao = async (patientId: string) =>
  (await (await getBoss()).findJobs<{ tenantId: string; patientId: string }>('exclusao-atendida')).map((j) => j.data).filter((d) => d.patientId === patientId);
const ler = async (ctx: Parameters<typeof withTenant>[0], id: string) => (await withTenant(ctx, (tx) => tx.select().from(patients).where(eq(patients.id, id)), app.db))[0];
const cadastro = (email: string) => ({ nome: 'Ana Souza', dataNascimento: '1991-03-10', sexo: 'F', email, telefone: '(11) 91234-5678', whatsappAutorizado: true });
/** D15: o titular como alvo de um conteúdo, com uma visualização e um favorito dele (gravados como a nutricionista). */
const usoDeConteudo = async (T: TenantDeTeste, patientId: string) => {
  const c = await novoConteudo(app.db, T, { visibilidade: 'pacientes', pacientes: [patientId] });
  await withTenant(
    T.ctx,
    async (tx) => {
      await tx.execute(sql`insert into content_views (tenant_id, content_id, patient_id, visto_em) values (${T.tenantId}, ${c.id}, ${patientId}, '2026-10-20T12:00:00Z')`);
      await tx.execute(sql`insert into content_favorites (tenant_id, content_id, patient_id, created_at) values (${T.tenantId}, ${c.id}, ${patientId}, '2026-10-20T12:05:00Z')`);
    },
    app.db,
  );
};
/** D15: visualizações, favoritos e alvos de conteúdo do titular. */
const contagemDeConteudo = async (T: TenantDeTeste, patientId: string) =>
  (
    await withTenant(
      T.ctx,
      (tx) =>
        tx.execute(sql`select (select count(*) from content_views where patient_id = ${patientId})::int as v, (select count(*) from content_favorites where patient_id = ${patientId})::int as f,
          (select count(*) from content_audience where patient_id = ${patientId})::int as a`),
      app.db,
    )
  ).rows[0];

/** Plano 17: os lembretes de rotina (e as marcas do último envio, STAFF_ONLY) e a pausa do paciente, lidos pela equipe. */
const lembretesDe = async (T: TenantDeTeste, patientId: string) =>
  withTenant(
    T.ctx,
    async (tx) => ({
      lembretes: (await tx.select({ id: lembretesRotina.id }).from(lembretesRotina).where(eq(lembretesRotina.patientId, patientId))).length,
      envios: (await tx.select({ id: lembretesRotinaEnvios.lembreteId }).from(lembretesRotinaEnvios).where(eq(lembretesRotinaEnvios.patientId, patientId))).length,
      pausa: (await tx.select({ em: patients.lembretesPausadosEm }).from(patients).where(eq(patients.id, patientId)))[0].em,
    }),
    app.db,
  );
/** Plano 17: água (com a marca do envio, gravada pelo worker) e um livre do paciente. */
const lembretesNoBanco = async (T: TenantDeTeste, patientId: string) => {
  const [agua, livre] = await withTenant(
    T.ctx,
    (tx) =>
      tx
        .insert(lembretesRotina)
        .values([
          { tenantId: T.tenantId, patientId, tipo: 'agua', config: { inicio: '08:00', fim: '20:00', intervaloMin: 120, dias: [0, 1, 2, 3, 4, 5, 6] }, criadoPor: T.nutriId },
          { tenantId: T.tenantId, patientId, tipo: 'livre', texto: 'Caminhar 20 minutos', config: { horarios: ['18:00'], dias: [1, 3, 5] }, criadoPor: T.nutriId },
        ])
        .returning(),
    app.db,
  );
  await withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => tx.insert(lembretesRotinaEnvios).values({ lembreteId: agua.id, tenantId: T.tenantId, patientId, ultimoSlotEm: now }), app.db);
  return { agua, livre };
};

describe('arquivar (US-018 "Arquivar", RN-08)', () => {
  it('arquiva (o prontuário fica), apaga o convite pendente e desarquiva; bloqueado não desarquiva', async () => {
    const T = await novoTenant(app.db);
    const p = await criarPaciente(T.ctx, T.tenant, cadastro(`arq-${randomUUID().slice(0, 8)}@ex.com`), deps);
    await arquivarPaciente(T.ctx, p.id, app.db);
    expect((await ler(T.ctx, p.id)).status).toBe('arquivado');
    expect(await app.db.select().from(invites).where(and(eq(invites.patientId, p.id), isNull(invites.usadoEm)))).toEqual([]);
    await desarquivarPaciente(T.ctx, p.id, app.db);
    expect((await ler(T.ctx, p.id)).status).toBe('ativo');
    const bloqueado = await novoPaciente(app.db, T.ctx, { status: 'bloqueado' });
    await expect(desarquivarPaciente(T.ctx, bloqueado.id, app.db)).rejects.toBeInstanceOf(PacienteBloqueadoError);
  });
});

describe('atender pedido de exclusão durante a guarda (US-018, RNF-08)', () => {
  it('apaga as inscrições de push do paciente (só as dele, D14); com o nome errado, nada é apagado', async () => {
    const T = await novoTenant(app.db);
    const [ana, bia] = [await novoPaciente(app.db, T.ctx), await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' })];
    for (const p of [ana, ana, bia]) {
      await withTenant(T.ctx, (tx) => tx.insert(pushSubscriptions).values({ tenantId: T.tenantId, patientId: p.id, endpoint: `https://push.example.test/${randomUUID()}`, p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) }), app.db);
    }
    await expect(atenderPedidoExclusao(T.ctx, T.tenant, ana.id, 'Outro nome', deps)).rejects.toThrow(MSG_LGPD.confirmarNome);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(pushSubscriptions), app.db)).toHaveLength(3); // recusado: nada apagado
    await usoDeConteudo(T, ana.id);
    await usoDeConteudo(T, bia.id);
    await atenderPedidoExclusao(T.ctx, T.tenant, ana.id, ana.nome, deps);
    const restam = await withTenant(T.ctx, (tx) => tx.select().from(pushSubscriptions), app.db);
    expect(restam.map((s) => s.patientId)).toEqual([bia.id]);
    // D15: sai das audiências de conteúdo (US-018), sem uso em conteúdo (RNF-08) — só ela
    expect(await contagemDeConteudo(T, ana.id)).toEqual({ v: 0, f: 0, a: 0 });
    expect(await contagemDeConteudo(T, bia.id)).toEqual({ v: 1, f: 1, a: 1 });
  });

  it('Plano 17: exclusão atendida apaga os lembretes e as marcas e limpa a pausa — também o lembrete que o paciente desligou; só os dele', async () => {
    const T = await novoTenant(app.db);
    const [ana, bia] = [await novoPaciente(app.db, T.ctx), await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' })];
    const { livre } = await lembretesNoBanco(T, ana.id);
    await lembretesNoBanco(T, bia.id);
    const comoAna = ctxPaciente(T.tenantId, ana.id);
    // o paciente desliga um lembrete (a equipe sozinha não o apagaria: gatilho lembretes_rotina_sem_apagar) e pausa todos
    await withTenant(comoAna, (tx) => tx.update(lembretesRotina).set({ desligadoPeloPacienteEm: new Date() }).where(eq(lembretesRotina.id, livre.id)), app.db);
    await withTenant(comoAna, (tx) => tx.update(patients).set({ lembretesPausadosEm: new Date() }).where(eq(patients.id, ana.id)), app.db);
    expect(await lembretesDe(T, ana.id)).toMatchObject({ lembretes: 2, envios: 1, pausa: expect.any(Date) });
    await atenderPedidoExclusao(T.ctx, T.tenant, ana.id, ana.nome, deps);
    expect(await lembretesDe(T, ana.id)).toEqual({ lembretes: 0, envios: 0, pausa: null });
    expect((await ler(T.ctx, ana.id)).status).toBe('bloqueado');
    expect(await lembretesDe(T, bia.id)).toEqual({ lembretes: 2, envios: 1, pausa: null });
  });

  it('D13: o pedido atendido apaga os acessos do titular ao portal (access_events) — só os dele', async () => {
    const T = await novoTenant(app.db);
    const [ana, bia] = [await novoPaciente(app.db, T.ctx), await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' })];
    for (const p of [ana, bia]) await withTenant(T.ctx, (tx) => tx.insert(accessEvents).values({ tenantId: T.tenantId, patientId: p.id, dia: '2026-09-10' }), app.db);
    await atenderPedidoExclusao(T.ctx, T.tenant, ana.id, ana.nome, deps);
    const restam = await withTenant(T.ctx, (tx) => tx.select({ patientId: accessEvents.patientId }).from(accessEvents), app.db);
    expect(restam.map((r) => r.patientId)).toEqual([bia.id]);
  });

  it('confirmar com outro nome não muda nada; com o nome (sem diferenciar maiúsculas/espaços) bloqueia, apaga opt-ins, conclui o pedido, audita e avisa o paciente', async () => {
    const T = await novoTenant(app.db, 'Debby Silva');
    const email = `exc-${randomUUID().slice(0, 8)}@ex.com`;
    const p = await criarPaciente(T.ctx, T.tenant, cadastro(email), deps);
    await registrarAtendimento(T.ctx, T.tenant, p.id, { data: '2026-09-15', notasPrivadas: '', orientacoes: '' }, deps);
    await expect(atenderPedidoExclusao(T.ctx, T.tenant, p.id, 'Ana', deps)).rejects.toThrow(MSG_LGPD.confirmarNome);
    expect((await ler(T.ctx, p.id)).status).toBe('ativo');

    const r = await atenderPedidoExclusao(T.ctx, T.tenant, p.id, '  ana   SOUZA ', deps);
    // JUR-01 (Res. CFN 594/2017, art. 3º, VI, "b"): o prazo conta do último registro do prontuário, que é o próprio
    // bloqueio (hoje, 01/10, no fuso do consultório) — não do atendimento de 15/09
    expect(r).toEqual({ anonimizarApos: `${2026 + PRAZO_GUARDA_ANOS}-10-01` });
    const b = await ler(T.ctx, p.id);
    expect(b).toMatchObject({ status: 'bloqueado', whatsappOptinEm: null, whatsappOptinOrigem: null, anonimizarApos: '2046-10-01', nome: 'Ana Souza' });
    expect(b.bloqueadoEm?.toISOString()).toBe(now.toISOString());
    expect(b.whatsappOptoutEm?.toISOString()).toBe(now.toISOString());
    const [pedido] = await withTenant(T.ctx, (tx) => tx.select().from(privacyRequests).where(eq(privacyRequests.patientId, p.id)), app.db);
    expect(pedido).toMatchObject({ tipo: 'exclusao', status: 'concluido', prazo: '2026-10-16' });
    expect(await app.db.select().from(invites).where(and(eq(invites.patientId, p.id), isNull(invites.usadoEm)))).toEqual([]);
    const log = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'bloquear'))), app.db);
    expect(log[0]).toMatchObject({ entidade: 'patients', actorUserId: T.nutriId });
    // F-13: o aviso ao paciente sai pelo job exclusao-atendida, depois de apagar as fotos do diário
    expect(await emailsNaFila('exclusao_atendida', email)).toEqual([]);
    expect(await jobsDaExclusao(p.id)).toEqual([{ tenantId: T.tenantId, patientId: p.id }]);
    expect(await concluirExclusaoAtendida({ tenantId: T.tenantId, patientId: p.id }, { db: app.db, dataDir, ultimaTentativa: false })).toBe('avisado');
    const [msg] = await emailsNaFila('exclusao_atendida', email);
    expect(msg).toMatchObject({ nome: 'Ana Souza', nutri: 'Debby Silva', anonimizarApos: '01/10/2046' });
    // prontuário mantido e só para consulta
    await expect(registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-10-01', pesoKg: '60', alturaCm: '165', protocolo: 'nenhum' }), deps)).rejects.toBeInstanceOf(
      PacienteBloqueadoError,
    );
  });

  it('JUR-01: paciente com atendimento antigo — o prazo começa no bloqueio (último registro do prontuário), não no atendimento', async () => {
    const T = await novoTenant(app.db);
    const p = await criarPaciente(T.ctx, T.tenant, cadastro(`antigo-${randomUUID().slice(0, 8)}@ex.com`), deps);
    await registrarAtendimento(T.ctx, T.tenant, p.id, { data: '2019-05-20', notasPrivadas: '', orientacoes: '' }, deps);
    const r = await atenderPedidoExclusao(T.ctx, T.tenant, p.id, 'Ana Souza', deps);
    expect(r.anonimizarApos).toBe(`${2026 + PRAZO_GUARDA_ANOS}-10-01`); // não 2039-05-20
    expect((await ler(T.ctx, p.id)).anonimizarApos).toBe('2046-10-01');
  });

  it('JUR-01: a data do bloqueio é a do fuso do consultório (22h30 em São Paulo já é o dia seguinte em UTC)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await atenderPedidoExclusao(T.ctx, T.tenant, p.id, 'Ana Souza', { ...deps, now: new Date('2026-10-02T01:30:00Z') });
    expect(r.anonimizarApos).toBe('2046-10-01');
  });

  it('pedido já aberto (registrado pelo portal no Plano 06) é concluído, sem criar outro; sem atendimento, conta da data do bloqueio', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await withTenant(T.ctx, (tx) => tx.insert(privacyRequests).values({ tenantId: T.tenantId, patientId: p.id, tipo: 'exclusao', prazo: '2026-10-10' }), app.db);
    const r = await atenderPedidoExclusao(T.ctx, T.tenant, p.id, 'Ana Souza', deps);
    expect(r.anonimizarApos).toBe('2046-10-01');
    const pedidos = await withTenant(T.ctx, (tx) => tx.select().from(privacyRequests).where(eq(privacyRequests.patientId, p.id)), app.db);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0]).toMatchObject({ status: 'concluido', prazo: '2026-10-10' });
    await expect(atenderPedidoExclusao(T.ctx, T.tenant, p.id, 'Ana Souza', deps)).rejects.toBeInstanceOf(PacienteBloqueadoError);
  });
  it('decisão do dono (fechamento): as consultas FUTURAS do paciente são canceladas na mesma transação, pelo "sistema", sem aviso ao paciente; as pendências delas viram "ignorada" (sem texto cifrado); a nutricionista recebe UM aviso', async () => {
    const T = await novoTenant(app.db);
    const nutriEmail = (await app.db.select({ email: user.email }).from(user).where(eq(user.id, T.nutriId)))[0].email;
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza Lima' });
    const bia = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const h = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`);
    const futura = await consultaDireta(app.db, T.ctx, ana.id, h('2026-10-20', '14:00'));
    const confirmada = await consultaDireta(app.db, T.ctx, ana.id, h('2026-11-03', '09:00'), 60, { status: 'confirmada', confirmadaVia: 'link' });
    const passada = await consultaDireta(app.db, T.ctx, ana.id, h('2026-09-20', '14:00'));
    const jaCancelada = await consultaDireta(app.db, T.ctx, ana.id, h('2026-10-22', '14:00'), 60, { status: 'cancelada', canceladoPor: 'nutri', canceladaEm: h('2026-09-25', '10:00') });
    const daBia = await consultaDireta(app.db, T.ctx, bia.id, h('2026-10-21', '14:00'));
    const notif = (appointmentId: string, patientId: string, inicio: Date, extra: Partial<typeof notifications.$inferInsert>) => ({
      tenantId: T.tenantId, patientId, appointmentId, inicioConsulta: inicio, canal: 'email', tipo: 'lembrete_24h', agendadaPara: new Date(inicio.getTime() - 86_400_000), ...extra,
    });
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values([
      notif(futura, ana.id, h('2026-10-20', '14:00'), {}),
      notif(futura, ana.id, h('2026-10-20', '14:00'), { canal: 'whatsapp', conteudoSelado: sealSecret('texto pronto', FINALIDADE_CONTEUDO) }),
      notif(futura, ana.id, h('2026-10-20', '14:00'), { tipo: 'consulta_marcada', status: 'enviada', enviadaEm: h('2026-09-30', '10:00'), agendadaPara: h('2026-09-30', '10:00') }),
      notif(confirmada, ana.id, h('2026-11-03', '09:00'), { tipo: 'lembrete_2h', canal: 'push' }),
      notif(daBia, bia.id, h('2026-10-21', '14:00'), {}),
    ]), app.db);

    await atenderPedidoExclusao(T.ctx, T.tenant, ana.id, 'Ana Souza Lima', deps);

    const consultas = await withTenant(T.ctx, (tx) => tx.select().from(appointments), app.db);
    const de = (id: string) => consultas.find((c) => c.id === id)!;
    for (const id of [futura, confirmada]) expect(de(id)).toMatchObject({ status: 'cancelada', canceladoPor: 'sistema', canceladaEm: now, motivoCancelamento: null, pedidoRemarcacaoEm: null });
    expect(de(passada)).toMatchObject({ status: 'agendada', canceladoPor: null });
    expect(de(jaCancelada)).toMatchObject({ canceladoPor: 'nutri', canceladaEm: h('2026-09-25', '10:00') });
    expect(de(daBia)).toMatchObject({ status: 'agendada' });

    const ns = await withTenant(T.ctx, (tx) => tx.select().from(notifications), app.db);
    const daAna = ns.filter((n) => n.patientId === ana.id);
    // nada pendente da Ana; nenhum "Consulta cancelada" para ela; o que já saiu fica como está
    expect(daAna.filter((n) => n.status === 'pendente')).toEqual([]);
    expect(daAna.filter((n) => n.tipo === 'consulta_cancelada')).toEqual([]);
    expect(daAna.filter((n) => n.status === 'ignorada').map((n) => [n.tipo, n.canal, n.motivoIgnorada, n.conteudoSelado]).sort()).toEqual(
      [['lembrete_24h', 'email', 'consulta_cancelada', null], ['lembrete_24h', 'whatsapp', 'consulta_cancelada', null], ['lembrete_2h', 'push', 'consulta_cancelada', null]].sort(),
    );
    expect(daAna.find((n) => n.tipo === 'consulta_marcada')).toMatchObject({ status: 'enviada' });
    expect(ns.filter((n) => n.patientId === bia.id).map((n) => n.status)).toEqual(['pendente']);

    // para a paciente, só o e-mail de sempre do pedido atendido (F-13: pelo job, depois das fotos); para a nutricionista, UM aviso, sem dado de saúde
    await concluirExclusaoAtendida({ tenantId: T.tenantId, patientId: ana.id }, { db: app.db, dataDir, ultimaTentativa: false });
    expect((await emailsNaFila('exclusao_atendida', ana.email))).toHaveLength(1);
    expect(await emailsNaFila('exclusao_consultas_canceladas', nutriEmail)).toEqual([{ tipo: 'exclusao_consultas_canceladas', para: nutriEmail, paciente: 'Ana', quantidade: 2 }]);

    // o gatilho de auditoria registra o cancelamento como a nutricionista que atendeu o pedido (entidade "agenda")
    const logs = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.entidade, 'agenda'), eq(auditLog.acao, 'alterar'))), app.db);
    expect(logs.map((l) => l.entidadeId).sort()).toEqual([futura, confirmada].sort());
    for (const l of logs) expect(l).toMatchObject({ patientId: ana.id, actorUserId: T.nutriId });

    // Bia: 1 consulta futura → um aviso só dela; Cris (só consulta passada) → nenhum aviso
    await atenderPedidoExclusao(T.ctx, T.tenant, bia.id, 'Bia Lima', deps);
    expect((await withTenant(T.ctx, (tx) => tx.select().from(appointments).where(eq(appointments.id, daBia)), app.db))[0]).toMatchObject({ status: 'cancelada', canceladoPor: 'sistema' });
    const cris = await novoPaciente(app.db, T.ctx, { nome: 'Cris Dias' });
    await consultaDireta(app.db, T.ctx, cris.id, h('2026-09-10', '10:00'));
    await atenderPedidoExclusao(T.ctx, T.tenant, cris.id, 'Cris Dias', deps);
    expect((await emailsNaFila('exclusao_consultas_canceladas', nutriEmail)).map((m) => [m.paciente, m.quantidade])).toEqual([['Ana', 2], ['Bia', 1]]);
  });

  it('paciente arquivado também pode ter o pedido atendido e passa a bloqueado', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { status: 'arquivado' });
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, 'Ana Souza', deps);
    expect((await ler(T.ctx, p.id)).status).toBe('bloqueado');
  });

  it('Plano 11 (spec §5.3): exclusão atendida cancela a leitura na fila (estorno) e esvazia a sugestão pronta, na hora', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const naFila = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'na_fila', reservaMicroUsd: 500_000 });
    // reserva num "mês da plataforma" só deste teste (o contador global é compartilhado entre os arquivos)
    const mesDoTeste = new Date('2087-10-15T15:00:00Z');
    await withTenant(T.ctx, (tx) => reservar(tx, { tenantId: T.tenantId, tarefaId: naFila, tipo: 'leitura_exame', modelo: 'claude-opus-5-5', promptVersao: 't', microUsd: 500_000, agora: mesDoTeste, tetoGlobalMicroUsd: 50_000_000 }), app.db);
    const resultado = { versao: 1 as const, dataColeta: null, linhas: [], descartadas: 0 };
    const pronta = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'pronta', resultado });
    const doOutro = await tarefaNoBanco(app.db, T.ctx, outro.id, null, { status: 'pronta', resultado });
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, 'Ana Souza', { db: app.db, now });
    const ts = await withTenant(T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.patientId, p.id)), app.db);
    expect(ts.map((t) => [t.id, t.status, t.resultado])).toEqual(expect.arrayContaining([[naFila, 'cancelada', null], [pronta, 'cancelada', null]]));
    expect(ts.find((t) => t.id === naFila)).toMatchObject({ encerradoPor: T.nutriId });
    expect(ts.find((t) => t.id === naFila)?.encerradoEm?.toISOString()).toBe(now.toISOString());
    const [u] = await withTenant(T.ctx, (tx) => tx.select().from(iaUso).where(eq(iaUso.tarefaId, naFila)), app.db);
    expect(u.situacao).toBe('estornado');
    // só as do titular
    const [b] = await withTenant(T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.id, doOutro)), app.db);
    expect(b).toMatchObject({ status: 'pronta', resultado });
  });
});

describe('fim do prazo de guarda (job diário de retenção)', () => {
  it('anonimiza nome, e-mail, telefone e nascimento, solta a conta, apaga os anexos de /data e audita como Sistema; é idempotente', async () => {
    const T = await novoTenant(app.db);
    const uid = randomUUID();
    await app.db.insert(user).values({ id: uid, name: 'Ana', email: `conta-${uid.slice(0, 8)}@ex.com`, appRole: 'paciente' });
    const p = await novoPaciente(app.db, T.ctx, { telefoneE164: '+5511912345678', userId: uid });
    const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500)]);
    await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Hemograma', data: '2026-09-01', valores: [], arquivo: PDF }, deps);
    const [exame] = await withTenant(T.ctx, (tx) => tx.select().from(exams).where(eq(exams.patientId, p.id)), app.db);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-30' }).where(eq(patients.id, p.id)), app.db);
    const futuro = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2046-09-30' });
    const noDia = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-10-01' }); // hoje em São Paulo
    // rodada 2 da T13: um tenant que não é desta varredura (outro arquivo de teste, rodando ao mesmo tempo, com outro dataDir)
    const alheio = await novoTenant(app.db);
    const deOutroArquivo = await novoPaciente(app.db, alheio.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-30' });

    const r = await anonimizarSo(T);
    expect(r.anonimizados).toBeGreaterThanOrEqual(1);
    const a = await ler(T.ctx, p.id);
    expect(a).toMatchObject({ nome: 'Paciente anonimizado', email: `anonimo-${p.id}@anonimizado.invalid`, telefoneE164: null, dataNascimento: null, userId: null, status: 'bloqueado' });
    expect(a.anonimizadoEm?.toISOString()).toBe(now.toISOString());
    expect(existsSync(path.join(dataDir, exame.arquivoPath!))).toBe(false);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles), app.db)).toEqual([]);
    expect((await withTenant(T.ctx, (tx) => tx.select().from(exams).where(eq(exams.id, exame.id)), app.db))[0].arquivoPath).toBeNull(); // o exame (valores) fica
    const log = await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'anonimizar'))), app.db);
    expect(log).toHaveLength(1);
    expect(log[0].actorUserId).toBeNull();
    expect((await ler(T.ctx, futuro.id)).anonimizadoEm).toBeNull(); // prazo ainda não venceu
    expect((await ler(T.ctx, noDia.id)).anonimizadoEm).toBeNull(); // "guardado até 01/10": no próprio dia, ainda não
    expect((await ler(alheio.ctx, deOutroArquivo.id)).anonimizadoEm, 'a varredura do teste só passa pelos próprios tenants').toBeNull();

    await anonimizarSo(T);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'anonimizar'))), app.db)).toHaveLength(1);
  });

  it('rodada 1: a anonimização apaga também as inscrições de push gravadas depois do pedido (só as do vínculo)', async () => {
    const T = await novoTenant(app.db);
    const vencido = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    for (const p of [vencido, vencido, outro]) {
      await withTenant(T.ctx, (tx) => tx.insert(pushSubscriptions).values({ tenantId: T.tenantId, patientId: p.id, endpoint: `https://push.example.test/${randomUUID()}`, p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) }), app.db);
    }
    // R9 (D15): alvo, visualização e favorito de conteúdo gravados depois do bloqueio também saem
    await usoDeConteudo(T, vencido.id);
    await usoDeConteudo(T, outro.id);
    await anonimizarSo(T);
    expect((await ler(T.ctx, vencido.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    const restam = await withTenant(T.ctx, (tx) => tx.select().from(pushSubscriptions), app.db);
    expect(restam.map((s) => s.patientId)).toEqual([outro.id]);
    expect(await contagemDeConteudo(T, vencido.id)).toEqual({ v: 0, f: 0, a: 0 });
    expect(await contagemDeConteudo(T, outro.id)).toEqual({ v: 1, f: 1, a: 1 });
  });

  it('Plano 17: a anonimização apaga os lembretes e as marcas e limpa a pausa (gravados depois do bloqueio); só os do titular', async () => {
    const T = await novoTenant(app.db);
    const vencido = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    await lembretesNoBanco(T, outro.id);
    // gravados no contexto worker (a sessão nutri não grava a marca do paciente nem a pausa): sobra de antes do bloqueio
    const worker = { tenantId: T.tenantId, role: 'worker' as const };
    await withTenant(
      worker,
      async (tx) => {
        const [l] = await tx
          .insert(lembretesRotina)
          .values({ tenantId: T.tenantId, patientId: vencido.id, tipo: 'suplemento', texto: 'Vitamina D', config: { horarios: ['08:00'], dias: [1] }, desligadoPeloPacienteEm: now, criadoPor: T.nutriId })
          .returning();
        await tx.insert(lembretesRotinaEnvios).values({ lembreteId: l.id, tenantId: T.tenantId, patientId: vencido.id, ultimoSlotEm: now });
        await tx.update(patients).set({ lembretesPausadosEm: now }).where(eq(patients.id, vencido.id));
      },
      app.db,
    );
    expect(await lembretesDe(T, vencido.id)).toEqual({ lembretes: 1, envios: 1, pausa: now });
    await anonimizarSo(T);
    expect((await ler(T.ctx, vencido.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    expect(await lembretesDe(T, vencido.id)).toEqual({ lembretes: 0, envios: 0, pausa: null });
    expect(await lembretesDe(T, outro.id)).toEqual({ lembretes: 2, envios: 1, pausa: null });
  });

  it('D13: a anonimização apaga os acessos ao portal gravados depois do bloqueio (só os do titular anonimizado)', async () => {
    const T = await novoTenant(app.db);
    const vencido = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    for (const p of [vencido, outro]) await withTenant(T.ctx, (tx) => tx.insert(accessEvents).values({ tenantId: T.tenantId, patientId: p.id, dia: '2026-09-20' }), app.db);
    await anonimizarSo(T);
    expect((await ler(T.ctx, vencido.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    const restam = await withTenant(T.ctx, (tx) => tx.select({ patientId: accessEvents.patientId }).from(accessEvents), app.db);
    expect(restam.map((r) => r.patientId)).toEqual([outro.id]);
  });

  it('Tarefa 15 (D10, D13): apaga o motivo do cancelamento, o link online e o destino do WhatsApp; os aceites do termo ficam sem IP e sem a conta', async () => {
    const T = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const uid = randomUUID();
    await app.db.insert(user).values({ id: uid, name: 'Ana', email: `conta-${uid.slice(0, 8)}@ex.com`, appRole: 'paciente' });
    const p = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-30', userId: uid });
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const cancelada = await consultaDireta(app.db, T.ctx, p.id, new Date('2026-09-10T12:00:00Z'), 60, {
      modalidade: 'online', linkOnline: 'https://meet.example/ana-souza', status: 'cancelada', canceladoPor: 'nutri', canceladaEm: now, motivoCancelamento: 'Viagem com a Ana',
    });
    const presencial = await consultaDireta(app.db, T.ctx, p.id, new Date('2026-09-11T12:00:00Z'), 60, { status: 'realizada' });
    const daBia = await consultaDireta(app.db, T.ctx, outro.id, new Date('2026-09-12T12:00:00Z'), 60, { status: 'cancelada', canceladoPor: 'nutri', canceladaEm: now, motivoCancelamento: 'Viagem da Bia' });
    const inicio = new Date('2026-09-10T12:00:00Z');
    await withTenant(T.ctx, (tx) => tx.insert(notifications).values([
      { tenantId: T.tenantId, patientId: p.id, appointmentId: cancelada, inicioConsulta: inicio, canal: 'whatsapp', tipo: 'lembrete_24h', status: 'enviada', agendadaPara: new Date('2026-09-09T12:00:00Z'), enviadaEm: new Date('2026-09-09T12:00:00Z'), providerJid: '5511912345678@s.whatsapp.net', providerMsgId: `msg-${randomUUID()}` },
      { tenantId: T.tenantId, patientId: p.id, canal: 'whatsapp', tipo: 'convite_paciente', status: 'pendente', agendadaPara: now, conteudoSelado: 'selado-de-teste' },
    ]), app.db);
    await app.db.insert(consents).values([
      { userId: uid, tenantId: T.tenantId, termoVersao: 'termo-v1', aceitoEm: new Date('2026-01-01T12:00:00Z'), ip: '198.51.100.7' }, // pela conta (convite)
      { tenantId: T.tenantId, patientId: p.id, termoVersao: 'termo-v1', aceitoEm: new Date('2026-02-01T12:00:00Z'), ip: '198.51.100.8' }, // página pública, mesma versão
      { tenantId: T.tenantId, patientId: p.id, termoVersao: 'termo-v2', aceitoEm: new Date('2026-03-01T12:00:00Z'), ip: '198.51.100.9' },
      { userId: uid, tenantId: B.tenantId, termoVersao: 'termo-v1', aceitoEm: new Date('2026-04-01T12:00:00Z'), ip: '198.51.100.10' }, // a mesma conta em outro consultório
      { tenantId: T.tenantId, patientId: outro.id, termoVersao: 'termo-v1', aceitoEm: new Date('2026-05-01T12:00:00Z'), ip: '198.51.100.11' },
    ]);

    await anonimizarSo(T);
    expect((await ler(T.ctx, p.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    const cs = await withTenant(T.ctx, (tx) => tx.select().from(appointments), app.db);
    const de = (id: string) => cs.find((c) => c.id === id)!;
    expect(de(cancelada)).toMatchObject({ motivoCancelamento: null, linkOnline: 'https://anonimizado.invalid', status: 'cancelada', modalidade: 'online' });
    expect(de(presencial)).toMatchObject({ linkOnline: null, status: 'realizada' });
    expect(de(daBia).motivoCancelamento).toBe('Viagem da Bia'); // só o titular
    const ns = await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(eq(notifications.patientId, p.id)), app.db);
    expect(ns.map((n) => [n.tipo, n.status, n.motivoIgnorada, n.providerJid, n.conteudoSelado]).sort()).toEqual([
      ['convite_paciente', 'ignorada', 'paciente_inativo', null, null],
      ['lembrete_24h', 'enviada', null, null, null],
    ]);
    const aceites = await app.db.select().from(consents).where(eq(consents.tenantId, T.tenantId));
    const resumo = aceites.map((c) => [c.patientId, c.userId, c.termoVersao, c.aceitoEm.toISOString(), c.ip]).sort((a, b) => `${a[0]}${a[2]}`.localeCompare(`${b[0]}${b[2]}`));
    expect(resumo).toEqual(
      [
        [p.id, null, 'termo-v1', '2026-01-01T12:00:00.000Z', null], // fica um por versão, com a data mais antiga
        [p.id, null, 'termo-v2', '2026-03-01T12:00:00.000Z', null],
        [outro.id, null, 'termo-v1', '2026-05-01T12:00:00.000Z', '198.51.100.11'],
      ].sort((a, b) => `${a[0]}${a[2]}`.localeCompare(`${b[0]}${b[2]}`)),
    );
    expect((await app.db.select().from(consents).where(eq(consents.tenantId, B.tenantId))).map((c) => [c.userId, c.ip])).toEqual([[uid, '198.51.100.10']]);
  });

  it('app_anonimizar_aceites: só no contexto worker e só para paciente bloqueado ainda não anonimizado (42501)', async () => {
    const T = await novoTenant(app.db);
    const ativo = await novoPaciente(app.db, T.ctx);
    const bloqueado = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2046-01-01' });
    const codigo = (e: unknown) => ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code;
    const chamar = (ctx: Parameters<typeof withTenant>[0], id: string) => withTenant(ctx, (tx) => tx.execute(sql`select app_anonimizar_aceites(${id})`), app.db);
    await expect(chamar(T.ctx, bloqueado.id)).rejects.toSatisfy((e) => codigo(e) === '42501'); // nutri
    await expect(chamar({ tenantId: T.tenantId, role: 'worker' }, ativo.id)).rejects.toSatisfy((e) => codigo(e) === '42501');
    await expect(chamar({ tenantId: randomUUID(), role: 'worker' }, bloqueado.id)).rejects.toSatisfy((e) => codigo(e) === '42501'); // outro tenant
    await expect(app.db.execute(sql`update consents set ip = null where false`)).rejects.toSatisfy((e) => codigo(e) === '42501'); // append-only para a aplicação
  });

  it('nome digitado errado ou paciente de outro tenant: nada acontece', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const pB = await novoPaciente(app.db, B.ctx);
    await expect(atenderPedidoExclusao(A.ctx, A.tenant, pB.id, 'Ana Souza', deps)).rejects.toThrow();
    expect((await ler(B.ctx, pB.id)).status).toBe('ativo');
    await expect(atenderPedidoExclusao(B.ctx, B.tenant, pB.id, '', deps)).rejects.toBeInstanceOf(LgpdError);
  });

  it('Plano 11: a anonimização apaga as linhas de ia_tarefas do paciente (o registro técnico fica em ia_uso)', async () => {
    // paciente bloqueado com anonimizar_apos no passado + uma tarefa "aplicada" e a linha de ia_uso dela
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', bloqueadoEm: now, anonimizarApos: '2020-01-01' });
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const id = await tarefaNoBanco(app.db, T.ctx, p.id, null, { status: 'aplicada', linhasAplicadas: 1, encerradoEm: now });
    const doOutro = await tarefaNoBanco(app.db, T.ctx, outro.id, null, { status: 'aplicada', linhasAplicadas: 1, encerradoEm: now });
    await withTenant(T.ctx, (tx) => tx.insert(iaUso).values({ tenantId: T.tenantId, tarefaId: id, tipo: 'leitura_exame', modelo: 'claude-opus-5-5', promptVersao: 't', custoMicroUsd: 10, situacao: 'confirmado', mes: '2026-10' }), app.db);
    await anonimizarSo(T);
    expect((await ler(T.ctx, p.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    expect(await withTenant(T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.patientId, p.id)), app.db)).toEqual([]);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(iaUso).where(eq(iaUso.tarefaId, id)), app.db)).toHaveLength(1);
    expect(await withTenant(T.ctx, (tx) => tx.select({ id: iaTarefas.id }).from(iaTarefas).where(eq(iaTarefas.patientId, outro.id)), app.db)).toEqual([{ id: doOutro }]);
  });

  it('Plano 16 (§10): a anonimização trata a refeição do plano como o texto do diário — o registro fica, a identificação sai', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-30' });
    await withTenant(T.ctx, (tx) => tx.insert(diaryEntries).values({ tenantId: T.tenantId, patientId: p.id, refeicao: 'Almoço', texto: 'arroz', resposta: 'outra_coisa', refeicaoDoPlano: 'Almoço · 12:30' }), app.db);
    await anonimizarSo(T);
    expect((await ler(T.ctx, p.id)).nome).toBe('Paciente anonimizado');
    const [e] = await withTenant(T.ctx, (tx) => tx.select().from(diaryEntries).where(eq(diaryEntries.patientId, p.id)), app.db);
    expect(e).toMatchObject({ texto: 'arroz', resposta: 'outra_coisa', refeicaoDoPlano: 'Almoço · 12:30' });
  });
});

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 1)]);
/** Registro do diário com a foto convertida (e, se `original`, também o original ainda não convertido). */
async function registroComFoto(T: TenantDeTeste, patientId: string, o: { original?: boolean } = {}) {
  const foto = await salvarArquivo(T.ctx, { tipo: 'diario_foto', conteudo: JPEG, permitidos: ['jpg'], patientId }, { db: app.db, dataDir });
  const original = o.original ? await salvarArquivo(T.ctx, { tipo: 'diario_foto_original', conteudo: JPEG, permitidos: ['jpg'], patientId }, { db: app.db, dataDir }) : null;
  const [e] = await withTenant(T.ctx, (tx) => tx.insert(diaryEntries).values({ tenantId: T.tenantId, patientId, refeicao: 'Almoço', fotoPath: foto.caminho, fotoOriginalPath: original?.caminho ?? null, fotoStatus: 'pronta' }).returning(), app.db);
  return { entrada: e, caminhos: [foto.caminho, ...(original ? [original.caminho] : [])] };
}

describe('Plano 06: diário, pedidos do titular e conta na LGPD', () => {
  it('apagarFotosDoDiario depois do atendimento: as fotos (e o original) saem do disco e da cota; o registro fica, com a foto "removida"; idempotente', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { entrada, caminhos } = await registroComFoto(T, p.id, { original: true });
    expect((await withTenant(T.ctx, (tx) => anexosDoPaciente(tx, p.id), app.db)).sort()).toEqual([...caminhos].sort()); // a anonimização também as apaga
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, { db: app.db });
    expect(await apagarFotosDoDiario(T.ctx, p.id, { db: app.db, dataDir })).toBe(2);
    const [e] = await withTenant(T.ctx, (tx) => tx.select().from(diaryEntries).where(eq(diaryEntries.id, entrada.id)), app.db);
    expect(e).toMatchObject({ fotoPath: null, fotoOriginalPath: null, fotoStatus: 'removida', refeicao: 'Almoço' });
    for (const c of caminhos) expect(existsSync(resolverCaminho(dataDir, c))).toBe(false);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles), app.db)).toEqual([]);
    expect(await apagarFotosDoDiario(T.ctx, p.id, { db: app.db, dataDir })).toBe(0);
  });

  it('F-13: o e-mail "pedido atendido" ("Foram apagados agora: as fotos do diário…") só sai depois que as fotos saíram do disco', async () => {
    const T = await novoTenant(app.db, 'Debby Silva');
    const email = `f13-${randomUUID().slice(0, 8)}@ex.com`;
    const p = await novoPaciente(app.db, T.ctx, { email });
    const { entrada, caminhos } = await registroComFoto(T, p.id, { original: true });
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, { db: app.db });
    expect(await emailsNaFila('exclusao_atendida', email)).toEqual([]); // nada na transação do atendimento: vai o job
    const dados = { tenantId: T.tenantId, patientId: p.id };
    expect(await jobsDaExclusao(p.id)).toEqual([dados]);

    // disco com erro: o e-mail não sai e o job tenta de novo — o erro que volta ao pg-boss não leva caminho nem ids (F-1)
    const naoPasta = path.join(dataDir, `arquivo-${randomUUID()}`);
    writeFileSync(naoPasta, 'x'); // o "dataDir" é um arquivo: o rm da foto falha com ENOTDIR
    const err = await concluirExclusaoAtendida(dados, { db: app.db, dataDir: naoPasta, ultimaTentativa: false }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    const serializado = JSON.stringify(err, Object.getOwnPropertyNames(err));
    for (const segredo of [naoPasta, T.tenantId, p.id]) expect(serializado).not.toContain(segredo);
    expect((err as Error).message).toContain('ENOTDIR');
    expect(await emailsNaFila('exclusao_atendida', email)).toEqual([]);
    for (const c of caminhos) expect(existsSync(resolverCaminho(dataDir, c))).toBe(true);

    // a tentativa seguinte apaga as fotos e só então avisa
    expect(await concluirExclusaoAtendida(dados, { db: app.db, dataDir, ultimaTentativa: false })).toBe('avisado');
    for (const c of caminhos) expect(existsSync(resolverCaminho(dataDir, c))).toBe(false);
    const [e] = await withTenant(T.ctx, (tx) => tx.select().from(diaryEntries).where(eq(diaryEntries.id, entrada.id)), app.db);
    expect(e).toMatchObject({ fotoPath: null, fotoOriginalPath: null, fotoStatus: 'removida' });
    expect(await emailsNaFila('exclusao_atendida', email)).toEqual([expect.objectContaining({ nome: 'Ana Souza', nutri: 'Debby Silva' })]);
  });

  it('F-13: na última tentativa com o disco ainda falhando, o aviso sai assim mesmo (o titular não fica sem resposta; a varredura diária apaga as fotos)', async () => {
    const T = await novoTenant(app.db);
    const email = `f13-${randomUUID().slice(0, 8)}@ex.com`;
    const p = await novoPaciente(app.db, T.ctx, { email });
    await registroComFoto(T, p.id);
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, { db: app.db });
    const naoPasta = path.join(dataDir, `arquivo-${randomUUID()}`);
    writeFileSync(naoPasta, 'x');
    expect(await concluirExclusaoAtendida({ tenantId: T.tenantId, patientId: p.id }, { db: app.db, dataDir: naoPasta, ultimaTentativa: true })).toBe('avisado');
    expect(await emailsNaFila('exclusao_atendida', email)).toHaveLength(1);
  });

  it('F-13: o job só age sobre quem está bloqueado e não anonimizado (o ativo não perde fotos nem recebe o aviso)', async () => {
    const T = await novoTenant(app.db);
    for (const extra of [{}, { status: 'arquivado' as const }, { status: 'bloqueado' as const, anonimizarApos: '2046-09-30', anonimizadoEm: new Date() }]) {
      const email = `f13-${randomUUID().slice(0, 8)}@ex.com`;
      const p = await novoPaciente(app.db, T.ctx, { email, ...extra });
      const { caminhos } = await registroComFoto(T, p.id);
      expect(await concluirExclusaoAtendida({ tenantId: T.tenantId, patientId: p.id }, { db: app.db, dataDir, ultimaTentativa: false })).toBe('ignorado');
      expect(await emailsNaFila('exclusao_atendida', email)).toEqual([]);
      expect(existsSync(resolverCaminho(dataDir, caminhos[0]))).toBe(true);
    }
  });

  it('rede de segurança da varredura diária: bloqueado (guarda ainda não vencida) perde as fotos e NÃO é anonimizado; o ativo fica com as dele', async () => {
    const T = await novoTenant(app.db);
    const bloqueado = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2046-09-30' });
    const ativo = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const doBloqueado = await registroComFoto(T, bloqueado.id);
    const doAtivo = await registroComFoto(T, ativo.id);
    await anonimizarSo(T);
    const [e] = await withTenant(T.ctx, (tx) => tx.select().from(diaryEntries).where(eq(diaryEntries.id, doBloqueado.entrada.id)), app.db);
    expect(e).toMatchObject({ fotoPath: null, fotoStatus: 'removida' });
    expect(existsSync(resolverCaminho(dataDir, doBloqueado.caminhos[0]))).toBe(false);
    expect(await ler(T.ctx, bloqueado.id)).toMatchObject({ nome: 'Ana Souza', anonimizadoEm: null });
    const [f] = await withTenant(T.ctx, (tx) => tx.select().from(diaryEntries).where(eq(diaryEntries.id, doAtivo.entrada.id)), app.db);
    expect(f).toMatchObject({ fotoPath: doAtivo.caminhos[0], fotoStatus: 'pronta' });
    expect(existsSync(resolverCaminho(dataDir, doAtivo.caminhos[0]))).toBe(true);
  });

  it('RNF-11: erro de disco na anonimização vai para o log só com o código (a mensagem de um ENOTDIR/EACCES leva o caminho da foto)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    await registroComFoto(T, p.id);
    const naoPasta = path.join(dataDir, `arquivo-${randomUUID()}`);
    writeFileSync(naoPasta, 'x'); // o "dataDir" é um arquivo: o rm da foto falha com ENOTDIR
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      vi.mocked(listarTenantsParaVarredura).mockResolvedValueOnce([{ id: T.tenantId, fuso: T.tenant.fuso }]);
      expect(await anonimizarVencidos(app.db, now, { dataDir: naoPasta })).toEqual({ anonimizados: 0 });
      expect(erro).toHaveBeenCalledWith({ motivo: 'ENOTDIR', tenantId: T.tenantId }, 'falha ao anonimizar paciente');
      expect(JSON.stringify(erro.mock.calls)).not.toContain(naoPasta);
    } finally {
      erro.mockRestore();
    }
    expect((await ler(T.ctx, p.id)).anonimizadoEm).toBeNull(); // o dia seguinte tenta de novo
  });

  it('Plano 10A (RN-140 c): anonimizarVencidos trata os documentos antes dos anexos, e a verificação pública fica "eliminado"', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500)]);
    await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Hemograma', data: '2026-09-01', valores: [], arquivo: PDF }, deps);
    const [exame] = await withTenant(T.ctx, (tx) => tx.select().from(exams).where(eq(exams.patientId, p.id)), app.db);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-01' }).where(eq(patients.id, p.id)), app.db);
    const d = await documentoNoBanco(app.db, T.ctx, p.id, { status: 'assinado', conteudo: { versao: 1, tipo: 'receita', itens: [], orientacoes: 'Tomar com água.' } });
    mkdirSync(path.dirname(resolverCaminho(dataDir, d.pdfPath!)), { recursive: true });
    writeFileSync(resolverCaminho(dataDir, d.pdfPath!), pdfDeTeste());
    const rascunho = await documentoNoBanco(app.db, T.ctx, p.id);
    await withTenant(T.ctx, (tx) => registrarVerificacao(tx, { codigo: d.codigo!, tenantId: T.tenantId, documentoId: d.id, tipo: 'receita', assinadoEm: now, emissorNome: 'Debby Silva', emissorCrn: 'CRN-3 12345', assinanteNome: null, assinaturaTipo: 'digitalizada', pdfSha256: 'a'.repeat(64) }), app.db);
    vi.mocked(apagarArquivo).mockClear();

    await anonimizarSo(T);
    expect((await ler(T.ctx, p.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    const caminhos = vi.mocked(apagarArquivo).mock.calls.map(([, f]) => ('caminho' in f ? f.caminho : f.id));
    expect(caminhos.indexOf(d.pdfPath!), 'o PDF do documento sai').toBeGreaterThanOrEqual(0);
    expect(caminhos.indexOf(d.pdfPath!), 'documentos antes dos anexos').toBeLessThan(caminhos.indexOf(exame.arquivoPath!));
    const docs = await withTenant(T.ctx, (tx) => tx.execute(sql`select id, status, conteudo, pdf_path, anonimizado_em is not null as anonimizado from signed_documents where patient_id = ${p.id}`), app.db);
    expect(docs.rows).toEqual([{ id: d.id, status: 'assinado', conteudo: {}, pdf_path: null, anonimizado: true }]); // o rascunho foi apagado
    expect(docs.rows.map((r) => r.id)).not.toContain(rascunho.id);
    expect(existsSync(resolverCaminho(dataDir, d.pdfPath!))).toBe(false);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles), app.db)).toEqual([]);
    const v = await consultarVerificacao(d.codigo, { db: app.db, ipDoLimite: `203.0.113.${Math.floor(Math.random() * 250)}` });
    expect(v).toMatchObject({ tipo: 'ok', v: { situacao: 'eliminado' } });
  });

  it('Plano 10A: PDF de documento que sobrou depois da etapa dos documentos desfaz a anonimização; no dia seguinte, ela sai', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    const d = await documentoNoBanco(app.db, T.ctx, p.id, { status: 'cancelado' });
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    // como um documento gravado entre a etapa dos documentos e a transação final
    vi.mocked(anonimizarDocumentosDoPaciente).mockResolvedValueOnce(0);
    try {
      expect(await anonimizarSo(T)).toEqual({ anonimizados: 0 });
      expect((await ler(T.ctx, p.id)).anonimizadoEm).toBeNull();
      expect(JSON.stringify(erro.mock.calls)).not.toContain(d.pdfPath!); // RNF-11: só o código do erro
    } finally {
      erro.mockRestore();
    }
    expect(await anonimizarSo(T)).toEqual({ anonimizados: 1 });
    const [doc] = (await withTenant(T.ctx, (tx) => tx.execute(sql`select pdf_path, anonimizado_em is not null as anonimizado from signed_documents where id = ${d.id}`), app.db)).rows;
    expect(doc).toEqual({ pdf_path: null, anonimizado: true });
  });

  it('anonimização de quem tem foto no diário: a foto sai antes, o registro fica com a foto "removida"', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    const { entrada, caminhos } = await registroComFoto(T, p.id);
    await anonimizarSo(T);
    expect((await ler(T.ctx, p.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    const [e] = await withTenant(T.ctx, (tx) => tx.select().from(diaryEntries).where(eq(diaryEntries.id, entrada.id)), app.db);
    expect(e).toMatchObject({ fotoPath: null, fotoStatus: 'removida' });
    expect(existsSync(resolverCaminho(dataDir, caminhos[0]))).toBe(false);
  });

  it('pedidos do titular abertos para o quadro do painel, com nome e prazo (só os abertos, prazo mais curto primeiro)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Carla Dias' });
    const q = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    await withTenant(T.ctx, (tx) => tx.insert(privacyRequests).values([
      { tenantId: T.tenantId, patientId: p.id, tipo: 'exclusao', status: 'aberto', prazo: '2026-10-20' },
      { tenantId: T.tenantId, patientId: q.id, tipo: 'exclusao', status: 'aberto', prazo: '2026-10-18' },
      { tenantId: T.tenantId, patientId: q.id, tipo: 'exclusao', status: 'concluido', prazo: '2026-09-18' },
    ]), app.db);
    expect(await pedidosDoTitularAbertos(T.ctx, app.db)).toEqual([
      { patientId: q.id, nome: 'Bia Lima', tipo: 'exclusao', prazo: '2026-10-18' },
      { patientId: p.id, nome: 'Carla Dias', tipo: 'exclusao', prazo: '2026-10-20' },
    ]);
    expect(await pedidosDoTitularAbertos((await novoTenant(app.db)).ctx, app.db)).toEqual([]); // de outro consultório: nada
    // US-046 / D17: um aberto por paciente e tipo (índice único parcial)
    await expect(withTenant(T.ctx, (tx) => tx.insert(privacyRequests).values({ tenantId: T.tenantId, patientId: p.id, tipo: 'exclusao', status: 'aberto', prazo: '2026-10-21' }), app.db)).rejects.toThrow();
  });

  it('P06-08 (D18): anonimizar sem outro vínculo anonimiza a conta (nome, e-mail, sessões, senha); com outro vínculo, a conta fica', async () => {
    const A = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const sozinha = await pacienteComConta(app.db, A);
    const dupla = await pacienteComConta(app.db, A);
    await pacienteComConta(app.db, B, { userId: dupla.userId, status: 'arquivado' }); // arquivado ainda é vínculo (não anonimizado)
    await app.db.insert(session).values({ id: randomUUID(), token: randomUUID(), userId: sozinha.userId, expiresAt: new Date('2027-01-01T00:00:00Z'), updatedAt: now });
    for (const x of [sozinha, dupla]) {
      await withTenant(A.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2000-01-01' }).where(eq(patients.id, x.paciente.id)), app.db);
    }
    await anonimizarSo(A);
    const [u1] = await app.db.select().from(user).where(eq(user.id, sozinha.userId));
    expect(u1).toMatchObject({ name: 'Paciente anonimizado', email: `anonimo-${sozinha.userId}@anonimizado.invalid` });
    expect(await app.db.select().from(account).where(eq(account.userId, sozinha.userId))).toEqual([]);
    expect(await app.db.select().from(session).where(eq(session.userId, sozinha.userId))).toEqual([]);
    const [u2] = await app.db.select().from(user).where(eq(user.id, dupla.userId));
    expect(u2.email).toBe(dupla.email);
    expect(await app.db.select().from(account).where(eq(account.userId, dupla.userId))).toHaveLength(1);
    expect((await ler(A.ctx, dupla.paciente.id)).anonimizadoEm).not.toBeNull(); // o prontuário de A foi anonimizado do mesmo jeito
  });

  it('B-1: prontuário ligado (por bug) a uma conta da equipe é anonimizado, mas a conta fica intacta, com um aviso no log sem dado dela', async () => {
    const T = await novoTenant(app.db);
    const nutriId = randomUUID();
    const emailNutri = `nutri-${nutriId.slice(0, 8)}@teste.dev`;
    await app.db.insert(user).values({ id: nutriId, name: 'Debby Silva', email: emailNutri, emailVerified: true, appRole: 'nutri', tenantId: T.tenantId });
    await app.db.insert(account).values({ id: randomUUID(), userId: nutriId, accountId: nutriId, providerId: 'credential', password: 'hash' });
    const x = await pacienteComConta(app.db, T, { userId: nutriId, status: 'bloqueado', anonimizarApos: '2000-01-01' });
    const aviso = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    try {
      expect(await anonimizarSo(T)).toEqual({ anonimizados: 1 });
      expect(aviso).toHaveBeenCalledWith({ tenantId: T.tenantId }, 'conta do titular anonimizado não é de paciente: conta de login não anonimizada');
      expect(JSON.stringify(aviso.mock.calls)).not.toContain(nutriId);
    } finally {
      aviso.mockRestore();
    }
    expect((await ler(T.ctx, x.paciente.id)).anonimizadoEm).not.toBeNull();
    const [u] = await app.db.select().from(user).where(eq(user.id, nutriId));
    expect(u).toMatchObject({ name: 'Debby Silva', email: emailNutri });
    expect(await app.db.select().from(account).where(eq(account.userId, nutriId))).toHaveLength(1);
  });
});

/** Plano 14A: um termo em papel do paciente (arquivo no disco + a autorização que aponta para ele). */
const termoEmPapel = async (T: TenantDeTeste, patientId: string) => {
  const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 0x20)]);
  const a = await salvarArquivo(T.ctx, { tipo: 'ia_autorizacao_termo', conteudo: PDF, permitidos: ['pdf'], patientId }, { db: app.db, dataDir });
  await withTenant(T.ctx, (tx) => tx.execute(sql`insert into ia_autorizacoes (tenant_id, patient_id, evento, versao, usos, destino, canal, registrado_por, arquivo_path, em)
    values (${T.tenantId}, ${patientId}, 'autorizou', '0.1-provisorio', array['leitura_laudos']::text[], 'teste', 'papel', ${T.nutriId}, ${a.caminho}, now())`), app.db);
  return a.caminho;
};
const autorizacoesDe = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.select().from(iaAutorizacoes).where(eq(iaAutorizacoes.patientId, patientId)), app.db);

describe('Plano 14A — a autorização de IA na LGPD (US-113, RNF-111 g)', () => {
  it('o pedido de exclusão (bloqueio) e a rede de segurança das fotos NÃO apagam o termo nem as linhas (são a prova até a anonimização)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const caminho = await termoEmPapel(T, p.id);
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, deps);
    const [job] = await jobsDaExclusao(p.id);
    await concluirExclusaoAtendida(job, { db: app.db, dataDir, ultimaTentativa: false });
    await anonimizarSo(T); // o prazo de guarda não venceu: só a rede de segurança dos bloqueados
    expect(existsSync(path.join(dataDir, caminho))).toBe(true);
    expect(await autorizacoesDe(T, p.id)).toEqual([expect.objectContaining({ arquivoPath: caminho })]);
  });

  it('a anonimização apaga o termo num passo próprio e tira IP, user-agent, HMAC e a conta do canal app; nenhuma linha é apagada', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const caminho = await termoEmPapel(T, p.id);
    const conta = randomUUID();
    await withTenant(ctxPaciente(T.tenantId, p.id, conta), (tx) => tx.execute(sql`insert into ia_autorizacoes (tenant_id, patient_id, evento, canal, registrado_por, ip, user_agent)
      values (${T.tenantId}, ${p.id}, 'retirou', 'app', ${conta}, '203.0.113.7', 'Mozilla/5.0')`), app.db);
    await withTenant({ tenantId: T.tenantId, role: 'paciente', patientId: p.id, semConta: true }, (tx) => tx.execute(sql`insert into ia_autorizacoes (tenant_id, patient_id, evento, versao, usos, destino, canal, email_hmac, ip)
      values (${T.tenantId}, ${p.id}, 'autorizou', '0.1-provisorio', array['leitura_laudos']::text[], 'teste', 'link', 'hmac-do-email', '203.0.113.8')`), app.db);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-30' }).where(eq(patients.id, p.id)), app.db);
    expect((await anonimizarSo(T)).anonimizados).toBeGreaterThanOrEqual(1);
    expect(existsSync(path.join(dataDir, caminho))).toBe(false);
    expect(await withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.caminho, caminho)), app.db)).toEqual([]);
    const linhas = await autorizacoesDe(T, p.id);
    expect(linhas).toHaveLength(3);
    for (const l of linhas) expect(l, l.canal).toMatchObject({ ip: null, userAgent: null, emailHmac: null, arquivoPath: null });
    expect(linhas.find((l) => l.canal === 'app')?.registradoPor).toBeNull();
    expect(linhas.find((l) => l.canal === 'papel')?.registradoPor).toBe(T.nutriId);
    expect((await ler(T.ctx, p.id)).anonimizadoEm).not.toBeNull();
  });
});

describe('Plano 15 — a IA Nutri na LGPD (§7.6, §13.3, D22)', () => {
  /** Paciente com conta, liberado, com o consentimento (IP e user-agent) e uma conversa: pergunta e resposta, e uma pergunta com risco não aberta. */
  async function comIaNutri(T: TenantDeTeste) {
    await iaNutriPronta(app.db, T.tenantId);
    const { paciente: p, userId, email } = await pacienteComConta(app.db, T);
    await liberarNoBanco(app.db, T.ctx, p.id);
    await withTenant(ctxPaciente(T.tenantId, p.id, userId), (tx) => tx.insert(iaNutriConsentimentos).values({ tenantId: T.tenantId, patientId: p.id, evento: 'aceite', versao: '1.0', destino: 'teste', canal: 'app', registradoPor: userId, ip: '203.0.113.7', userAgent: 'Mozilla/5.0' }), app.db);
    const pergunta = await mensagemNoBanco(app.db, T.tenantId, p.id, { status: 'respondida', texto: 'a' });
    await mensagemNoBanco(app.db, T.tenantId, p.id, { autor: 'ia', status: null, texto: 'b', respondeA: pergunta, contouNoLimite: false });
    const risco = await mensagemNoBanco(app.db, T.tenantId, p.id, { status: 'respondida', texto: 'a', risco: 'emergencia', encaminhadaEm: new Date(), contouNoLimite: false });
    await mensagemNoBanco(app.db, T.tenantId, p.id, { autor: 'sistema', status: null, texto: null, textoFixo: 'risco_emergencia', respondeA: risco, contouNoLimite: false });
    return { p, email, risco };
  }
  const daIaNutri = async (T: TenantDeTeste, patientId: string) =>
    (
      await withTenant(
        { tenantId: T.tenantId, role: 'worker' },
        (tx) =>
          tx.execute(sql`select (select count(*) from ia_nutri_participacoes where patient_id = ${patientId})::int as participacoes,
            (select coalesce(array_agg(id), '{}') from ia_nutri_mensagens where patient_id = ${patientId}) as mensagens`),
        app.db,
      )
    ).rows[0] as { participacoes: number; mensagens: string[] };

  it('exclusão atendida: as conversas e a participação saem ANTES do aviso, menos a pergunta com risco não aberta; falha → nova tentativa sem aviso', async () => {
    const T = await novoTenant(app.db);
    const { p, email, risco } = await comIaNutri(T);
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, { db: app.db });
    const [job] = await jobsDaExclusao(p.id);
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      vi.mocked(apagarIaNutriDoTitular).mockRejectedValueOnce(new Error('falha simulada'));
      await expect(concluirExclusaoAtendida(job, { db: app.db, dataDir, ultimaTentativa: false })).rejects.toThrow('falha ao apagar as conversas da IA Nutri');
      expect(erro).toHaveBeenCalledWith(expect.objectContaining({ tenantId: T.tenantId, definitivo: false }), expect.stringContaining('IA Nutri'));
    } finally {
      erro.mockRestore();
    }
    expect(await emailsNaFila('exclusao_atendida', email)).toEqual([]);
    expect((await daIaNutri(T, p.id)).mensagens).toHaveLength(4);

    expect(await concluirExclusaoAtendida(job, { db: app.db, dataDir, ultimaTentativa: false })).toBe('avisado');
    expect(await daIaNutri(T, p.id)).toEqual({ participacoes: 0, mensagens: [risco] });
    expect(await emailsNaFila('exclusao_atendida', email)).toHaveLength(1);
    // o consentimento fica (prova) até a anonimização
    expect(await withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => tx.select().from(iaNutriConsentimentos).where(eq(iaNutriConsentimentos.patientId, p.id)), app.db)).toHaveLength(1);
  });

  it('exclusão atendida: na última tentativa com a IA Nutri falhando, o aviso sai assim mesmo', async () => {
    const T = await novoTenant(app.db);
    const { p, email } = await comIaNutri(T);
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, { db: app.db });
    const [job] = await jobsDaExclusao(p.id);
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      vi.mocked(apagarIaNutriDoTitular).mockRejectedValueOnce(new Error('falha simulada'));
      expect(await concluirExclusaoAtendida(job, { db: app.db, dataDir, ultimaTentativa: true })).toBe('avisado');
    } finally {
      erro.mockRestore();
    }
    expect(await emailsNaFila('exclusao_atendida', email)).toHaveLength(1);
  });

  it('anonimização: o consentimento fica sem IP, user-agent e conta; mensagens (também a com risco que sobrou) e participação apagadas', async () => {
    const T = await novoTenant(app.db);
    const { p } = await comIaNutri(T);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-30' }).where(eq(patients.id, p.id)), app.db);
    expect((await anonimizarSo(T)).anonimizados).toBe(1);
    expect(await daIaNutri(T, p.id)).toEqual({ participacoes: 0, mensagens: [] });
    const consentimentos = await withTenant({ tenantId: T.tenantId, role: 'worker' }, (tx) => tx.select().from(iaNutriConsentimentos).where(eq(iaNutriConsentimentos.patientId, p.id)), app.db);
    expect(consentimentos).toEqual([expect.objectContaining({ evento: 'aceite', versao: '1.0', destino: 'teste', ip: null, userAgent: null, registradoPor: null })]);
    expect((await ler(T.ctx, p.id)).anonimizadoEm).not.toBeNull();
  });
});

describe('Plano 18 — o cadastro complementar na LGPD (D18, RN-283)', () => {
  const worker = (T: TenantDeTeste) => ({ tenantId: T.tenantId, role: 'worker' as const });
  /** O cadastro complementar gravado pela nutricionista (a gravação de sempre, com o gatilho de auditoria). */
  const comCadastro = async (T: TenantDeTeste, patientId: string, cpf: string | null = '529.982.247-25') => {
    await withTenant(
      T.ctx,
      (tx) => gravarCadastro(tx, { tenantId: T.tenantId, patientId, valor: { cpf, nomeSocial: 'Joana Silva', estadoCivil: 'casado', cep: '01310-100', observacao: 'Prefere atendimento pela manhã' } }),
      app.db,
    );
    const [c] = await withTenant(T.ctx, (tx) => tx.select().from(patientCadastro).where(eq(patientCadastro.patientId, patientId)), app.db);
    return c;
  };
  const cadastrosDe = (T: TenantDeTeste, patientId: string) =>
    withTenant(T.ctx, (tx) => tx.select().from(patientCadastro).where(eq(patientCadastro.patientId, patientId)), app.db);
  /** A trilha da linha do cadastro (entidade `patients`, entidade_id = id da linha), lida pela equipe. */
  const trilhaDoCadastro = (T: TenantDeTeste, cadastroId: string) =>
    withTenant(
      T.ctx,
      async (tx) =>
        (await tx.select({ acao: auditLog.acao, ator: auditLog.actorUserId, patientId: auditLog.patientId }).from(auditLog).where(and(eq(auditLog.entidade, 'patients'), eq(auditLog.entidadeId, cadastroId))))
          .sort((a, b) => a.acao.localeCompare(b.acao)),
      app.db,
    );
  /** A imagem antiga (sem o apagamento do cadastro): marca o titular como anonimizado e deixa a linha. */
  const anonimizarPelaImagemAntiga = (T: TenantDeTeste, patientId: string) =>
    withTenant(worker(T), (tx) => tx.update(patients).set({ nome: 'Paciente anonimizado', userId: null, anonimizadoEm: now, updatedAt: now }).where(eq(patients.id, patientId)), app.db);

  it('pedido de exclusão com nome social: o nome errado (ou o social) recusa pedindo o nome de registro; sem nome social, a mensagem de sempre', async () => {
    const T = await novoTenant(app.db);
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Registro' });
    const bia = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    await comCadastro(T, ana.id, null);
    for (const digitado of ['Joana Silva', 'Outro nome'])
      await expect(atenderPedidoExclusao(T.ctx, T.tenant, ana.id, digitado, deps)).rejects.toThrow(MSG_LGPD.confirmarNomeDeRegistro('Ana Registro'));
    await expect(atenderPedidoExclusao(T.ctx, T.tenant, bia.id, 'Outro nome', deps)).rejects.toThrow(MSG_LGPD.confirmarNome);
    // com o nome de registro, atende
    await atenderPedidoExclusao(T.ctx, T.tenant, ana.id, 'Ana Registro', deps);
    expect((await withTenant(T.ctx, (tx) => tx.select({ status: patients.status }).from(patients).where(eq(patients.id, ana.id)), app.db))[0].status).toBe('bloqueado');
  });

  it('a anonimização apaga a linha do titular e grava o "excluir" de ator nulo; o cadastro de outro paciente fica', async () => {
    const T = await novoTenant(app.db);
    const vencido = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const c = await comCadastro(T, vencido.id);
    const doOutro = await comCadastro(T, outro.id, '111.444.777-35');
    // controle positivo: a trilha da linha é lida (o "criar" da nutricionista) antes da anonimização
    expect(await trilhaDoCadastro(T, c.id)).toEqual([{ acao: 'criar', ator: T.nutriId, patientId: vencido.id }]);

    await anonimizarSo(T);

    expect((await ler(T.ctx, vencido.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    expect(await cadastrosDe(T, vencido.id)).toEqual([]);
    expect(await trilhaDoCadastro(T, c.id)).toEqual([
      { acao: 'criar', ator: T.nutriId, patientId: vencido.id },
      { acao: 'excluir', ator: null, patientId: vencido.id },
    ]);
    expect((await cadastrosDe(T, outro.id)).map((x) => x.id)).toEqual([doOutro.id]);
    expect(await trilhaDoCadastro(T, doOutro.id)).toEqual([{ acao: 'criar', ator: T.nutriId, patientId: outro.id }]);
  });

  it('o bloqueio (pedido de exclusão atendido) não muda o cadastro — nem o job do aviso nem a varredura antes do prazo', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const c = await comCadastro(T, p.id);
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, 'Ana Souza', deps);
    await concluirExclusaoAtendida({ tenantId: T.tenantId, patientId: p.id }, { db: app.db, dataDir, ultimaTentativa: false });
    await anonimizarSo(T); // a guarda de 20 anos não venceu: só as redes passam
    expect((await ler(T.ctx, p.id))).toMatchObject({ status: 'bloqueado', anonimizadoEm: null });
    expect(await cadastrosDe(T, p.id)).toEqual([c]);
    expect(await trilhaDoCadastro(T, c.id)).toEqual([{ acao: 'criar', ator: T.nutriId, patientId: p.id }]);
  });

  it('rede: a linha de titular já anonimizado (deixada pela imagem antiga) some na varredura seguinte; a de quem não foi anonimizado fica', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    const guardado = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima', status: 'bloqueado', anonimizarApos: '2046-09-01' });
    const c = await comCadastro(T, p.id);
    const doGuardado = await comCadastro(T, guardado.id, null);
    await anonimizarPelaImagemAntiga(T, p.id);
    expect((await cadastrosDe(T, p.id)).map((x) => x.id)).toEqual([c.id]);

    await anonimizarSo(T);

    expect(await cadastrosDe(T, p.id)).toEqual([]);
    expect(await trilhaDoCadastro(T, c.id)).toEqual([
      { acao: 'criar', ator: T.nutriId, patientId: p.id },
      { acao: 'excluir', ator: null, patientId: p.id },
    ]);
    expect((await cadastrosDe(T, guardado.id)).map((x) => x.id)).toEqual([doGuardado.id]);
    // idempotente: a varredura do dia seguinte não acha nada
    await anonimizarSo(T);
    expect((await trilhaDoCadastro(T, c.id)).filter((l) => l.acao === 'excluir')).toHaveLength(1);
  });

  it('rede: roda também quando a listagem dos vencidos daquele tenant falha (antes do continue)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    const vencido = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima', status: 'bloqueado', anonimizarApos: '2026-09-01' });
    const c = await comCadastro(T, p.id);
    await comCadastro(T, vencido.id, null);
    await anonimizarPelaImagemAntiga(T, p.id);
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    falhas.porTenant.set(T.tenantId, { metodo: 'select', umaVez: false });
    try {
      await anonimizarSo(T);
      // a listagem falhou de verdade: o erro foi para o log, sem dado do paciente
      expect(erro).toHaveBeenCalledWith({ motivo: expect.any(String), tenantId: T.tenantId }, 'falha ao listar pacientes a anonimizar');
    } finally {
      falhas.porTenant.delete(T.tenantId);
      erro.mockRestore();
    }
    // e o vencido não foi anonimizado
    expect((await ler(T.ctx, vencido.id)).anonimizadoEm).toBeNull();
    expect((await cadastrosDe(T, vencido.id))).toHaveLength(1);
    // a rede, sim
    expect(await cadastrosDe(T, p.id)).toEqual([]);
    expect(await trilhaDoCadastro(T, c.id)).toEqual([
      { acao: 'criar', ator: T.nutriId, patientId: p.id },
      { acao: 'excluir', ator: null, patientId: p.id },
    ]);
  });

  it('a falha da rede vai para o log sem dado e não para a anonimização do tenant', async () => {
    const T = await novoTenant(app.db);
    const vencido = await novoPaciente(app.db, T.ctx, { status: 'bloqueado', anonimizarApos: '2026-09-01' });
    await comCadastro(T, vencido.id);
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    falhas.porTenant.set(T.tenantId, { metodo: 'execute', umaVez: true });
    try {
      await anonimizarSo(T);
      expect(erro).toHaveBeenCalledWith({ motivo: expect.any(String), tenantId: T.tenantId }, 'falha ao apagar o cadastro de titular anonimizado');
      expect(JSON.stringify(erro.mock.calls)).not.toContain('52998224725');
    } finally {
      falhas.porTenant.delete(T.tenantId);
      erro.mockRestore();
    }
    // a anonimização do tenant seguiu (e apagou a linha do vencido no caminho normal)
    expect((await ler(T.ctx, vencido.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    expect(await cadastrosDe(T, vencido.id)).toEqual([]);
  });
});

describe('Plano 20 — o Financeiro na LGPD (US-307, F-D20, F-D23, RN-316)', () => {
  const worker = (T: TenantDeTeste) => ({ tenantId: T.tenantId, role: 'worker' as const });
  /** Os lançamentos do paciente, lidos pelo worker (fin_lancamentos é staff_only), na ordem de vencimento. */
  const lancamentosDe = (T: TenantDeTeste, patientId: string) =>
    withTenant(worker(T), (tx) => tx.select().from(finLancamentos).where(eq(finLancamentos.patientId, patientId)).orderBy(asc(finLancamentos.vencimento)), app.db);

  it('exclusão atendida: os lançamentos ficam como estavam — a pendência continua devida (F-D20)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await cobrancasDoPaciente(app.db, T, p.id, now);
    const antes = await lancamentosDe(T, p.id);
    expect(antes).toHaveLength(3);
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, deps);
    await concluirExclusaoAtendida({ tenantId: T.tenantId, patientId: p.id }, { db: app.db, dataDir, ultimaTentativa: false });
    expect((await ler(T.ctx, p.id)).status).toBe('bloqueado');
    expect(await lancamentosDe(T, p.id)).toEqual(antes);
  });

  it('anonimização: os textos saem, o em aberto vira cancelado sem autora nem motivo, valor, datas, categoria e forma ficam, anonimizado_em marcado; o resto da anonimização igual; nada mais muda', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const ids = await cobrancasDoPaciente(app.db, T, p.id, now);
    await cobrancasDoPaciente(app.db, T, outro.id, now, new Date('2026-09-11T13:00:00Z'));
    const antes = await lancamentosDe(T, p.id);
    const doOutro = await lancamentosDe(T, outro.id);
    // anonimizar_apos no passado REAL: app_anonimizar_financeiro (0123) confere o prazo pelo relógio do banco, não pelo `now`
    // injetado em anonimizarVencidos
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-30' }).where(eq(patients.id, p.id)), app.db);
    expect((await anonimizarSo(T)).anonimizados).toBe(1);

    const depois = await lancamentosDe(T, p.id);
    const fixos = ({ id, tipo, categoriaId, valorCentavos, vencimento, pagoEm, formaPagamento, patientId, appointmentId, criadoPor, createdAt }: (typeof antes)[number]) =>
      ({ id, tipo, categoriaId, valorCentavos, vencimento, pagoEm, formaPagamento, patientId, appointmentId, criadoPor, createdAt });
    expect(depois.map(fixos)).toEqual(antes.map(fixos)); // valor, datas, categoria, forma, tipo, paciente e consulta ficam
    for (const l of depois) expect(l, l.id).toMatchObject({ descricao: null, motivoCancelamento: null, anonimizadoEm: expect.any(Date) });
    const de = (lista: typeof antes, id: string) => lista.find((l) => l.id === id)!;
    expect(de(depois, ids.recebida)).toMatchObject({ pagoEm: '2026-09-10', formaPagamento: 'pix', canceladoEm: null, canceladoPor: null });
    // o cancelado antes fica com a data e a autora do cancelamento; só o motivo sai
    expect(de(depois, ids.cancelada)).toMatchObject({ canceladoEm: de(antes, ids.cancelada).canceladoEm, canceladoPor: T.nutriId });
    // o em aberto vira cancelado, sem autora nem motivo
    expect(de(antes, ids.aberta).canceladoEm).toBeNull();
    expect(de(depois, ids.aberta)).toMatchObject({ canceladoEm: expect.any(Date), canceladoPor: null, pagoEm: null });
    expect(await lancamentosDe(T, outro.id)).toEqual(doOutro); // só os do titular

    // o resto da anonimização continua igual
    expect(await ler(T.ctx, p.id)).toMatchObject({ nome: 'Paciente anonimizado', email: `anonimo-${p.id}@anonimizado.invalid`, telefoneE164: null, dataNascimento: null, userId: null });
    expect(await withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.acao, 'anonimizar'))), app.db)).toHaveLength(1);

    // nenhum lançamento dele pode mais ser alterado
    for (const id of [ids.recebida, ids.aberta]) {
      const erro = await cancelarLancamento(T.ctx, id, 'Devolvido', { db: app.db }).catch((e: unknown) => e);
      expect(erro, id).toBeInstanceOf(FinanceiroError);
      expect((erro as FinanceiroError).erros).toEqual({ geral: MSG_FINANCEIRO.erros.anonimizado });
    }
    await anonimizarSo(T); // idempotente: a segunda varredura não acha mais o paciente
    expect(await lancamentosDe(T, p.id)).toEqual(depois);
  });
});

describe('Plano 22 — versões e notas do exame na LGPD (§13.3, /code-review do PR 1)', () => {
  const worker = (T: TenantDeTeste) => ({ tenantId: T.tenantId, role: 'worker' as const });
  /** Exame com uma versão anterior (justificativa) e uma nota de interpretação, gravados pela nutricionista. */
  const exameComTextos = async (T: TenantDeTeste, patientId: string) =>
    withTenant(
      T.ctx,
      async (tx) => {
        const [e] = await tx.insert(exams).values({ tenantId: T.tenantId, patientId, data: '2026-08-01', titulo: 'Hemograma' }).returning({ id: exams.id });
        await tx.execute(sql`insert into exam_versoes (tenant_id, patient_id, exam_id, versao, titulo, data, valores, justificativa, alterado_por, alterado_em)
          values (${T.tenantId}, ${patientId}, ${e.id}, 1, 'Hemograma', '2026-08-01', '[]'::jsonb, 'Ana ligou do 11 91234-5678 corrigindo', ${T.nutriId}, now())`);
        await tx.execute(sql`insert into exam_interpretacoes (tenant_id, patient_id, exam_id, versao, texto, criado_por, criado_em)
          values (${T.tenantId}, ${patientId}, ${e.id}, 1, 'Ana relata jejum de 12 h', ${T.nutriId}, now())`);
        return e.id;
      },
      app.db,
    );
  const textosDe = (T: TenantDeTeste, patientId: string) =>
    withTenant(
      T.ctx,
      async (tx) => ({
        versoes: (await tx.select({ j: examVersoes.justificativa, titulo: examVersoes.titulo }).from(examVersoes).where(eq(examVersoes.patientId, patientId))),
        notas: (await tx.select({ t: examInterpretacoes.texto }).from(examInterpretacoes).where(eq(examInterpretacoes.patientId, patientId))),
      }),
      app.db,
    );
  const bloquearVencido = (T: TenantDeTeste, patientId: string) =>
    withTenant(worker(T), (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: now, anonimizarApos: '2026-09-01' }).where(eq(patients.id, patientId)), app.db);

  it('a anonimização mantém os exames, as versões e as notas do titular, sem a justificativa e sem o texto; os do outro paciente ficam', async () => {
    const T = await novoTenant(app.db);
    const vencido = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    await exameComTextos(T, vencido.id);
    await exameComTextos(T, outro.id);
    await bloquearVencido(T, vencido.id);
    // controle positivo: os textos estão lá antes
    expect(await textosDe(T, vencido.id)).toEqual({ versoes: [{ j: 'Ana ligou do 11 91234-5678 corrigindo', titulo: 'Hemograma' }], notas: [{ t: 'Ana relata jejum de 12 h' }] });

    await anonimizarSo(T);

    expect((await ler(T.ctx, vencido.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    expect(await textosDe(T, vencido.id)).toEqual({ versoes: [{ j: null, titulo: 'Hemograma' }], notas: [{ t: null }] });
    expect(await textosDe(T, outro.id)).toEqual({ versoes: [{ j: 'Ana ligou do 11 91234-5678 corrigindo', titulo: 'Hemograma' }], notas: [{ t: 'Ana relata jejum de 12 h' }] });
  });

  it('app_anonimizar_exames_textos: só no contexto worker do próprio tenant e só com o titular já anonimizado (42501)', async () => {
    const T = await novoTenant(app.db);
    const outroT = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await exameComTextos(T, p.id);
    const chamar = (ctx: Parameters<typeof withTenant>[0], tenant = T.tenantId) =>
      withTenant(ctx, (tx) => tx.execute(sql`select app_anonimizar_exames_textos(${tenant}, ${p.id})`), app.db);
    const negado = (e: unknown) => (e as { cause?: { code?: string } }).cause?.code === '42501' || (e as { code?: string }).code === '42501';
    await expect(chamar(T.ctx)).rejects.toSatisfy(negado); // sessão nutri
    await expect(chamar(worker(T))).rejects.toSatisfy(negado); // titular não anonimizado
    await bloquearVencido(T, p.id);
    await withTenant(worker(T), (tx) => tx.update(patients).set({ anonimizadoEm: now }).where(eq(patients.id, p.id)), app.db);
    await expect(chamar(worker(outroT))).rejects.toSatisfy(negado); // contexto de outro tenant
    await expect(chamar(worker(outroT), outroT.tenantId)).rejects.toSatisfy(negado); // o titular não é deste tenant
    expect((await textosDe(T, p.id)).notas).toEqual([{ t: 'Ana relata jejum de 12 h' }]);
    await chamar(worker(T));
    await chamar(worker(T)); // idempotente
    expect(await textosDe(T, p.id)).toEqual({ versoes: [{ j: null, titulo: 'Hemograma' }], notas: [{ t: null }] });
  });
});

describe('Plano 29 — as tarefas na LGPD (RN-612, TN-D41, TN-D64)', () => {
  const worker = (T: TenantDeTeste) => ({ tenantId: T.tenantId, role: 'worker' as const });
  /** As tarefas do paciente, lidas pelo worker (tarefas é staff_only e esconde as de titular bloqueado só nas telas). */
  const tarefasDe = async (T: TenantDeTeste, patientId: string) =>
    (await withTenant(worker(T), (tx) => tx.execute<{ id: string }>(sql`select id from tarefas where patient_id = ${patientId} order by id`), app.db)).rows.map((r) => r.id);
  /** A trilha das tarefas do consultório (entidade `tarefas`), sem as leituras. */
  const trilha = async (T: TenantDeTeste, ids: string[]) =>
    (
      await withTenant(
        T.ctx,
        (tx) => tx.select({ acao: auditLog.acao, ator: auditLog.actorUserId, patientId: auditLog.patientId, id: auditLog.entidadeId }).from(auditLog).where(and(eq(auditLog.tenantId, T.tenantId), eq(auditLog.entidade, 'tarefas'))),
        app.db,
      )
    )
      .filter((l) => ids.includes(l.id!))
      .sort((a, b) => a.acao.localeCompare(b.acao) || a.id!.localeCompare(b.id!));
  const criar = async (T: TenantDeTeste, patientId: string | null, titulo = 'Ligar para a Carla') => (await criarTarefa(T.ctx, { titulo, paciente: patientId ?? '' }, { db: app.db })).id;
  const bloquearVencido = (T: TenantDeTeste, patientId: string) =>
    withTenant(worker(T), (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: now, anonimizarApos: '2026-09-01' }).where(eq(patients.id, patientId)), app.db);
  /** A imagem anterior ao Plano 29: marca o titular como anonimizado e deixa as tarefas. */
  const anonimizarPelaImagemAntiga = (T: TenantDeTeste, patientId: string) =>
    withTenant(worker(T), (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: now, anonimizarApos: '2026-09-01', nome: 'Paciente anonimizado', userId: null, anonimizadoEm: now, updatedAt: now }).where(eq(patients.id, patientId)), app.db);

  it('pedido de exclusão atendido NÃO apaga as tarefas: ficam guardadas (e escondidas nas telas) até a anonimização — nem o job do aviso nem a varredura antes do prazo', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const ids = [await criar(T, p.id), await criar(T, p.id, 'Enviar cardápio')].sort();
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, deps);
    await concluirExclusaoAtendida({ tenantId: T.tenantId, patientId: p.id }, { db: app.db, dataDir, ultimaTentativa: false });
    await anonimizarSo(T); // a guarda de 20 anos não venceu: só as redes passam
    expect(await ler(T.ctx, p.id)).toMatchObject({ status: 'bloqueado', anonimizadoEm: null });
    expect(await tarefasDe(T, p.id)).toEqual(ids);
    expect((await trilha(T, ids)).map((l) => l.acao)).toEqual(['criar', 'criar']);
  });

  it('anonimizarVencidos apaga as tarefas do titular vencido na mesma transação e grava o "excluir" de ator nulo; as do outro paciente e as sem paciente ficam', async () => {
    const T = await novoTenant(app.db);
    const vencido = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const doVencido = [await criar(T, vencido.id), await criar(T, vencido.id, 'Enviar cardápio')].sort();
    const doOutro = await criar(T, outro.id);
    const semPaciente = await criar(T, null);
    await bloquearVencido(T, vencido.id);

    expect((await anonimizarSo(T)).anonimizados).toBe(1);

    expect((await ler(T.ctx, vencido.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    expect(await tarefasDe(T, vencido.id)).toEqual([]);
    expect(await trilha(T, doVencido)).toEqual([
      ...doVencido.map((id) => ({ acao: 'criar', ator: T.nutriId, patientId: vencido.id, id })),
      ...doVencido.map((id) => ({ acao: 'excluir', ator: null, patientId: vencido.id, id })),
    ]);
    expect(await tarefasDe(T, outro.id)).toEqual([doOutro]);
    expect((await withTenant(worker(T), (tx) => tx.execute(sql`select id from tarefas where id = ${semPaciente}`), app.db)).rows).toHaveLength(1);
  });

  it('rede: apaga as tarefas de titular já anonimizado (deixadas pela imagem anterior) na varredura seguinte; as do titular só bloqueado ficam; idempotente', async () => {
    const T = await novoTenant(app.db);
    const anon = await novoPaciente(app.db, T.ctx);
    const guardado = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima', anonimizarApos: '2046-09-01' });
    const ids = [await criar(T, anon.id)];
    const doGuardado = await criar(T, guardado.id);
    await anonimizarPelaImagemAntiga(T, anon.id);
    await withTenant(worker(T), (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: now }).where(eq(patients.id, guardado.id)), app.db);
    expect(await tarefasDe(T, anon.id)).toEqual(ids);

    await anonimizarSo(T);

    expect(await tarefasDe(T, anon.id)).toEqual([]);
    expect((await trilha(T, ids)).map((l) => [l.acao, l.ator])).toEqual([
      ['criar', T.nutriId],
      ['excluir', null],
    ]);
    expect(await tarefasDe(T, guardado.id)).toEqual([doGuardado]);
    await anonimizarSo(T);
    expect((await trilha(T, ids)).filter((l) => l.acao === 'excluir')).toHaveLength(1);
  });

  it('apagarTarefasDosAnonimizados (contexto worker, um tenant): só as de titular anonimizado, devolve quantas; as do bloqueado, do ativo e as sem paciente ficam; o anonimizado de outro consultório fica para a volta dele', async () => {
    const T = await novoTenant(app.db);
    const B = await novoTenant(app.db);
    const anon = await novoPaciente(app.db, T.ctx);
    const bloq = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima', anonimizarApos: '2046-09-01' });
    const ativo = await novoPaciente(app.db, T.ctx, { nome: 'Carla Dias' });
    const deB = await novoPaciente(app.db, B.ctx);
    await criar(T, anon.id);
    await criar(T, anon.id, 'Enviar cardápio');
    const doBloq = await criar(T, bloq.id);
    const doAtivo = await criar(T, ativo.id);
    const semPaciente = await criar(T, null);
    const tarefaDeB = await criar(B, deB.id);
    await anonimizarPelaImagemAntiga(T, anon.id);
    await anonimizarPelaImagemAntiga(B, deB.id);
    await withTenant(worker(T), (tx) => tx.update(patients).set({ status: 'bloqueado', bloqueadoEm: now }).where(eq(patients.id, bloq.id)), app.db);

    expect(await withTenant(worker(T), (tx) => apagarTarefasDosAnonimizados(tx), app.db)).toBe(2);
    expect(await tarefasDe(T, anon.id)).toEqual([]);
    expect(await tarefasDe(T, bloq.id)).toEqual([doBloq]);
    expect(await tarefasDe(T, ativo.id)).toEqual([doAtivo]);
    expect((await withTenant(worker(T), (tx) => tx.execute(sql`select id from tarefas where id = ${semPaciente}`), app.db)).rows).toHaveLength(1);
    expect(await tarefasDe(B, deB.id)).toEqual([tarefaDeB]);
    expect(await withTenant(worker(T), (tx) => apagarTarefasDosAnonimizados(tx), app.db)).toBe(0);
    expect(await withTenant(worker(B), (tx) => apagarTarefasDosAnonimizados(tx), app.db)).toBe(1);
  });

  it('rede: roda também quando a listagem dos vencidos daquele tenant falha (antes do continue)', async () => {
    const T = await novoTenant(app.db);
    const anon = await novoPaciente(app.db, T.ctx);
    await criar(T, anon.id);
    await anonimizarPelaImagemAntiga(T, anon.id);
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    falhas.porTenant.set(T.tenantId, { metodo: 'select', umaVez: false });
    try {
      await anonimizarSo(T);
      expect(erro).toHaveBeenCalledWith({ motivo: expect.any(String), tenantId: T.tenantId }, 'falha ao listar pacientes a anonimizar');
    } finally {
      falhas.porTenant.delete(T.tenantId);
      erro.mockRestore();
    }
    expect(await tarefasDe(T, anon.id)).toEqual([]);
  });

  it('a falha da rede vai para o log sem dado e não impede a anonimização do tenant (que apaga as tarefas do vencido no caminho normal)', async () => {
    const T = await novoTenant(app.db);
    const vencido = await novoPaciente(app.db, T.ctx);
    await criar(T, vencido.id, 'Ligar para a Carla 52998224725');
    await bloquearVencido(T, vencido.id);
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    falhas.porTenant.set(T.tenantId, { metodo: 'delete', umaVez: true });
    try {
      await anonimizarSo(T);
      expect(erro).toHaveBeenCalledWith({ motivo: expect.any(String), tenantId: T.tenantId }, 'falha ao apagar as tarefas de titular anonimizado');
      expect(JSON.stringify(erro.mock.calls)).not.toMatch(/Carla|52998224725/);
      expect(falhas.porTenant.has(T.tenantId)).toBe(false); // a falha foi consumida (pela rede)
    } finally {
      falhas.porTenant.delete(T.tenantId);
      erro.mockRestore();
    }
    expect((await ler(T.ctx, vencido.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    expect(await tarefasDe(T, vencido.id)).toEqual([]);
  });
});

describe('Plano 25 (RN-465; CH-D2, CH-D25) — o pedido de exclusão atendido e a conversa por mensagens', () => {
  const owner = makeDb(inject('ownerDatabaseUrl'));
  afterAll(() => owner.pool.end());

  it('a conversa fica (prontuário, só leitura): nada é apagado; o push e o e-mail pendentes do chat ficam "ignorada"', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    await enviarComoNutri(T.ctx, c.p, { texto: 'Bom dia, Ana!' }, app.db);
    await enviarComoPaciente(c.P, { texto: 'Obrigada!' }, app.db);
    const contar = async () =>
      (
        await owner.pool.query<{ conversas: number; mensagens: number }>(
          'select (select count(*)::int from chat_conversas where patient_id = $1) as conversas, (select count(*)::int from chat_mensagens where patient_id = $1) as mensagens',
          [c.p],
        )
      ).rows[0];
    expect(await contar()).toEqual({ conversas: 1, mensagens: 2 });
    await atenderPedidoExclusao(T.ctx, T.tenant, c.p, 'Ana Souza', deps);
    await concluirExclusaoAtendida({ tenantId: T.tenantId, patientId: c.p }, { db: app.db, dataDir, ultimaTentativa: false });
    expect(await contar()).toEqual({ conversas: 1, mensagens: 2 });
    const avisos = await withTenant(T.ctx, (tx) => tx.select().from(notifications).where(and(eq(notifications.patientId, c.p), eq(notifications.tipo, 'chat_mensagem'))), app.db);
    expect(avisos.map((n) => [n.canal, n.status, n.motivoIgnorada]).sort()).toEqual([
      ['email', 'ignorada', 'paciente_inativo'],
      ['push', 'ignorada', 'paciente_inativo'],
    ]);
    // só leitura: a nutricionista não envia mais
    expect(await enviarComoNutri(T.ctx, c.p, { texto: 'Oi' }, app.db)).toMatchObject({ erro: 'conversa' });
  });
});

describe('Plano 23 (T6a) — o pedido de consulta na exclusão (RN-422, critério do #59)', () => {
  it('exclusão atendida com um pedido `solicitada` pendente: cancelado pelo "sistema" depois do bloqueio, sai da agenda e libera o horário; conta no aviso', async () => {
    const T = await novoTenant(app.db);
    const nutriEmail = (await app.db.select({ email: user.email }).from(user).where(eq(user.id, T.nutriId)))[0].email;
    const ana = await novoPaciente(app.db, T.ctx, { nome: 'Ana Souza' });
    const bia = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const inicio = new Date('2026-10-20T14:00:00-03:00');
    const pedido = await pedidoDireto(app.db, T, ana.id, inicio);
    const passado = await pedidoDireto(app.db, T, ana.id, new Date('2026-09-20T14:00:00-03:00')); // já passou: fica como está
    await atenderPedidoExclusao(T.ctx, T.tenant, ana.id, 'Ana Souza', deps);
    const [c] = await withTenant(T.ctx, (tx) => tx.select().from(appointments).where(eq(appointments.id, pedido)), app.db);
    expect(c).toMatchObject({ status: 'cancelada', canceladoPor: 'sistema', canceladaEm: now, motivoCancelamento: null });
    const [p] = await withTenant(T.ctx, (tx) => tx.select().from(appointments).where(eq(appointments.id, passado)), app.db);
    expect(p.status).toBe('solicitada');
    expect(await emailsNaFila('exclusao_consultas_canceladas', nutriEmail)).toEqual([{ tipo: 'exclusao_consultas_canceladas', para: nutriEmail, paciente: 'Ana', quantidade: 1 }]);
    // o horário voltou a ficar livre (o EXCLUDE recusaria a consulta da Bia se o pedido ainda ocupasse)
    await expect(consultaDireta(app.db, T.ctx, bia.id, inicio)).resolves.toEqual(expect.any(String));
  });
});

describe('Plano 23 (T10, RN-438) — a autorização de aniversário na anonimização (critério do #59)', () => {
  it('anonimizarVencidos chama app_anonimizar_autorizacoes_aniversario: o registrado_por de origem app fica nulo, o da nutricionista fica (autoria) e nenhuma linha some', async () => {
    const T = await novoTenant(app.db);
    const { paciente: p, userId } = await pacienteComConta(app.db, T, { dataNascimento: '1990-11-20' });
    const outra = await pacienteComConta(app.db, T, { dataNascimento: '1991-11-20' });
    const ins = (ctx: Parameters<typeof withTenant>[0], v: Omit<typeof aniversarioAutorizacoes.$inferInsert, 'tenantId'>) =>
      withTenant(ctx, (tx) => tx.insert(aniversarioAutorizacoes).values({ tenantId: T.tenantId, ...v }), app.db);
    await ins(T.ctx, { patientId: p.id, evento: 'autorizou', origem: 'nutri', forma: 'escrito', registradoPor: T.nutriId });
    await ins(ctxPaciente(T.tenantId, p.id, userId), { patientId: p.id, evento: 'retirou', origem: 'app', registradoPor: userId });
    await ins(ctxPaciente(T.tenantId, p.id, userId), { patientId: p.id, evento: 'autorizou', origem: 'app', registradoPor: userId });
    await ins({ tenantId: T.tenantId, role: 'paciente', patientId: p.id, semConta: true }, { patientId: p.id, evento: 'retirou', origem: 'link' });
    await ins(ctxPaciente(T.tenantId, outra.paciente.id, outra.userId), { patientId: outra.paciente.id, evento: 'autorizou', origem: 'app', registradoPor: outra.userId });
    const linhas = (patientId: string) =>
      withTenant(T.ctx, (tx) => tx.select().from(aniversarioAutorizacoes).where(eq(aniversarioAutorizacoes.patientId, patientId)).orderBy(asc(aniversarioAutorizacoes.registradoEm)), app.db);
    const autores = async (patientId: string) => (await linhas(patientId)).map((l) => [l.evento, l.origem, l.registradoPor]);
    // controle positivo: antes da anonimização, o registrado_por do app está preenchido
    expect(await autores(p.id)).toEqual([
      ['autorizou', 'nutri', T.nutriId],
      ['retirou', 'app', userId],
      ['autorizou', 'app', userId],
      ['retirou', 'link', null],
    ]);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-30' }).where(eq(patients.id, p.id)), app.db);
    expect((await anonimizarSo(T)).anonimizados).toBeGreaterThanOrEqual(1);
    expect((await ler(T.ctx, p.id)).anonimizadoEm).not.toBeNull();
    expect(await autores(p.id)).toEqual([
      ['autorizou', 'nutri', T.nutriId],
      ['retirou', 'app', null],
      ['autorizou', 'app', null],
      ['retirou', 'link', null],
    ]);
    // a outra paciente (não anonimizada) fica como estava
    expect(await autores(outra.paciente.id)).toEqual([['autorizou', 'app', outra.userId]]);
  });
});

describe('Plano 27 — o questionário pré-consulta na LGPD (RN-536, Res. CFN 594/2017, art. 3º, VI, "b")', () => {
  const dono = makeDb(inject('ownerDatabaseUrl'));
  afterAll(() => dono.pool.end());
  /** As linhas como estão no banco (dono, sem RLS), na ordem de criação. */
  const enviosDe = (patientId: string) => dono.db.select().from(questionarioEnvios).where(eq(questionarioEnvios.patientId, patientId)).orderBy(asc(questionarioEnvios.createdAt), asc(questionarioEnvios.id));
  /** Um aguardando, um respondido, um cancelado pela nutricionista e um vencido (o worker), do mesmo paciente. */
  async function envios(T: TenantDeTeste, patientId: string) {
    const aguardando = await envioDireto(app.db, T, patientId);
    const respondido = await envioDireto(app.db, T, patientId);
    expect(await responderQuestionario(ctxPaciente(T.tenantId, patientId), respondido, RESPOSTAS_OK, { db: app.db })).toEqual({ ok: true });
    const cancelado = await envioDireto(app.db, T, patientId);
    await cancelarEnvio(T.ctx, patientId, cancelado, { db: app.db, appUrl: deps.appUrl });
    // o vencido como o worker deixaria (o prazo no passado só com os gatilhos desligados, como o banco.test.ts do Plano 27)
    const vencido = await envioDireto(app.db, T, patientId);
    await dono.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(sql`update questionario_envios set situacao = 'expirado', enviado_em = now() - interval '2 days', expira_em = now() - interval '1 minute' where id = ${vencido}`);
    });
    return { aguardando, respondido, cancelado, vencido };
  }

  it('o pedido de exclusão atendido cancela os envios abertos (motivo paciente_bloqueado, com a nutricionista) e mantém respondidos, cancelados e vencidos; os de outro paciente ficam', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const e = await envios(T, p.id);
    const segundoAberto = await envioDireto(app.db, T, p.id);
    const doOutro = await envioDireto(app.db, T, outro.id);
    const antes = await enviosDe(p.id);
    const antesDoOutro = await enviosDe(outro.id);
    const inicio = new Date();
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, deps);
    const depois = await enviosDe(p.id);
    for (const id of [e.aguardando, segundoAberto]) {
      const x = depois.find((d) => d.id === id)!;
      expect(x, id).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'paciente_bloqueado', canceladoPor: T.nutriId, respostas: null });
      // cancelado_em vem do relógio do banco (gatilho), na transação do bloqueio
      expect(x.canceladoEm!.getTime()).toBeGreaterThanOrEqual(inicio.getTime() - 5_000);
    }
    for (const id of [e.respondido, e.cancelado, e.vencido]) expect(depois.find((d) => d.id === id), id).toEqual(antes.find((d) => d.id === id));
    expect(await enviosDe(outro.id)).toEqual(antesDoOutro);
    expect(antesDoOutro.map((x) => x.id)).toEqual([doOutro]);
    // o cancelamento é escrita auditada pelo gatilho ("alterar" do envio, com a nutricionista)
    const log = await withTenant(T.ctx, (tx) => tx.select({ entidadeId: auditLog.entidadeId, ator: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.entidade, 'questionario'), eq(auditLog.acao, 'alterar'))), app.db);
    expect(log).toEqual(expect.arrayContaining([{ entidadeId: e.aguardando, ator: T.nutriId }, { entidadeId: segundoAberto, ator: T.nutriId }]));
  });

  it('a anonimização não toca nos envios (respostas são registro clínico de guarda): nenhuma linha some nem muda', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await envios(T, p.id);
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, deps);
    const antes = await enviosDe(p.id);
    expect(antes).toHaveLength(4);
    // o prazo de guarda vencido (20 anos depois do bloqueio, JUR-01), sem passar pelos gatilhos
    await dono.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.update(patients).set({ anonimizarApos: '2026-09-01' }).where(eq(patients.id, p.id));
    });
    await anonimizarSo(T);
    expect((await ler(T.ctx, p.id)).anonimizadoEm).not.toBeNull();
    expect(await enviosDe(p.id)).toEqual(antes);
  });
});

describe('Plano 27 — as metas na LGPD (RN-550; Res. CFN 594/2017, art. 3º, VI, "b", e art. 5º)', () => {
  const dono = makeDb(inject('ownerDatabaseUrl'));
  afterAll(() => dono.pool.end());
  const metasDe = (patientId: string) => dono.db.select().from(metasPaciente).where(eq(metasPaciente.patientId, patientId)).orderBy(asc(metasPaciente.createdAt), asc(metasPaciente.id));
  const registrosDe = (patientId: string) => dono.db.select().from(metasRegistros).where(eq(metasRegistros.patientId, patientId)).orderBy(asc(metasRegistros.dia));
  /** Uma vigente, uma terminada (QP-D55), uma futura, uma alcançada e uma encerrada, com registros. */
  async function metas(T: TenantDeTeste, patientId: string) {
    const hoje = hojeNoFuso(T.tenant.fuso);
    const vigente = await metaNoBanco(dono.db, T, patientId, { inicio: somarDias(hoje, -5) });
    const terminada = await metaNoBanco(dono.db, T, patientId, { inicio: somarDias(hoje, -20), fim: somarDias(hoje, -2) });
    const futura = await metaNoBanco(dono.db, T, patientId, { inicio: somarDias(hoje, 3) });
    const alcancada = await metaNoBanco(dono.db, T, patientId, { inicio: somarDias(hoje, -30), situacao: 'alcancada' });
    const encerrada = await metaNoBanco(dono.db, T, patientId, { inicio: somarDias(hoje, -30), situacao: 'encerrada' });
    await registroNoBanco(dono.db, T, patientId, vigente, somarDias(hoje, -1), true);
    await registroNoBanco(dono.db, T, patientId, terminada, somarDias(hoje, -3), false);
    await registroNoBanco(dono.db, T, patientId, alcancada, somarDias(hoje, -29), true);
    return { vigente, terminada, futura, alcancada, encerrada };
  }

  it('o pedido de exclusão atendido encerra as metas ativas (também a terminada e a futura) só pela situação; as fechadas, os registros e as de outro paciente ficam', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const outro = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const m = await metas(T, p.id);
    const doOutro = await metaNoBanco(dono.db, T, outro.id, { inicio: hojeNoFuso(T.tenant.fuso) });
    const antes = await metasDe(p.id);
    const registros = await registrosDe(p.id);
    const antesDoOutro = await metasDe(outro.id);
    const inicio = new Date();
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, deps);
    const depois = await metasDe(p.id);
    for (const id of [m.vigente, m.terminada, m.futura]) {
      const a = antes.find((x) => x.id === id)!;
      const d = depois.find((x) => x.id === id)!;
      // só `situacao` muda (e `encerrada_em`, do relógio do banco, pelo gatilho): o UPDATE não manda `updated_at` nem outra coluna
      expect(d, id).toEqual({ ...a, situacao: 'encerrada', encerradaEm: expect.any(Date) });
      expect(d.encerradaEm!.getTime()).toBeGreaterThanOrEqual(inicio.getTime() - 5_000);
    }
    for (const id of [m.alcancada, m.encerrada]) expect(depois.find((x) => x.id === id), id).toEqual(antes.find((x) => x.id === id));
    expect(await registrosDe(p.id)).toEqual(registros);
    expect(await metasDe(outro.id)).toEqual(antesDoOutro);
    expect(antesDoOutro.map((x) => x.id)).toEqual([doOutro]);
    // o encerramento é escrita auditada pelo gatilho ("alterar" da meta, com a nutricionista)
    const log = await withTenant(T.ctx, (tx) => tx.select({ entidadeId: auditLog.entidadeId, ator: auditLog.actorUserId }).from(auditLog).where(and(eq(auditLog.patientId, p.id), eq(auditLog.entidade, 'metas'), eq(auditLog.acao, 'alterar'))), app.db);
    expect(log).toEqual(expect.arrayContaining([m.vigente, m.terminada, m.futura].map((entidadeId) => ({ entidadeId, ator: T.nutriId }))));
    // (as outras linhas "alterar" são as da semente, que encerrou a alcançada e a encerrada pelo dono, sem ator)
    expect(log.filter((l) => l.ator === T.nutriId)).toHaveLength(3);
  });

  it('fonte: o UPDATE das metas no bloqueio manda só `situacao`, logo depois do dos envios (RN-550)', () => {
    const fonte = readFileSync(path.resolve('src/modules/pacientes/lgpd.ts'), 'utf8');
    const corpo = fonte.slice(fonte.indexOf('export async function atenderPedidoExclusao'), fonte.indexOf('async function fotosDoDiario'));
    expect(corpo).toMatch(/\.update\(metasPaciente\)\s*\.set\(\{ situacao: 'encerrada' \}\)/);
    expect(corpo.indexOf('.update(metasPaciente)')).toBeGreaterThan(corpo.indexOf('.update(questionarioEnvios)'));
    expect(corpo.indexOf('.update(metasPaciente)')).toBeGreaterThan(corpo.indexOf('cancelarTarefas('));
    expect(corpo).not.toMatch(/metasPaciente[^;]*\.for\(/);
  });

  it('a anonimização não toca nas metas nem nos registros (conduta e acompanhamento, prontuário)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    await metas(T, p.id);
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, deps);
    const antes = await metasDe(p.id);
    const registros = await registrosDe(p.id);
    expect(antes).toHaveLength(5);
    expect(registros).toHaveLength(3);
    await dono.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.update(patients).set({ anonimizarApos: '2026-09-01' }).where(eq(patients.id, p.id));
    });
    await anonimizarSo(T);
    expect((await ler(T.ctx, p.id)).anonimizadoEm).not.toBeNull();
    expect(await metasDe(p.id)).toEqual(antes);
    expect(await registrosDe(p.id)).toEqual(registros);
  });
});

describe('Plano 21 — fotos e anexos da avaliação física na LGPD (RN-352, R-346)', () => {
  const owner = makeDb(inject('ownerDatabaseUrl'));
  afterAll(() => owner.pool.end());
  const PDF_ANEXO = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 0x20)]);
  const worker = (T: TenantDeTeste) => ({ tenantId: T.tenantId, role: 'worker' as const });

  /**
   * Uma avaliação com observação, uma versão (justificativa; `dados` com a observação antiga) e uma foto (com a concordância)
   * e um anexo, gravados pela nutricionista antes do bloqueio (fora de sessão, o gatilho anthropometry_files_regras recusa).
   */
  async function avaliacaoComArquivos(T: TenantDeTeste, patientId: string) {
    const [a] = await withTenant(
      T.ctx,
      (tx) =>
        tx
          .insert(anthropometry)
          .values({ tenantId: T.tenantId, patientId, data: '2026-09-01', pesoKg: 70, alturaCm: 170, metodoComposicao: 'nenhum', fase: 'adulto', observacao: 'Observação da equipe' })
          .returning({ id: anthropometry.id }),
      app.db,
    );
    await withTenant(
      T.ctx,
      async (tx) => {
        await tx.insert(anthropometryVersoes).values({
          tenantId: T.tenantId,
          patientId,
          anthropometryId: a.id,
          versao: 1,
          dados: { peso_kg: 70, observacao: 'Observação antiga' },
          justificativa: 'Correção do peso medido',
          alteradoPor: T.nutriId,
        });
        await tx.update(anthropometry).set({ pesoKg: 71 }).where(eq(anthropometry.id, a.id));
      },
      app.db,
    );
    const registrar = (tipo: 'foto' | 'anexo') => async (tx: Tx, f: { caminho: string; bytes: number }) => {
      await tx.insert(anthropometryFiles).values({
        tenantId: T.tenantId,
        patientId,
        anthropometryId: a.id,
        tipo,
        posicao: tipo === 'foto' ? 'frente' : null,
        arquivoPath: f.caminho,
        formato: tipo === 'foto' ? 'jpg' : 'pdf',
        bytes: f.bytes,
        concordanciaEm: tipo === 'foto' ? new Date() : null,
        criadoPor: T.nutriId,
      });
    };
    const foto = await salvarArquivo(T.ctx, { tipo: 'avaliacao_foto', conteudo: JPEG, permitidos: ['jpg'], patientId, registrar: registrar('foto') }, { db: app.db, dataDir });
    const anexo = await salvarArquivo(T.ctx, { tipo: 'avaliacao_anexo', conteudo: PDF_ANEXO, permitidos: ['pdf'], patientId, registrar: registrar('anexo') }, { db: app.db, dataDir });
    return { id: a.id, caminhos: [foto.caminho, anexo.caminho] };
  }
  const linhasDe = (T: TenantDeTeste, patientId: string) =>
    withTenant(T.ctx, (tx) => tx.select().from(anthropometryFiles).where(eq(anthropometryFiles.patientId, patientId)), app.db);
  const arquivosGuardados = (T: TenantDeTeste, patientId: string) =>
    withTenant(T.ctx, (tx) => tx.select({ c: storedFiles.caminho }).from(storedFiles).where(eq(storedFiles.patientId, patientId)), app.db);
  const bloquearVencido = (T: TenantDeTeste, patientId: string) =>
    withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-30' }).where(eq(patients.id, patientId)), app.db);

  it('a anonimização apaga cada foto e anexo com a linha no naMesmaTransacao, depois dos termos e antes dos anexos; a justificativa vira o marcador e a observação some', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500)]);
    await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Hemograma', data: '2026-09-01', valores: [], arquivo: PDF }, deps);
    const [exame] = await withTenant(T.ctx, (tx) => tx.select().from(exams).where(eq(exams.patientId, p.id)), app.db);
    const termo = await termoEmPapel(T, p.id);
    const av = await avaliacaoComArquivos(T, p.id);
    for (const c of av.caminhos) expect(existsSync(resolverCaminho(dataDir, c))).toBe(true);
    expect(await withTenant(T.ctx, (tx) => anexosDoPaciente(tx, p.id), app.db), 'anexosDoPaciente não recebe os tipos novos').toEqual([exame.arquivoPath]);
    await bloquearVencido(T, p.id);
    vi.mocked(apagarArquivo).mockClear();

    expect((await anonimizarSo(T)).anonimizados).toBe(1);
    expect((await ler(T.ctx, p.id)).anonimizadoEm?.toISOString()).toBe(now.toISOString());
    const chamadas = vi.mocked(apagarArquivo).mock.calls;
    const caminhos = chamadas.map(([, f]) => ('caminho' in f ? f.caminho : f.id));
    for (const c of av.caminhos) {
      const i = caminhos.indexOf(c);
      expect(i, 'o arquivo da avaliação sai no seu apagarArquivo').toBeGreaterThanOrEqual(0);
      expect(i, 'depois do termo da autorização de IA').toBeGreaterThan(caminhos.indexOf(termo));
      expect(i, 'antes do laço de anexosDoPaciente').toBeLessThan(caminhos.indexOf(exame.arquivoPath!));
      expect(chamadas[i][2]).toMatchObject({ removerAntesDoCommit: true, naMesmaTransacao: expect.any(Function) });
      expect(existsSync(resolverCaminho(dataDir, c))).toBe(false);
    }
    expect(await linhasDe(T, p.id)).toEqual([]);
    expect(await arquivosGuardados(T, p.id)).toEqual([]);
    // a avaliação e as versões ficam (prontuário desidentificado), sem os textos livres da equipe (AF-D48)
    const [aval] = await withTenant(T.ctx, (tx) => tx.select().from(anthropometry).where(eq(anthropometry.id, av.id)), app.db);
    expect(aval).toMatchObject({ observacao: null, pesoKg: 71 });
    const versoes = await withTenant(T.ctx, (tx) => tx.select().from(anthropometryVersoes).where(eq(anthropometryVersoes.anthropometryId, av.id)), app.db);
    expect(versoes).toEqual([expect.objectContaining({ versao: 1, justificativa: 'Texto removido na anonimização.', dados: { peso_kg: 70 } })]);
  });

  it('um arquivo de avaliação gravado entre o passo próprio e o UPDATE desfaz a anonimização (log só com o código); no dia seguinte, ele sai', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const av = await avaliacaoComArquivos(T, p.id);
    await bloquearVencido(T, p.id);
    const intruso = `${T.tenantId}/avaliacao_foto/${randomUUID()}.jpg`;
    const real = await vi.importActual<typeof import('./avaliacao-arquivos')>('./avaliacao-arquivos');
    // o gancho: depois do passo próprio, uma foto nova (gravada sem os gatilhos, como uma corrida que eles não pegassem)
    vi.mocked(apagarArquivosDasAvaliacoes).mockImplementationOnce(async (ctx, id, d) => {
      const n = await real.apagarArquivosDasAvaliacoes(ctx, id, d);
      mkdirSync(path.dirname(resolverCaminho(dataDir, intruso)), { recursive: true });
      writeFileSync(resolverCaminho(dataDir, intruso), JPEG);
      const c = await owner.pool.connect();
      try {
        await c.query('begin');
        await c.query("set local session_replication_role = 'replica'");
        await c.query(`insert into stored_files (tenant_id, patient_id, tipo, caminho, bytes, mime) values ($1, $2, 'avaliacao_foto', $3, $4, 'image/jpeg')`, [T.tenantId, id, intruso, JPEG.length]);
        await c.query(
          `insert into anthropometry_files (tenant_id, patient_id, anthropometry_id, tipo, posicao, arquivo_path, formato, bytes, concordancia_em, concordancia_por, criado_por)
           values ($1, $2, $3, 'foto', 'costas', $4, 'jpg', $5, now(), $6, $6)`,
          [T.tenantId, id, av.id, intruso, JPEG.length, T.nutriId],
        );
        await c.query('commit');
      } finally {
        c.release();
      }
      return n;
    });
    vi.mocked(arquivosDeAvaliacaoRestantes).mockClear();
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      expect(await anonimizarSo(T)).toEqual({ anonimizados: 0 });
      expect(erro).toHaveBeenCalledWith({ motivo: 'erro', tenantId: T.tenantId }, 'falha ao anonimizar paciente');
      expect(JSON.stringify(erro.mock.calls)).not.toContain(intruso); // RNF-11: só o código do erro
    } finally {
      erro.mockRestore();
    }
    // quem desfez foi a conferência depois do UPDATE ("arquivo de avaliação novo durante a anonimização")
    expect(await vi.mocked(arquivosDeAvaliacaoRestantes).mock.results.at(-1)?.value).toBe(true);
    expect((await ler(T.ctx, p.id)).anonimizadoEm).toBeNull();
    const [v] = await withTenant(T.ctx, (tx) => tx.select().from(anthropometryVersoes).where(eq(anthropometryVersoes.anthropometryId, av.id)), app.db);
    expect(v.justificativa, 'desfeito: a versão ainda não foi desidentificada').toBe('Correção do peso medido');
    expect((await linhasDe(T, p.id)).map((l) => l.arquivoPath)).toEqual([intruso]);

    expect(await anonimizarSo(T)).toEqual({ anonimizados: 1 });
    expect(await linhasDe(T, p.id)).toEqual([]);
    expect(await arquivosGuardados(T, p.id)).toEqual([]);
    expect(existsSync(resolverCaminho(dataDir, intruso))).toBe(false);
  });

  it('rede de segurança (R-346): já anonimizado com arquivo de avaliação perde arquivo e linha; o bloqueado (guarda não vencida) e o ativo ficam com os deles', async () => {
    const T = await novoTenant(app.db);
    const anonimizado = await novoPaciente(app.db, T.ctx);
    const bloqueado = await novoPaciente(app.db, T.ctx, { nome: 'Carla Dias' });
    const ativo = await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' });
    const doAnonimizado = await avaliacaoComArquivos(T, anonimizado.id);
    const doBloqueado = await avaliacaoComArquivos(T, bloqueado.id);
    const doAtivo = await avaliacaoComArquivos(T, ativo.id);
    // volta atrás de imagem: a anonimização da imagem anterior ao PR 1 não conhecia os arquivos da avaliação
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-01' }).where(eq(patients.id, anonimizado.id)), app.db);
    await withTenant(worker(T), (tx) => tx.update(patients).set({ anonimizadoEm: new Date('2026-09-02T09:00:00Z') }).where(eq(patients.id, anonimizado.id)), app.db);
    // bloqueio (pedido de exclusão atendido): fotos e anexos ficam, como prontuário
    await atenderPedidoExclusao(T.ctx, T.tenant, bloqueado.id, bloqueado.nome, deps);
    const [job] = await jobsDaExclusao(bloqueado.id);
    await concluirExclusaoAtendida(job, { db: app.db, dataDir, ultimaTentativa: false });
    vi.mocked(apagarArquivosDosAnonimizados).mockClear();

    expect(await anonimizarSo(T)).toEqual({ anonimizados: 0 });
    expect(vi.mocked(apagarArquivosDosAnonimizados)).toHaveBeenCalledTimes(1);
    expect(await linhasDe(T, anonimizado.id)).toEqual([]);
    expect(await arquivosGuardados(T, anonimizado.id)).toEqual([]);
    for (const c of doAnonimizado.caminhos) expect(existsSync(resolverCaminho(dataDir, c))).toBe(false);
    for (const [p, av] of [[bloqueado, doBloqueado], [ativo, doAtivo]] as const) {
      expect(await linhasDe(T, p.id), p.nome).toHaveLength(2);
      for (const c of av.caminhos) expect(existsSync(resolverCaminho(dataDir, c)), p.nome).toBe(true);
    }
    expect((await ler(T.ctx, bloqueado.id)).anonimizadoEm).toBeNull();
    // a avaliação do anonimizado fica (prontuário desidentificado)
    expect(await withTenant(T.ctx, (tx) => tx.select({ id: anthropometry.id }).from(anthropometry).where(eq(anthropometry.id, doAnonimizado.id)), app.db)).toHaveLength(1);
  });

  it('T8: bloqueio (pedido de exclusão atendido) mantém as fotos e os anexos incluídos pela tela (são prontuário); no fim da guarda, a anonimização os apaga', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const { id } = await registrarAntropometria(T.ctx, T.tenant, p.id, entradaDoFormulario({ data: '2026-09-01', pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum' }), deps);
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#88aa44' } }).jpeg().toBuffer();
    // pelo serviço da tela (incluirArquivoDaAvaliacao), não direto no banco
    await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'foto', posicao: 'frente', concordou: 'on', conteudo: jpeg }, { db: app.db, dataDir });
    await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'foto', posicao: 'costas', concordou: 'on', conteudo: jpeg }, { db: app.db, dataDir });
    await incluirArquivoDaAvaliacao(T.ctx, p.id, id, { tipo: 'laudo_equipamento', conteudo: PDF_ANEXO }, { db: app.db, dataDir });
    const caminhos = (await linhasDe(T, p.id)).map((l) => l.arquivoPath);
    expect(caminhos).toHaveLength(3);

    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, deps);
    const [job] = await jobsDaExclusao(p.id);
    await concluirExclusaoAtendida(job, { db: app.db, dataDir, ultimaTentativa: false });
    expect((await ler(T.ctx, p.id)).status).toBe('bloqueado');
    expect(await linhasDe(T, p.id), 'o bloqueio mantém as linhas').toHaveLength(3);
    for (const c of caminhos) expect(existsSync(resolverCaminho(dataDir, c)), 'e os arquivos').toBe(true);

    await withTenant(T.ctx, (tx) => tx.update(patients).set({ anonimizarApos: '2026-09-30' }).where(eq(patients.id, p.id)), app.db);
    expect((await anonimizarSo(T)).anonimizados).toBe(1);
    expect(await linhasDe(T, p.id)).toEqual([]);
    expect(await arquivosGuardados(T, p.id)).toEqual([]);
    for (const c of caminhos) expect(existsSync(resolverCaminho(dataDir, c))).toBe(false);
    expect(await withTenant(T.ctx, (tx) => tx.select({ id: anthropometry.id }).from(anthropometry).where(eq(anthropometry.id, id)), app.db), 'a avaliação fica (prontuário desidentificado)').toHaveLength(1);
  });

  it('T8: o texto da aba Privacidade não muda — o que se apaga na hora do bloqueio não inclui a avaliação física', () => {
    const fonte = readFileSync(path.resolve(__dirname, '../../app/painel/pacientes/[id]/privacidade/page.tsx'), 'utf8');
    const [texto] = fonte.match(/`Durante o prazo de guarda do prontuário[^`]*`/) ?? [''];
    expect(texto, 'o texto é lido (controle positivo)').toContain('Na hora são apagadas as fotos do diário, os exames enviados pelo app que ainda não foram aceitos, as autorizações de WhatsApp, as notificações no app, os convites e as conversas com a ${NOME_IA_NUTRI}');
    expect(texto).not.toMatch(/avalia|antropometr|anexo/i);
  });

  it('rede de segurança: erro de disco vai para o log só com o código; a linha e o registro do arquivo ficam para o dia seguinte', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const av = await avaliacaoComArquivos(T, p.id);
    await withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-01' }).where(eq(patients.id, p.id)), app.db);
    await withTenant(worker(T), (tx) => tx.update(patients).set({ anonimizadoEm: new Date('2026-09-02T09:00:00Z') }).where(eq(patients.id, p.id)), app.db);
    const naoPasta = path.join(dataDir, `arquivo-${randomUUID()}`);
    writeFileSync(naoPasta, 'x'); // o "dataDir" é um arquivo: o rm falha com ENOTDIR
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      vi.mocked(listarTenantsParaVarredura).mockResolvedValueOnce([{ id: T.tenantId, fuso: T.tenant.fuso }]);
      await anonimizarVencidos(app.db, now, { dataDir: naoPasta });
      expect(erro).toHaveBeenCalledWith({ motivo: 'ENOTDIR', tenantId: T.tenantId }, 'falha ao apagar arquivos da avaliação física de paciente anonimizado');
      expect(JSON.stringify(erro.mock.calls)).not.toContain(naoPasta);
    } finally {
      erro.mockRestore();
    }
    expect(await linhasDe(T, p.id)).toHaveLength(2);
    expect((await arquivosGuardados(T, p.id)).map((x) => x.c).sort()).toEqual([...av.caminhos].sort());
  });
});

describe('Plano 21B (T3, RN-660): o relatório da balança pendente na anonimização', () => {
  const owner = makeDb(inject('ownerDatabaseUrl'));
  afterAll(() => owner.pool.end());
  const worker = (T: TenantDeTeste) => ({ tenantId: T.tenantId, role: 'worker' as const });
  const bloquearVencido21b = (T: TenantDeTeste, patientId: string) =>
    withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2026-09-30' }).where(eq(patients.id, patientId)), app.db);
  const tarefasDe = (T: TenantDeTeste, patientId: string) => withTenant(T.ctx, (tx) => tx.select().from(iaTarefas).where(eq(iaTarefas.patientId, patientId)), app.db);

  it.each(['pronta', 'falhou'] as const)('tarefa %s com relatório: o arquivo e a tarefa saem; o paciente é anonimizado', async (status) => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await relatorioPendente(app.db, T.ctx, p.id, { dataDir, status, extra: status === 'falhou' ? { erro: 'interrompida' } : { resultado: {} as never } });
    expect(existsSync(resolverCaminho(dataDir, r.caminho))).toBe(true);
    await bloquearVencido21b(T, p.id);
    expect((await anonimizarSo(T)).anonimizados).toBe(1);
    expect(existsSync(resolverCaminho(dataDir, r.caminho))).toBe(false);
    expect(await arquivoExiste(app.db, T.ctx, r.caminho)).toBe(false);
    expect(await tarefasDe(T, p.id)).toEqual([]);
    expect((await ler(T.ctx, p.id)).anonimizadoEm).not.toBeNull();
  });

  it('um relatório criado entre o passo e o UPDATE desfaz a anonimização (o DELETE das tarefas o recusaria); o dia seguinte resolve', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(500)]);
    await criarExame(T.ctx, T.tenant, p.id, { titulo: 'Hemograma', data: '2026-09-01', valores: [], arquivo: PDF }, deps);
    const [exame] = await withTenant(T.ctx, (tx) => tx.select().from(exams).where(eq(exams.patientId, p.id)), app.db);
    await bloquearVencido21b(T, p.id);
    const intruso = `${T.tenantId}/avaliacao_laudo/${randomUUID()}.pdf`;
    const real = await vi.importActual<typeof import('@/modules/plataforma/armazenamento')>('@/modules/plataforma/armazenamento');
    // o gancho: ao apagar o laudo do exame (o laço dos anexos, DEPOIS do passo do relatório), um relatório novo aparece — gravado
    // sem os gatilhos, como uma corrida que eles não pegassem
    vi.mocked(apagarArquivo).mockImplementation(async (ctx, filtro, d) => {
      if ('caminho' in filtro && filtro.caminho === exame.arquivoPath) {
        const c = await owner.pool.connect();
        try {
          await c.query('begin');
          await c.query("set local session_replication_role = 'replica'");
          await c.query(`insert into stored_files (tenant_id, patient_id, tipo, caminho, bytes, mime) values ($1, $2, 'avaliacao_laudo', $3, 10, 'application/pdf')`, [T.tenantId, p.id, intruso]);
          await c.query(
            `insert into ia_tarefas (tenant_id, patient_id, tipo, status, pedido_por, modelo, prompt_versao, reserva_micro_usd, laudo_path)
             values ($1, $2, 'leitura_bioimpedancia', 'na_fila', $3, 'm', 'p', 0, $4)`,
            [T.tenantId, p.id, T.nutriId, intruso],
          );
          await c.query('commit');
        } finally {
          c.release();
        }
      }
      return real.apagarArquivo(ctx, filtro, d);
    });
    const erro = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    try {
      expect(await anonimizarSo(T)).toEqual({ anonimizados: 0 });
    } finally {
      erro.mockRestore();
      vi.mocked(apagarArquivo).mockImplementation(real.apagarArquivo);
    }
    expect((await ler(T.ctx, p.id)).anonimizadoEm).toBeNull();
    expect(await tarefasDe(T, p.id)).toHaveLength(1);
    expect(await anonimizarSo(T)).toEqual({ anonimizados: 1 });
    expect(await tarefasDe(T, p.id)).toEqual([]);
    expect(await arquivoExiste(app.db, T.ctx, intruso)).toBe(false);
  });

  it('a anonimização da "imagem anterior" (DELETE das tarefas sem o passo do relatório) → 42501 e nada anonimizado', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await relatorioPendente(app.db, T.ctx, p.id, { dataDir, status: 'falhou', extra: { erro: 'interrompida' } });
    await bloquearVencido21b(T, p.id);
    await withTenant(worker(T), (tx) => tx.update(patients).set({ anonimizadoEm: now }).where(eq(patients.id, p.id)), app.db);
    await expect(withTenant(worker(T), (tx) => tx.delete(iaTarefas).where(eq(iaTarefas.patientId, p.id)), app.db)).rejects.toSatisfy(
      (e: unknown) => ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code === '42501',
    );
    expect(await tarefasDe(T, p.id)).toHaveLength(1);
    expect(await arquivoExiste(app.db, T.ctx, r.caminho)).toBe(true);
  });

  it('exclusão atendida com relatório pendente: a tarefa na fila é cancelada e o relatório é solto pela varredura (titular bloqueado)', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const r = await relatorioPendente(app.db, T.ctx, p.id, { dataDir });
    await atenderPedidoExclusao(T.ctx, T.tenant, p.id, p.nome, deps);
    const [t] = await tarefasDe(T, p.id);
    expect(t).toMatchObject({ status: 'cancelada', laudoPath: r.caminho });
    const { soltarRelatoriosEncerrados } = await import('@/modules/ia/bioimpedancia/varredura');
    expect(await soltarRelatoriosEncerrados(worker(T), { db: app.db, dataDir })).toBe(1);
    expect(await arquivoExiste(app.db, T.ctx, r.caminho)).toBe(false);
    expect((await tarefasDe(T, p.id))[0].laudoPath).toBeNull();
  });
});
