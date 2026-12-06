import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { mensagemNoBanco } from '../../../test/ia-nutri';
import { makeDb } from '../../../test/db';
import { stopBoss } from '@/jobs/boss';
import { consultorioDoChat, esperarBloqueio, mensagemDoDono, naSessao, pacienteDoChat } from '../../../test/mensagens';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { closeDb, type Db } from '@/db/client';
import type { iaNutriMensagens } from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { conversaDoPaciente } from '@/modules/ia/nutri-paciente/conversa';
import { contadorDeDuvidas, filaDeDuvidas, marcarComoVista } from '@/modules/ia/nutri-paciente/duvidas';
import { iaNutriParaExportacao } from '@/modules/ia/nutri-paciente/lgpd';
import { avisarRiscoIaNutri } from '@/modules/ia/nutri-paciente/risco-job';
import { PacienteNaoEncontradoError } from '@/modules/pacientes/base';
import { MSG_MENSAGENS, MSG_PORTAL_MENSAGENS } from './constantes';
import { minhaConversa, pausarConversa } from './conversa';
import { avisoNoHorario, enviarComoNutri, enviarComoPaciente, responderDuvidaPelaConversa, textoDoEnvio } from './envio';
import { salvarConfiguracao } from './horario';

/**
 * Plano 25, T3 (RN-443, RN-444, RN-447, RN-449, RN-458; CH-D70, CH-D72): o envio de texto pelos dois lados. O gatilho
 * chat_mensagens_regras e a política paciente_chat_envio (0133) são a rede; o módulo confere antes e devolve os erros da tela.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  // T4: o envio dispara o motor de avisos (pg-boss) e enfileira e-mail
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const consultorio = () => consultorioDoChat(app.db, owner.pool);
const mensagensDe = async (T: TenantDeTeste, p: string) =>
  (await naSessao(app.db, T.ctx, sql`select autor, autor_user_id, autor_nome, autor_crn, texto, risco from chat_mensagens where patient_id = ${p} order by criada_em, id`)) as {
    autor: string;
    autor_user_id: string;
    autor_nome: string | null;
    autor_crn: string | null;
    texto: string;
    risco: string | null;
  }[];
const avisoDe = async (T: TenantDeTeste) =>
  (await naSessao(app.db, T.ctx, sql`select aviso_email, aviso_nutri_em from chat_avisos_nutri`)) as { aviso_email: boolean; aviso_nutri_em: string | null }[];
const semTransacao = () => {
  const transaction = vi.fn(() => {
    throw new Error('abriu transação');
  });
  return { db: { transaction } as unknown as Db, transaction };
};
/** Horário ligado o tempo todo: p_no_horario = true em qualquer hora do teste. */
const sempreNoHorario = (T: TenantDeTeste) =>
  salvarConfiguracao(T.ctx, { horarioAtivo: true, avisoEmail: true, faixas: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ diaSemana: d, inicioMin: 0, fimMin: 1440 })) }, app.db);

describe('Plano 25 — enviarComoNutri (RN-443, RN-447, RN-475)', () => {
  it('grava a mensagem da nutricionista com o carimbo do consultório, em nome da usuária, com o texto sem espaços nas pontas', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const r = await enviarComoNutri(T.ctx, c.p, { texto: '  Bom dia, Ana!\n' }, app.db);
    expect(r).toEqual({ id: expect.any(String) });
    expect(await mensagensDe(T, c.p)).toEqual([
      { autor: 'nutri', autor_user_id: T.nutriId, autor_nome: 'Débora Nutricionista', autor_crn: 'CRN-3 12345', texto: 'Bom dia, Ana!', risco: null },
    ]);
  });

  it('vazio, longo, conversa pausada ou não liberada, titular arquivado e sem carimbo → erro com o texto da §6.2 e nada gravado', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const E = MSG_MENSAGENS.erros;
    expect(await enviarComoNutri(T.ctx, c.p, { texto: '   ' }, app.db)).toEqual({ erro: 'vazio', mensagem: E.semConteudo });
    expect(await enviarComoNutri(T.ctx, c.p, { texto: 'a'.repeat(2001) }, app.db)).toEqual({ erro: 'longo', mensagem: E.textoLongo });
    // 2.000 caracteres contados como o Postgres conta (pontos de código), não como o JS (unidades UTF-16)
    expect(await enviarComoNutri(T.ctx, c.p, { texto: '😀'.repeat(2000) }, app.db)).toEqual({ id: expect.any(String) });
    await pausarConversa(T.ctx, c.p, app.db);
    expect(await enviarComoNutri(T.ctx, c.p, { texto: 'Oi' }, app.db)).toEqual({ erro: 'conversa', mensagem: E.conversaFechada });
    const naoLiberada = await pacienteDoChat(app.db, T, { liberar: false });
    expect(await enviarComoNutri(T.ctx, naoLiberada.p, { texto: 'Oi' }, app.db)).toEqual({ erro: 'conversa', mensagem: E.conversaFechada });
    const arquivado = await pacienteDoChat(app.db, T);
    await owner.pool.query("update patients set status = 'arquivado' where id = $1", [arquivado.p]);
    expect(await enviarComoNutri(T.ctx, arquivado.p, { texto: 'Oi' }, app.db)).toEqual({ erro: 'conversa', mensagem: E.conversaFechada });
    const outra = await pacienteDoChat(app.db, T);
    await owner.pool.query('update tenants set crn = null where id = $1', [T.tenantId]);
    expect(await enviarComoNutri(T.ctx, outra.p, { texto: 'Oi' }, app.db)).toEqual({ erro: 'carimbo', mensagem: E.semCarimbo });
    expect(await mensagensDe(T, c.p)).toHaveLength(1); // só a de 2.000 emojis
    for (const x of [naoLiberada, arquivado, outra]) expect(await mensagensDe(T, x.p)).toEqual([]);
  });

  it('paciente de outro consultório → PacienteNaoEncontradoError; sessão que não é nutri → Error antes da transação', async () => {
    const T = await consultorio();
    const outro = await consultorio();
    const c = await pacienteDoChat(app.db, outro);
    await expect(enviarComoNutri(T.ctx, c.p, { texto: 'Oi' }, app.db)).rejects.toBeInstanceOf(PacienteNaoEncontradoError);
    for (const ctx of [c.P, { tenantId: outro.tenantId, role: 'worker' as const }]) {
      const { db, transaction } = semTransacao();
      await expect(enviarComoNutri(ctx, c.p, { texto: 'Oi' }, db)).rejects.toThrow('mensagens: só a sessão nutri');
      expect(transaction).not.toHaveBeenCalled();
    }
  });
});

describe('Plano 25 — texto com caractere que o Postgres recusa (SUS-109, regra 3)', () => {
  it('NUL e surrogate sem par saem antes de gravar, nos dois lados; nenhum erro do banco (22021) leva o texto ao log', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    expect(await enviarComoNutri(T.ctx, c.p, { texto: 'Bom\u0000 dia\ud800!' }, app.db)).toEqual({ id: expect.any(String) });
    expect(await enviarComoPaciente(c.P, { texto: 'Tudo\u0000 bem\udc00?' }, app.db)).toEqual({ id: expect.any(String), textoFixo: null });
    expect((await mensagensDe(T, c.p)).map((m) => m.texto)).toEqual(['Bom dia!', 'Tudo bem?']);
    expect(await enviarComoNutri(T.ctx, c.p, { texto: '\u0000\ud800' }, app.db)).toEqual({ erro: 'vazio', mensagem: MSG_MENSAGENS.erros.semConteudo });
  });
});

describe('Rodada da T9 (pendência da T8, interface M1) — textoDoEnvio e a quebra de linha do formulário', () => {
  it('\\r\\n (e o \\r sozinho) viram \\n antes de contar e de gravar: o que coube no maxLength do campo não volta como `longo`', () => {
    // o navegador conta a quebra como 1 no maxLength (2.000) e manda \r\n no formulário
    const doCampo = `${'a'.repeat(999)}\r\n${'b'.repeat(1000)}`;
    expect(textoDoEnvio(doCampo)).toBe(`${'a'.repeat(999)}\n${'b'.repeat(1000)}`);
    expect(textoDoEnvio('Linha 1\rLinha 2\r\nLinha 3')).toBe('Linha 1\nLinha 2\nLinha 3');
    expect(textoDoEnvio(`${'a'.repeat(1000)}\n${'b'.repeat(1000)}`)).toBe('longo');
  });

  it('a mensagem de várias linhas do formulário é gravada com \\n', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    expect(await enviarComoNutri(T.ctx, c.p, { texto: 'Bom dia\r\nTudo bem?' }, app.db)).toEqual({ id: expect.any(String) });
    expect((await mensagensDe(T, c.p)).map((m) => m.texto)).toEqual(['Bom dia\nTudo bem?']);
  });
});

describe('Plano 25 — enviarComoPaciente (RN-443, RN-447, RN-449)', () => {
  it('grava a mensagem do paciente sem carimbo, em nome da conta; sem risco, textoFixo nulo', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    expect(await enviarComoPaciente(c.P, { texto: ' Posso trocar a banana? ' }, app.db)).toEqual({ id: expect.any(String), textoFixo: null });
    expect(await mensagensDe(T, c.p)).toEqual([{ autor: 'paciente', autor_user_id: c.u, autor_nome: null, autor_crn: null, texto: 'Posso trocar a banana?', risco: null }]);
  });

  it('sintoma agudo grava `sintoma_agudo` e devolve o texto fixo; autolesão grava `emergencia`; transtorno, `transtorno_alimentar`', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    expect(await enviarComoPaciente(c.P, { texto: 'meu peito dói' }, app.db)).toMatchObject({ textoFixo: 'sintoma_agudo' });
    expect(await enviarComoPaciente(c.P, { texto: 'eu me mato' }, app.db)).toMatchObject({ textoFixo: 'risco_emergencia' });
    expect(await enviarComoPaciente(c.P, { texto: 'vomito depois de comer pra não engordar' }, app.db)).toMatchObject({ textoFixo: 'risco_transtorno' });
    expect((await mensagensDe(T, c.p)).map((m) => m.risco)).toEqual(['sintoma_agudo', 'emergencia', 'transtorno_alimentar']);
  });

  it('limites: 30 na última hora e 200 no dia (no fuso do consultório) → "muitas", nada gravado; as de ontem não contam', async () => {
    const T = await consultorio();
    const hora = await pacienteDoChat(app.db, T);
    for (let i = 0; i < 30; i++) await mensagemDoDono(owner.pool, T, hora, { criadaEm: new Date(Date.now() - (i + 1) * 60_000).toISOString() });
    expect(await enviarComoPaciente(hora.P, { texto: 'Oi' }, app.db)).toEqual({ erro: 'muitas', mensagem: MSG_PORTAL_MENSAGENS.erros.muitas });
    expect(await mensagensDe(T, hora.p)).toHaveLength(30);

    const inicio = `(date_trunc('day', now() at time zone '${T.tenant.fuso}') at time zone '${T.tenant.fuso}')`;
    const dia = await pacienteDoChat(app.db, T);
    await owner.pool.query(
      `insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, texto, criada_em)
       select $1, $2, 'paciente', $3, 'Oi', ${inicio} from generate_series(1, 200)`,
      [T.tenantId, dia.p, dia.u],
    );
    expect(await enviarComoPaciente(dia.P, { texto: 'Oi' }, app.db)).toMatchObject({ erro: 'muitas' });

    const ontem = await pacienteDoChat(app.db, T);
    await owner.pool.query(
      `insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, texto, criada_em)
       select $1, $2, 'paciente', $3, 'Oi', least(${inicio} - interval '1 second', now() - interval '61 minutes') from generate_series(1, 200)`,
      [T.tenantId, ontem.p, ontem.u],
    );
    expect(await enviarComoPaciente(ontem.P, { texto: 'Oi' }, app.db)).toMatchObject({ textoFixo: null });
  });

  it('M8: recusado por "muitas" com sinal de risco no texto → o erro leva o textoFixo do socorro; nada é gravado', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    for (let i = 0; i < 30; i++) await mensagemDoDono(owner.pool, T, c, { criadaEm: new Date(Date.now() - (i + 1) * 60_000).toISOString() });
    expect(await enviarComoPaciente(c.P, { texto: 'meu peito dói' }, app.db)).toEqual({ erro: 'muitas', mensagem: MSG_PORTAL_MENSAGENS.erros.muitas, textoFixo: 'sintoma_agudo' });
    expect(await enviarComoPaciente(c.P, { texto: 'Oi' }, app.db)).toEqual({ erro: 'muitas', mensagem: MSG_PORTAL_MENSAGENS.erros.muitas });
    expect(await mensagensDe(T, c.p)).toHaveLength(30);
  });

  it('conversa pausada ou não liberada, vazio e longo → erro com o texto do portal e nada gravado', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const E = MSG_PORTAL_MENSAGENS.erros;
    expect(await enviarComoPaciente(c.P, { texto: '' }, app.db)).toEqual({ erro: 'vazio', mensagem: E.semConteudo });
    expect(await enviarComoPaciente(c.P, { texto: 'a'.repeat(2001) }, app.db)).toEqual({ erro: 'longo', mensagem: E.textoLongo });
    await pausarConversa(T.ctx, c.p, app.db);
    expect(await enviarComoPaciente(c.P, { texto: 'Oi' }, app.db)).toEqual({ erro: 'conversa', mensagem: E.pausadaNoEnvio });
    const naoLiberada = await pacienteDoChat(app.db, T, { liberar: false });
    expect(await enviarComoPaciente(naoLiberada.P, { texto: 'Oi' }, app.db)).toEqual({ erro: 'conversa', mensagem: E.pausadaNoEnvio });
    expect(await mensagensDe(T, c.p)).toEqual([]);
    expect(await mensagensDe(T, naoLiberada.p)).toEqual([]);
  });

  it('sessão sem conta, da nutricionista ou do worker → Error antes da transação', async () => {
    const T = await consultorio();
    const p = await novoPaciente(app.db, T.ctx);
    const semConta: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: p.id, semConta: true };
    for (const ctx of [semConta, T.ctx, { tenantId: T.tenantId, role: 'worker' as const }]) {
      const { db, transaction } = semTransacao();
      await expect(enviarComoPaciente(ctx, { texto: 'Oi' }, db)).rejects.toThrow('mensagens: só a sessão de paciente com conta');
      expect(transaction).not.toHaveBeenCalled();
    }
  });
});

describe('Plano 25 — aviso à nutricionista no envio do paciente (RN-458; CH-D70, CH-D72)', () => {
  it('app_chat_aviso_nutri_devido roda em todo envio gravado (a linha do aviso nasce no primeiro), e nunca num envio recusado', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    expect(await enviarComoPaciente(c.P, { texto: '' }, app.db)).toMatchObject({ erro: 'vazio' });
    await pausarConversa(T.ctx, c.p, app.db);
    expect(await enviarComoPaciente(c.P, { texto: 'Oi' }, app.db)).toMatchObject({ erro: 'conversa' });
    expect(await avisoDe(T)).toEqual([]); // recusado: a função não foi chamada
    const d = await pacienteDoChat(app.db, T);
    expect(await enviarComoPaciente(d.P, { texto: 'Oi' }, app.db)).toMatchObject({ textoFixo: null });
    expect(await avisoDe(T)).toHaveLength(1); // chamada mesmo com o horário desligado (p_no_horario pode ser falso)
  });

  it('canal lateral: com o e-mail devido (true) ou não (false), a resposta ao paciente é a mesma — mesmas chaves, mesmos valores', async () => {
    const T = await consultorio();
    await sempreNoHorario(T);
    const c = await pacienteDoChat(app.db, T);
    const devido = await enviarComoPaciente(c.P, { texto: 'Oi' }, app.db);
    const marca = (await avisoDe(T))[0].aviso_nutri_em;
    expect(marca).not.toBeNull(); // a função devolveu true e marcou a janela
    const naoDevido = await enviarComoPaciente(c.P, { texto: 'Oi' }, app.db);
    expect((await avisoDe(T))[0].aviso_nutri_em).toBe(marca); // dentro das 2 h: false, a marca não mudou
    await salvarConfiguracao(T.ctx, { horarioAtivo: true, avisoEmail: false, faixas: [] }, app.db);
    const desligado = await enviarComoPaciente(c.P, { texto: 'Oi' }, app.db);
    const semId = (r: object) => ({ ...r, id: 'x' });
    expect(Object.keys(devido).sort()).toEqual(['id', 'textoFixo']);
    expect(Object.keys(naoDevido).sort()).toEqual(Object.keys(devido).sort());
    expect(Object.keys(desligado).sort()).toEqual(Object.keys(devido).sort());
    expect(semId(naoDevido)).toEqual(semId(devido));
    expect(semId(desligado)).toEqual(semId(devido));
  });

  it('envio do paciente × configuração travada: o horário do aviso é lido sem trava, e o envio termina antes do commit de quem segura chat_configuracoes', async () => {
    const T = await consultorio();
    await salvarConfiguracao(T.ctx, { horarioAtivo: true, avisoEmail: true, faixas: [{ diaSemana: 1, inicioMin: 480, fimMin: 720 }] }, app.db);
    const c = await pacienteDoChat(app.db, T);
    const outra = await app.pool.connect();
    try {
      // como salvarConfiguracao: a linha da configuração travada, sem commit
      await outra.query('begin');
      await outra.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [T.tenantId, T.nutriId]);
      await outra.query('select 1 from chat_configuracoes where tenant_id = $1 for update', [T.tenantId]);
      const r = await Promise.race([enviarComoPaciente(c.P, { texto: 'Oi' }, app.db), new Promise<'preso'>((ok) => setTimeout(() => ok('preso'), 3000))]);
      expect(r).toMatchObject({ textoFixo: null });
    } finally {
      await outra.query('rollback').catch(() => undefined);
      outra.release();
    }
    expect(await mensagensDe(T, c.p)).toHaveLength(1);
  });

  it('M7: o horário do aviso — dentro das faixas com o horário ligado; desligado ou ligado sem faixas, fora das 21h–8h', () => {
    const fuso = 'America/Sao_Paulo';
    const as = (h: string) => new Date(`2026-11-23T${h}:00-03:00`); // segunda
    const faixas = [{ diaSemana: 1, inicioMin: 9 * 60, fimMin: 12 * 60 }];
    expect(avisoNoHorario({ horarioAtivo: true, faixas }, fuso, as('10:00'))).toBe(true);
    expect(avisoNoHorario({ horarioAtivo: true, faixas }, fuso, as('14:00'))).toBe(false);
    for (const h of [{ horarioAtivo: false, faixas }, { horarioAtivo: true, faixas: [] }]) {
      expect(avisoNoHorario(h, fuso, as('14:00'))).toBe(true);
      expect(avisoNoHorario(h, fuso, as('08:00'))).toBe(true);
      expect(avisoNoHorario(h, fuso, as('21:00'))).toBe(false);
      expect(avisoNoHorario(h, fuso, as('07:59'))).toBe(false);
    }
  });
});

describe('Plano 25 — concorrência do envio (RN-447)', () => {
  it('pausar × envio do paciente: o envio que começou depois da pausa espera o paciente e é recusado, sem 40P01', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const outra = await app.pool.connect();
    let fechada = false;
    try {
      // como pausarConversa: o paciente FOR UPDATE, depois a conversa pausada, ainda sem commit
      await outra.query('begin');
      await outra.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [T.tenantId, T.nutriId]);
      await outra.query('select 1 from patients where id = $1 for update', [c.p]);
      await outra.query('update chat_conversas set pausada_em = now(), pausada_por = $2 where patient_id = $1', [c.p, T.nutriId]);
      const pid = (await outra.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
      const envio = enviarComoPaciente(c.P, { texto: 'Oi' }, app.db).then(
        (x) => x,
        (e: unknown) => e,
      );
      await esperarBloqueio(owner.pool, pid);
      await outra.query('commit');
      fechada = true;
      expect(await envio).toEqual({ erro: 'conversa', mensagem: MSG_PORTAL_MENSAGENS.erros.pausadaNoEnvio });
    } finally {
      if (!fechada) await outra.query('rollback').catch(() => undefined);
      outra.release();
    }
    expect(await mensagensDe(T, c.p)).toEqual([]);
  });

  it('envio da nutricionista em curso (enviarComoNutri parado depois do INSERT, com as travas) não segura o render do paciente; o envio do paciente espera', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    await enviarComoNutri(T.ctx, c.p, { texto: 'Primeira' }, app.db);
    let soltar!: () => void;
    let parou!: () => void;
    const parado = new Promise<void>((ok) => (parou = ok));
    const envioNutri = enviarComoNutri(T.ctx, c.p, { texto: 'Segunda' }, app.db, {
      aposGravar: () => {
        parou();
        return new Promise<void>((ok) => (soltar = ok));
      },
    });
    await parado;
    try {
      // o render do paciente (auditRead + marcarLida, com o FOR KEY SHARE da FK na conversa) passa sem esperar
      const tela = await Promise.race([minhaConversa(c.P, {}, app.db), new Promise<'preso'>((ok) => setTimeout(() => ok('preso'), 3000))]);
      expect(tela).not.toBe('preso');
      expect((tela as Awaited<ReturnType<typeof minhaConversa>>).mensagens.map((m) => m.texto)).toEqual(['Primeira']);
      // o envio do paciente (paciente FOR UPDATE) espera o FOR SHARE do envio da nutricionista
      const envioPaciente = enviarComoPaciente(c.P, { texto: 'Resposta' }, app.db);
      const r = await Promise.race([envioPaciente, new Promise<'preso'>((ok) => setTimeout(() => ok('preso'), 300))]);
      expect(r).toBe('preso');
      soltar();
      expect(await envioNutri).toEqual({ id: expect.any(String) });
      expect(await envioPaciente).toMatchObject({ textoFixo: null });
    } finally {
      soltar?.();
    }
    expect((await mensagensDe(T, c.p)).map((m) => m.texto)).toEqual(['Primeira', 'Segunda', 'Resposta']);
  });

  it('M2: quem segura o paciente FOR SHARE (como o envio da nutricionista) faz o envio do paciente esperar', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const outra = await app.pool.connect();
    let fechada = false;
    try {
      await outra.query('begin');
      await outra.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [T.tenantId, T.nutriId]);
      await outra.query('select 1 from patients where id = $1 for share', [c.p]);
      const pid = (await outra.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
      const envio = enviarComoPaciente(c.P, { texto: 'Oi' }, app.db).then(
        (x) => x,
        (e: unknown) => e,
      );
      await esperarBloqueio(owner.pool, pid);
      expect(await mensagensDe(T, c.p)).toEqual([]);
      await outra.query('commit');
      fechada = true;
      expect(await envio).toMatchObject({ textoFixo: null });
    } finally {
      if (!fechada) await outra.query('rollback').catch(() => undefined);
      outra.release();
    }
    expect(await mensagensDe(T, c.p)).toHaveLength(1);
  });
  it('em paralelo, sem trava manual: envios dos dois lados e renders do paciente sem 40P01', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const r = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        i % 3 === 0 ? enviarComoNutri(T.ctx, c.p, { texto: `n${i}` }, app.db) : i % 3 === 1 ? enviarComoPaciente(c.P, { texto: `p${i}` }, app.db) : minhaConversa(c.P, {}, app.db),
      ),
    );
    expect(r.filter((x) => x.status === 'rejected')).toEqual([]);
    expect(await mensagensDe(T, c.p)).toHaveLength(8);
  });
});

/**
 * Plano 25, T9 (US-447; RN-460, RN-461; CH-D13): a dúvida da IA Nutri respondida pela conversa. A mensagem e a resolução da
 * dúvida na mesma transação, com as travas na ordem global (paciente FOR SHARE → conversa FOR NO KEY UPDATE →
 * ia_nutri_mensagens FOR UPDATE); quem perde a corrida recebe `ja_tratada` sem gravar nada.
 */
describe('Plano 25 — responderDuvidaPelaConversa (T9; US-447, RN-460)', () => {
  const PERGUNTA = 'Posso trocar o arroz do almoço por batata-doce?';
  const encaminhada = (o: Partial<typeof iaNutriMensagens.$inferInsert> = {}) => ({ status: 'respondida', texto: PERGUNTA, encaminhadaEm: new Date(), ...o });
  const duvidaDe = async (T: TenantDeTeste, id: string) =>
    (await naSessao(app.db, T.ctx, sql`select resolucao, resolvida_por, resolvida_em is not null as resolvida, aberta_pela_nutri_em is not null as aberta from ia_nutri_mensagens where id = ${id}`))[0];
  const tiposDeAviso = async (T: TenantDeTeste, p: string) =>
    (await naSessao(app.db, T.ctx, sql`select canal, tipo from notifications where patient_id = ${p} order by tipo, canal`)).map((r) => `${r.canal}:${r.tipo}`);
  /** O aviso da mensagem (push e e-mail agrupados, RN-456) — nunca o `duvida_vista`. */
  const AVISO_DE_MENSAGEM = ['email:chat_mensagem', 'push:chat_mensagem'];
  const respostasDe = async (T: TenantDeTeste, p: string) =>
    (await naSessao(app.db, T.ctx, sql`select m.texto, m.autor_user_id, (m.duvida_em = d.created_at) as mesma_data from chat_mensagens m left join ia_nutri_mensagens d on d.patient_id = m.patient_id and d.autor = 'paciente' where m.patient_id = ${p} and m.duvida_em is not null`)) as {
      texto: string;
      autor_user_id: string;
      mesma_data: boolean | null;
    }[];

  it('grava a mensagem com duvida_em = created_at da dúvida (sem copiar o texto da dúvida) e resolve a dúvida em nome da usuária: sai da fila e do contador; push de mensagem, nenhum duvida_vista', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada());
    expect(await contadorDeDuvidas(T.ctx, app.db)).toBe(1);
    const r = await responderDuvidaPelaConversa(T.ctx, d, { texto: 'Pode, Ana: 150 g de batata-doce no lugar do arroz.', patientId: c.p }, app.db);
    expect(r).toEqual({ id: expect.any(String), risco: false });
    const [m] = await respostasDe(T, c.p);
    expect(m).toEqual({ texto: 'Pode, Ana: 150 g de batata-doce no lugar do arroz.', autor_user_id: T.nutriId, mesma_data: true });
    expect(m.texto).not.toContain(PERGUNTA); // CH-D13
    expect(await duvidaDe(T, d)).toEqual({ resolucao: 'respondida', resolvida_por: T.nutriId, resolvida: true, aberta: true });
    expect(await filaDeDuvidas(T.ctx, app.db)).toEqual([]);
    expect(await contadorDeDuvidas(T.ctx, app.db)).toBe(0);
    expect(await tiposDeAviso(T, c.p)).toEqual(AVISO_DE_MENSAGEM);
  });

  it('a mensagem e a resolução na mesma transação: uma falha depois de gravar desfaz as duas (e o aviso)', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada());
    const falha = await responderDuvidaPelaConversa(T.ctx, d, { texto: 'Oi', patientId: c.p }, app.db, {
      aposGravar: () => {
        throw new Error('caiu');
      },
    }).then(
      () => null,
      (e: Error) => e.message,
    );
    expect(falha).toBe('caiu');
    expect(await respostasDe(T, c.p)).toEqual([]);
    expect(await duvidaDe(T, d)).toEqual({ resolucao: null, resolvida_por: null, resolvida: false, aberta: false });
    expect(await tiposDeAviso(T, c.p)).toEqual([]);
  });

  it('dúvida já marcada como vista → `ja_tratada`, nada gravado (nem mensagem, nem aviso)', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada());
    expect(await marcarComoVista(T.ctx, d, { db: app.db })).toBe(true);
    const avisos = await tiposDeAviso(T, c.p);
    expect(await responderDuvidaPelaConversa(T.ctx, d, { texto: 'Oi', patientId: c.p }, app.db)).toBe('ja_tratada');
    expect(await respostasDe(T, c.p)).toEqual([]);
    expect(await mensagensDe(T, c.p)).toEqual([]);
    expect(await tiposDeAviso(T, c.p)).toEqual(avisos);
    expect(await duvidaDe(T, d)).toMatchObject({ resolucao: 'vista' });
  });

  it('conversa não liberada, pausada ou titular arquivado → `nao_liberada`, nada gravado e a dúvida continua aberta', async () => {
    const T = await consultorio();
    for (const preparo of ['nao_liberada', 'pausada', 'arquivado'] as const) {
      const c = await pacienteDoChat(app.db, T, { liberar: preparo !== 'nao_liberada' });
      if (preparo === 'pausada') await pausarConversa(T.ctx, c.p, app.db);
      if (preparo === 'arquivado') await owner.pool.query("update patients set status = 'arquivado' where id = $1", [c.p]);
      const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada());
      expect(await responderDuvidaPelaConversa(T.ctx, d, { texto: 'Oi', patientId: c.p }, app.db), preparo).toBe('nao_liberada');
      expect(await mensagensDe(T, c.p), preparo).toEqual([]);
      expect(await duvidaDe(T, d), preparo).toMatchObject({ resolucao: null, resolvida: false });
    }
  });

  it('RN-460: com o selo de quem desativou (risco_revogado ou aviso_minimo), inexistente, id inválido, de outro consultório ou de outro paciente → `indisponivel`, nada gravado', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const revogada = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada({ risco: 'transtorno_alimentar', revogadaEm: new Date() }));
    const minima = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada({ risco: 'modelo', revogadaEm: new Date(), texto: null }));
    const outroT = await consultorio();
    const deFora = await mensagemNoBanco(app.db, outroT.tenantId, (await pacienteDoChat(app.db, outroT)).p, encaminhada());
    const outro = await pacienteDoChat(app.db, T);
    const doOutro = await mensagemNoBanco(app.db, T.tenantId, outro.p, encaminhada());
    for (const id of [revogada, minima, deFora, '00000000-0000-4000-8000-000000000000', 'abc']) {
      expect(await responderDuvidaPelaConversa(T.ctx, id, { texto: 'Oi', patientId: c.p }, app.db), id).toBe('indisponivel');
    }
    // a dúvida de outro paciente, respondida pela conversa da Ana (`patientId` da tela): nunca vai para a conversa errada
    expect(await responderDuvidaPelaConversa(T.ctx, doOutro, { texto: 'Oi', patientId: c.p }, app.db)).toBe('indisponivel');
    expect(await mensagensDe(T, c.p)).toEqual([]);
    expect(await mensagensDe(T, outro.p)).toEqual([]);
    expect(await duvidaDe(T, doOutro)).toMatchObject({ resolucao: null });
    expect(await duvidaDe(T, revogada)).toMatchObject({ resolucao: null });
  });

  it('texto vazio ou longo e consultório sem carimbo → o erro do envio, nada gravado; sessão que não é nutri → Error antes da transação', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada());
    const E = MSG_MENSAGENS.erros;
    expect(await responderDuvidaPelaConversa(T.ctx, d, { texto: '  ', patientId: c.p }, app.db)).toEqual({ erro: 'vazio', mensagem: E.semConteudo });
    expect(await responderDuvidaPelaConversa(T.ctx, d, { texto: 'a'.repeat(2001), patientId: c.p }, app.db)).toEqual({ erro: 'longo', mensagem: E.textoLongo });
    await owner.pool.query('update tenants set crn = null where id = $1', [T.tenantId]);
    expect(await responderDuvidaPelaConversa(T.ctx, d, { texto: 'Oi', patientId: c.p }, app.db)).toEqual({ erro: 'carimbo', mensagem: E.semCarimbo });
    expect(await mensagensDe(T, c.p)).toEqual([]);
    expect(await duvidaDe(T, d)).toMatchObject({ resolucao: null });
    const s = semTransacao();
    for (const ctx of [c.P, { tenantId: T.tenantId, role: 'worker' } as TenantContext]) {
      await expect(responderDuvidaPelaConversa(ctx, d, { texto: 'Oi', patientId: c.p }, s.db)).rejects.toThrow('mensagens: só a sessão nutri');
    }
    expect(s.transaction).not.toHaveBeenCalled();
  });

  it('corrida com "Marcar como vista" em outra conexão: a resposta segura a dúvida (FOR UPDATE), a outra espera e recebe false; nada duplicado, sem 40P01', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada());
    let vista: Promise<boolean | unknown> | undefined;
    const r = await responderDuvidaPelaConversa(T.ctx, d, { texto: 'Pode trocar, sim.', patientId: c.p }, app.db, {
      aposTravar: async (tx) => {
        const pid = Number((await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)).rows[0].pid);
        vista = marcarComoVista(T.ctx, d, { db: app.db }).then(
          (x) => x,
          (e: unknown) => e,
        );
        // a outra conexão fica presa na trava da dúvida (ou, sem a trava, já terminou)
        await Promise.race([esperarBloqueio(owner.pool, pid), vista]);
      },
    });
    expect(r).toEqual({ id: expect.any(String), risco: false });
    expect(await vista).toBe(false);
    expect(await duvidaDe(T, d)).toEqual({ resolucao: 'respondida', resolvida_por: T.nutriId, resolvida: true, aberta: true });
    expect(await respostasDe(T, c.p)).toHaveLength(1);
    expect(await tiposDeAviso(T, c.p)).toEqual(AVISO_DE_MENSAGEM);
  });

  it('corrida ao contrário: "Marcar como vista" segura a dúvida sem commit; a resposta espera a trava e recebe `ja_tratada` sem gravar nada, sem 40P01', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada());
    const outra = await app.pool.connect();
    let fechada = false;
    try {
      // como marcarComoVista: o paciente FOR SHARE, depois o UPDATE da dúvida, ainda sem commit
      await outra.query('begin');
      await outra.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'nutri', true), set_config('app.user_id', $2, true)`, [T.tenantId, T.nutriId]);
      await outra.query('select 1 from patients where id = $1 for share', [c.p]);
      await outra.query("update ia_nutri_mensagens set aberta_pela_nutri_em = now(), resolvida_em = now(), resolvida_por = $2, resolucao = 'vista', updated_at = now() where id = $1", [d, T.nutriId]);
      const pid = (await outra.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
      const resposta = responderDuvidaPelaConversa(T.ctx, d, { texto: 'Oi', patientId: c.p }, app.db).then(
        (x) => x,
        (e: unknown) => e,
      );
      await esperarBloqueio(owner.pool, pid);
      await outra.query('commit');
      fechada = true;
      expect(await resposta).toBe('ja_tratada');
    } finally {
      if (!fechada) await outra.query('rollback').catch(() => undefined);
      outra.release();
    }
    expect(await mensagensDe(T, c.p)).toEqual([]);
    expect(await tiposDeAviso(T, c.p)).toEqual([]);
    expect(await duvidaDe(T, d)).toMatchObject({ resolucao: 'vista' });
  });

  it('rodada da T9 (revisor-rls, M1): sem o paciente da tela (`patientId` obrigatório) → `indisponivel`, nada gravado', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada());
    for (const i of [{ texto: 'Oi' }, { texto: 'Oi', patientId: '' }, { texto: 'Oi', patientId: 'abc' }]) {
      expect(await responderDuvidaPelaConversa(T.ctx, d, i as { texto: string; patientId: string }, app.db), JSON.stringify(i)).toBe('indisponivel');
    }
    expect(await mensagensDe(T, c.p)).toEqual([]);
    expect(await duvidaDe(T, d)).toMatchObject({ resolucao: null, resolvida: false });
  });

  it('rodada da T9 (revisão CFN, DP-18): com o selo `risco`, a resposta é gravada (duvida_em, aviso de mensagem) mas a dúvida NÃO sai da fila — continua no contador, "Aguardando a nutricionista" na exportação e aberta no app; só "Marcar como vista" a fecha', async () => {
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada({ risco: 'transtorno_alimentar' }));
    const r = await responderDuvidaPelaConversa(T.ctx, d, { texto: 'Ana, vou te ligar agora. Atenda, por favor.', patientId: c.p }, app.db);
    expect(r).toEqual({ id: expect.any(String), risco: true });
    expect(await respostasDe(T, c.p)).toEqual([{ texto: 'Ana, vou te ligar agora. Atenda, por favor.', autor_user_id: T.nutriId, mesma_data: true }]);
    expect(await tiposDeAviso(T, c.p)).toEqual(AVISO_DE_MENSAGEM);
    // sem resolução; re-revisão RLS da rodada da T9 (M1): `aberta_pela_nutri_em` não muda — o alerta de risco, o alerta ao
    // admin e a guarda D22 leem esse marcador, e a faixa nem mostra a pergunta (pela tela, abrirDuvida já o grava antes)
    expect(await duvidaDe(T, d)).toEqual({ resolucao: null, resolvida_por: null, resolvida: false, aberta: false });
    // e o alerta de risco à nutricionista (D10, risco-job) continua saindo: a resposta pela conversa não o silencia
    expect(await avisarRiscoIaNutri({ tenantId: T.tenantId }, { db: app.db, appUrl: 'https://app.teste/' })).toBe('enviado');
    // fila e contador
    expect((await filaDeDuvidas(T.ctx, app.db)).map((x) => [x.id, x.selo])).toEqual([[d, 'risco']]);
    expect(await contadorDeDuvidas(T.ctx, app.db)).toBe(1);
    // exportação, nos dois escopos
    for (const escopo of ['titular', 'equipe'] as const) {
      const e = await withTenant(T.ctx, (tx) => iaNutriParaExportacao(tx, c.p, escopo), app.db);
      expect(e.mensagens.find((m) => m.situacaoDaDuvida)?.situacaoDaDuvida, escopo).toBe('Aguardando a nutricionista');
    }
    // no app: a dúvida continua aberta (nunca "respondeu em Mensagens")
    expect((await conversaDoPaciente(c.P, app.db)).find((m) => m.id === d)?.duvida).toBe('aberta');
    // continua respondível; "Marcar como vista" depois do contato fecha
    expect(await responderDuvidaPelaConversa(T.ctx, d, { texto: 'Conversamos por telefone.', patientId: c.p }, app.db)).toEqual({ id: expect.any(String), risco: true });
    expect(await respostasDe(T, c.p)).toHaveLength(2);
    expect(await marcarComoVista(T.ctx, d, { db: app.db })).toBe(true);
    expect(await duvidaDe(T, d)).toMatchObject({ resolucao: 'vista', resolvida_por: T.nutriId });
    expect(await contadorDeDuvidas(T.ctx, app.db)).toBe(0);
  });

  it('o gatilho ia_nutri_mensagens_regras não mudou: só a 0116 o define, e a equipe continua sem resolver em nome de outra usuária (42501)', async () => {
    const definem = readdirSync('drizzle').filter((f) => f.endsWith('.sql') && readFileSync(path.join('drizzle', f), 'utf8').includes('app_ia_nutri_mensagens_regras'));
    expect(definem).toEqual(['0116_rls_ia_nutri.sql']);
    const T = await consultorio();
    const c = await pacienteDoChat(app.db, T);
    const d = await mensagemNoBanco(app.db, T.tenantId, c.p, encaminhada());
    const outraUsuaria = (await novoTenant(app.db)).nutriId;
    const e = await naSessao(app.db, T.ctx, sql`update ia_nutri_mensagens set resolvida_em = now(), resolvida_por = ${outraUsuaria}, resolucao = 'respondida' where id = ${d}`).then(
      () => null,
      (x: { code?: string; cause?: { code?: string } }) => x.cause?.code ?? x.code,
    );
    expect(e).toBe('42501');
  });
});
