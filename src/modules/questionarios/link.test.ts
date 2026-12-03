import { afterAll, describe, expect, inject, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { consultaDireta } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { conexaoCom, envioDireto, esperarTravaDe, ipDeTeste, leiturasDo, lerEnvio, MOTIVO, NOME_MARCADOR, RESPOSTAS_OK, SNAPSHOT } from '../../../test/questionarios';
import { closeDb } from '@/db/client';
import { appointments, patients, tenants, type PatientRow } from '@/db/schema';
import { SEM_CONTA_PERMITIDOS, withTenant, type TenantContext } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { listAccessHistory, rotuloDaAcao } from '@/modules/plataforma/audit';
import { MSG_RESPOSTA } from './constantes';
import { cancelarEnvio } from './envios';
import { abrirPeloLink, LIMITE_LINK, responderPeloLink, type DepsLinkQuestionario } from './link';
import { assinarLink } from './link-token';
import { abrirParaResponder, responderQuestionario } from './paciente';

/**
 * Plano 27, Tarefa 4 (US-524, RN-527, RN-528, RN-529, QP-D54): a abertura e a resposta pelo link do e-mail, sem login, e a
 * mesma disponibilidade no app — o envio só abre com o consultório `ativa`, o titular `ativo` e não anonimizado e o envio
 * aberto (`ENVIO_VISIVEL`); senão "Este questionário não está mais aberto.", sem 500 nem 42501 e sem gravar.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const IP = '203.0.113.77';
const depsLink = (o: Partial<DepsLinkQuestionario> = {}): DepsLinkQuestionario => ({ db: app.db, ip: IP, ipDoLimite: ipDeTeste(), ...o });
const DIA = 86_400_000;
let seq = 0;
const consulta = (T: TenantDeTeste, patientId: string, dias = 3) => consultaDireta(app.db, T.ctx, patientId, new Date(Date.now() + dias * DIA + ++seq * 2 * 3_600_000), 60);
const tokenDe = (T: TenantDeTeste, p: Pick<PatientRow, 'id' | 'email'>, envioId: string, email = p.email!) =>
  assinarLink({ tenantId: T.tenantId, patientId: p.id, envioId, email, emitidoEm: new Date() });
const respostasNoBanco = async (envioId: string) => (await owner.db.execute<{ n: number }>(sql`select count(*)::int as n from audit_log where entidade = 'questionario_resposta' and entidade_id = ${envioId}`)).rows[0].n;

/** Consultório, paciente com conta (o app) e um envio aberto ligado a uma consulta futura. */
async function cenario() {
  const T = await novoTenant(app.db);
  const { paciente: p, userId } = await pacienteComConta(app.db, T);
  const consultaId = await consulta(T, p.id);
  const envioId = await envioDireto(app.db, T, p.id, { appointmentId: consultaId });
  const ctxApp: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: p.id, actorUserId: userId, ip: '198.51.100.9' };
  return { T, p, userId, consultaId, envioId, ctxApp, token: tokenDe(T, p, envioId) };
}

describe('abrirPeloLink (US-524, RN-527, RN-528)', () => {
  it('link válido: consultório, data da consulta, abertura e perguntas — nada do nome do modelo, do paciente nem de respostas (chaves)', async () => {
    const C = await cenario();
    const e = await abrirPeloLink(C.token, depsLink());
    expect(e.estado).toBe('aberto');
    if (e.estado !== 'aberto') return;
    expect(Object.keys(e).sort()).toEqual(['consultorio', 'estado', 'formulario', 'fuso']);
    expect(Object.keys(e.formulario).sort()).toEqual(['consultaInicio', 'introducao', 'perguntas']);
    const [c] = await owner.db.select({ inicio: appointments.inicio }).from(appointments).where(eq(appointments.id, C.consultaId));
    expect(e).toMatchObject({ consultorio: 'Debby Silva', fuso: 'America/Sao_Paulo', formulario: { introducao: SNAPSHOT.introducao, perguntas: SNAPSHOT.perguntas } });
    expect(e.formulario.consultaInicio?.getTime()).toBe(c.inicio.getTime());
    const json = JSON.stringify(e);
    expect(json).not.toContain(NOME_MARCADOR);
    expect(json).not.toContain(C.p.nome);
    expect(json).not.toContain(C.p.email!);
  });

  it('a abertura grava um auditRead (entidade questionario, id do envio, ator nulo, IP); link inválido não grava nenhum', async () => {
    const C = await cenario();
    await abrirPeloLink('x'.repeat(92), depsLink());
    await abrirPeloLink(tokenDe(C.T, C.p, C.envioId, 'outra@ex.com'), depsLink());
    expect(await leiturasDo(owner.db, C.p.id)).toEqual([]);
    await abrirPeloLink(C.token, depsLink());
    expect(await leiturasDo(owner.db, C.p.id)).toEqual([{ entidade: 'questionario', entidade_id: C.envioId, ator: null, ip: IP }]);
  });

  it('e-mail do cadastro corrigido: o link antigo morre ("Este link não é mais válido…"); token adulterado também', async () => {
    const C = await cenario();
    await withTenant(C.T.ctx, (tx) => tx.update(patients).set({ email: 'novo@ex.com' }).where(eq(patients.id, C.p.id)), app.db);
    expect(await abrirPeloLink(C.token, depsLink())).toEqual({ estado: 'invalido' });
    expect(await responderPeloLink(C.token, RESPOSTAS_OK, depsLink())).toEqual({ ok: false, estado: 'invalido' });
    expect((await lerEnvio(owner.db, C.envioId)).situacao).toBe('enviado');
    for (const t of ['', 'abc', null, 42, `${C.token.slice(0, -2)}AA`]) expect(await abrirPeloLink(t, depsLink()), String(t)).toEqual({ estado: 'invalido' });
    expect(MSG_RESPOSTA.invalido).toBe('Este link não é mais válido. Peça um novo à sua nutricionista.');
  });

  it('respondido → "Este questionário já foi respondido.", sem as respostas e sem leitura gravada', async () => {
    const C = await cenario();
    expect(await responderPeloLink(C.token, RESPOSTAS_OK, depsLink())).toEqual({ ok: true });
    const leiturasAntes = (await leiturasDo(owner.db, C.p.id)).length;
    const e = await abrirPeloLink(C.token, depsLink());
    expect(e).toEqual({ estado: 'respondido' });
    expect((await leiturasDo(owner.db, C.p.id)).length).toBe(leiturasAntes);
    expect(await responderPeloLink(C.token, RESPOSTAS_OK, depsLink())).toEqual({ ok: false, estado: 'respondido' });
    expect(MSG_RESPOSTA.respondido).toBe('Este questionário já foi respondido.');
  });

  it(`RN-527: a ${LIMITE_LINK.tentativas + 1}ª tentativa do mesmo IP em 10 minutos → "Muitas tentativas…" e nada grava`, async () => {
    const C = await cenario();
    const deps = depsLink();
    for (let i = 0; i < LIMITE_LINK.tentativas; i++) expect((await abrirPeloLink('lixo', deps)).estado).toBe('invalido');
    expect(await abrirPeloLink(C.token, deps)).toEqual({ estado: 'limite' });
    expect(await responderPeloLink(C.token, RESPOSTAS_OK, deps)).toEqual({ ok: false, estado: 'limite' });
    expect(await leiturasDo(owner.db, C.p.id)).toEqual([]);
    expect((await lerEnvio(owner.db, C.envioId)).situacao).toBe('enviado');
    // outro IP continua
    expect((await abrirPeloLink(C.token, depsLink())).estado).toBe('aberto');
    expect(MSG_RESPOSTA.limite).toBe('Muitas tentativas. Tente de novo em alguns minutos.');
  });
});

describe('responderPeloLink (RN-529, canal link)', () => {
  it('resposta válida: respondido pelo link, um criar de questionario_resposta com ator nulo e IP; o alterar do gatilho fica fora do Histórico', async () => {
    const C = await cenario();
    expect(await responderPeloLink(C.token, RESPOSTAS_OK, depsLink())).toEqual({ ok: true });
    const e = await lerEnvio(owner.db, C.envioId);
    expect(e).toMatchObject({ situacao: 'respondido', respondidoVia: 'link', respostas: { [MOTIVO]: 'Emagrecer com saúde', 'b1f1a7d0-0000-4000-8000-000000000002': false, 'b1f1a7d0-0000-4000-8000-000000000003': ['Azia'] } });
    expect(e.respondidoEm).toBeInstanceOf(Date);
    const { rows } = await owner.db.execute<{ acao: string; entidade: string; ator: string | null; ip: string | null }>(
      sql`select acao, entidade, actor_user_id as ator, ip from audit_log where entidade_id = ${C.envioId} and acao <> 'ler' order by criado_em`,
    );
    expect(rows).toEqual([
      { acao: 'criar', entidade: 'questionario', ator: C.T.nutriId, ip: '203.0.113.20' }, // o envio (gatilho)
      { acao: 'alterar', entidade: 'questionario', ator: null, ip: IP }, // a resposta, pelo gatilho
      { acao: 'criar', entidade: 'questionario_resposta', ator: null, ip: IP },
    ]);
    const h = await listAccessHistory(C.T.ctx, C.p.id, 1, app.db);
    expect(h.itens.filter((i) => i.entidadeId === C.envioId).map((i) => rotuloDaAcao(i))).toEqual(['Respondeu questionário', 'Enviou questionário']);
  });

  it('obrigatória em branco → erro por campo ("Responda: …") e nada grava', async () => {
    const C = await cenario();
    expect(await responderPeloLink(C.token, { ...RESPOSTAS_OK, [MOTIVO]: '   ' }, depsLink())).toEqual({ ok: false, erros: { [MOTIVO]: 'Responda: Qual é o principal motivo da consulta?' } });
    expect((await lerEnvio(owner.db, C.envioId)).situacao).toBe('enviado');
    expect(await respostasNoBanco(C.envioId)).toBe(0);
  });

  it('resposta pelo link (sem login) × bloqueio, em duas conexões: o bloqueio trava primeiro; a resposta espera e recebe "não está mais aberto"; nenhum 40P01', async () => {
    const C = await cenario();
    const equipe = await conexaoCom(app.pool, C.T.ctx);
    let r: unknown;
    try {
      await equipe.query('select 1 from patients where id = $1 for update', [C.p.id]);
      await equipe.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [C.p.id]);
      await equipe.query(
        `update questionario_envios set situacao = 'cancelado', cancelado_em = now(), cancelado_por = $2, cancelado_motivo = 'paciente_bloqueado' where patient_id = $1 and situacao = 'enviado'`,
        [C.p.id, C.T.nutriId],
      );
      const resposta = responderPeloLink(C.token, RESPOSTAS_OK, depsLink()).then((x) => x, (e: unknown) => e);
      await esperarTravaDe(owner.pool, '%from "patients"%for key share%');
      await equipe.query('commit');
      r = await resposta;
    } finally {
      await equipe.query('rollback').catch(() => undefined);
      equipe.release();
    }
    expect(r).toEqual({ ok: false, estado: 'fechado' });
    expect(await lerEnvio(owner.db, C.envioId)).toMatchObject({ situacao: 'cancelado', canceladoMotivo: 'paciente_bloqueado', respostas: null });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// QP-D54 / QP-D53: indisponível → o mesmo texto no link e no app, sem 500 nem 42501 e sem gravar
// ---------------------------------------------------------------------------------------------------------------------

type Cenario = Awaited<ReturnType<typeof cenario>>;
const CASOS: [string, (C: Cenario) => Promise<unknown>, Date?][] = [
  ['titular arquivado (o envio continua enviado)', (C) => owner.db.update(patients).set({ status: 'arquivado' }).where(eq(patients.id, C.p.id))],
  ['titular bloqueado', (C) => owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${C.p.id}`)],
  // a anonimização de verdade também limpa o e-mail (e o link vira "inválido"); aqui o e-mail fica, para provar o ramo do titular
  ['titular anonimizado', (C) => owner.db.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = now(), anonimizado_em = now() where id = ${C.p.id}`)],
  ['consultório suspenso', (C) => owner.db.update(tenants).set({ status: 'suspensa' }).where(eq(tenants.id, C.T.tenantId))],
  [
    'consulta cancelada antes da rodada do worker',
    (C) => withTenant(C.T.ctx, (tx) => tx.update(appointments).set({ status: 'cancelada', canceladoPor: 'nutri', canceladaEm: new Date() }).where(eq(appointments.id, C.consultaId)), app.db),
  ],
  [
    'consulta movida para um horário que já passou',
    (C) => {
      const passou = new Date(Date.now() - 2 * 3_600_000);
      return withTenant(C.T.ctx, (tx) => tx.update(appointments).set({ inicio: passou, fim: new Date(passou.getTime() + 3_600_000) }).where(eq(appointments.id, C.consultaId)), app.db);
    },
  ],
  ['envio cancelado pela nutricionista', (C) => cancelarEnvio(C.T.ctx, C.p.id, C.envioId, { db: app.db, appUrl: 'https://x' })],
  ['envio vencido (o prazo passou)', async () => undefined, new Date(Date.now() + 30 * DIA)],
];

describe('QP-D54: "Este questionário não está mais aberto." no link e no app, sem gravar', () => {
  for (const [nome, preparar, agora] of CASOS) {
    it(nome, async () => {
      const C = await cenario();
      await preparar(C);
      const antes = await lerEnvio(owner.db, C.envioId);
      const leiturasAntes = (await leiturasDo(owner.db, C.p.id)).length;
      // link
      expect(await abrirPeloLink(C.token, depsLink({ agora }))).toEqual({ estado: 'fechado' });
      expect(await responderPeloLink(C.token, RESPOSTAS_OK, depsLink({ agora }))).toEqual({ ok: false, estado: 'fechado' });
      // app
      expect(await abrirParaResponder(C.ctxApp, C.envioId, { db: app.db, agora })).toEqual({ estado: 'fechado' });
      expect(await responderQuestionario(C.ctxApp, C.envioId, RESPOSTAS_OK, { db: app.db, agora })).toEqual({ ok: false, estado: 'fechado' });
      // nada gravado: nem a resposta, nem a leitura
      const depois = await lerEnvio(owner.db, C.envioId);
      expect(depois.situacao).toBe(antes.situacao);
      expect(depois.respostas).toBeNull();
      expect(await respostasNoBanco(C.envioId)).toBe(0);
      expect((await leiturasDo(owner.db, C.p.id)).length).toBe(leiturasAntes);
      expect(MSG_RESPOSTA.fechado).toBe('Este questionário não está mais aberto.');
    });
  }
});

describe('guarda do semConta (N7)', () => {
  it('link.ts é o único arquivo do Plano 27 em SEM_CONTA_PERMITIDOS', () => {
    expect(SEM_CONTA_PERMITIDOS.filter((f) => f.startsWith('src/modules/questionarios/'))).toEqual(['src/modules/questionarios/link.ts']);
  });
});

describe('paciente sem conta (só o link) também responde', () => {
  it('o link de quem não usa o app grava pelo canal link', async () => {
    const T = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx);
    const envioId = await envioDireto(app.db, T, p.id);
    expect(await responderPeloLink(tokenDe(T, p, envioId), RESPOSTAS_OK, depsLink())).toEqual({ ok: true });
    expect((await lerEnvio(owner.db, envioId)).respondidoVia).toBe('link');
  });
});
