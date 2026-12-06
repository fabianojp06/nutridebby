import { readFileSync } from 'node:fs';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { bloqueadoVencido, consultorioDoChat, esperarBloqueio, etiquetaDoConsultorio, etiquetar, naSessao, pacienteDoChat, pacientesComContaEmMassa, CARIMBO } from '../../../test/mensagens';
import { novoPaciente, type TenantDeTeste } from '../../../test/pacientes';
import { closeDb, type Db } from '@/db/client';
import type { TenantContext } from '@/db/tenant';
import { stopBoss } from '@/jobs/boss';
import { caixaDeMensagens } from './caixa';
import { MSG_RECADOS } from './constantes';
import { minhaConversa } from './conversa';
import { enviarComoNutri, enviarComoPaciente } from './envio';
import { alcanceDoRecado, enviarRecado, listarRecados, validarRecado } from './recados';

/**
 * Plano 25, T10 (US-448; RN-462, RN-463, RN-456, RN-453; CH-D16, CH-D17, CH-D18, CH-D42): recados a vários pacientes. Trava
 * `recados-tenant` → teto de 10 por dia no fuso → alcance recalculado → teto de 500 → pacientes FOR SHARE em ordem de id →
 * recado → conversas que faltam (sem liberação) → cópias em lote → push `recado` em lote (sem e-mail).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss(); // o envio dispara o motor de avisos
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const E = MSG_RECADOS.erros;
const consultorio = () => consultorioDoChat(app.db, owner.pool);
const semTransacao = () => {
  const transaction = vi.fn(() => {
    throw new Error('abriu transação');
  });
  return { db: { transaction } as unknown as Db, transaction };
};
const copias = async (T: TenantDeTeste, recadoId: string) =>
  (await naSessao(app.db, T.ctx, sql`select patient_id, autor, autor_user_id, autor_nome, autor_crn, texto from chat_mensagens where recado_id = ${recadoId} order by patient_id`)) as {
    patient_id: string;
    autor: string;
    autor_user_id: string;
    autor_nome: string;
    autor_crn: string;
    texto: string;
  }[];
const avisos = async (T: TenantDeTeste) =>
  (await naSessao(app.db, T.ctx, sql`select patient_id, canal, tipo from notifications where tipo in ('recado', 'chat_mensagem') order by patient_id, canal`)) as { patient_id: string; canal: string; tipo: string }[];
const recadosDe = async (T: TenantDeTeste) =>
  (await naSessao(app.db, T.ctx, sql`select texto, filtro, filtro_rotulo, destinatarios, criado_por, autor_nome, autor_crn from recados order by criado_em`)) as Record<string, unknown>[];

/**
 * O cenário do alcance: Ana e Bia com conta e a etiqueta "Gestantes"/"Retorno"; Caio com conta e sem etiqueta; Davi SEM
 * conta, com "Gestantes"; Eva arquivada, Fábio bloqueado e Gil anonimizado, os três com conta e "Gestantes".
 */
async function cenario() {
  const T = await consultorio();
  const ana = await pacienteDoChat(app.db, T, { liberar: false, nome: 'Ana Souza' });
  const bia = await pacienteDoChat(app.db, T, { liberar: false, nome: 'Bia Lima' });
  const caio = await pacienteDoChat(app.db, T, { liberar: false, nome: 'Caio Reis' });
  const davi = (await novoPaciente(app.db, T.ctx, { nome: 'Davi Sem App' })).id;
  const eva = await pacienteDoChat(app.db, T, { liberar: false, nome: 'Eva Arquivada' });
  const fabio = await pacienteDoChat(app.db, T, { liberar: false, nome: 'Fábio Bloqueado' });
  const gil = await pacienteDoChat(app.db, T, { liberar: false, nome: 'Gil Anonimizado' });
  await owner.pool.query("update patients set status = 'arquivado' where id = $1", [eva.p]);
  await bloqueadoVencido(owner.pool, fabio.p);
  await bloqueadoVencido(owner.pool, gil.p);
  await owner.pool.query('update patients set anonimizado_em = now() where id = $1', [gil.p]);
  const gestantes = await etiquetaDoConsultorio(app.db, T, 'Gestantes');
  const retorno = await etiquetaDoConsultorio(app.db, T, 'Retorno trimestral');
  await etiquetar(app.db, T, gestantes, [ana.p, davi, eva.p, fabio.p, gil.p]);
  await etiquetar(app.db, T, retorno, [ana.p, bia.p]);
  return { T, ana, bia, caio, davi, eva, fabio, gil, gestantes, retorno };
}

describe('Plano 25, T10 — validarRecado (RN-462)', () => {
  it('rodada da T9 (SUS-109 e CRLF): o surrogate sem par sai; a quebra de linha do formulário (\\r\\n) conta como uma', () => {
    expect(validarRecado({ texto: 'Fechado\ud800 na sexta\udc00.', filtro: { tipo: 'todos' } })).toEqual({ texto: 'Fechado na sexta.', filtro: { tipo: 'todos' } });
    expect(validarRecado({ texto: '\ud800\u0000', filtro: { tipo: 'todos' } })).toEqual({ erro: 'vazio', mensagem: E.vazio });
    // o navegador conta a quebra como 1 no maxLength e manda \r\n: 999 + quebra = 1.000 no campo
    const mil = `${'a'.repeat(499)}\r\n${'b'.repeat(500)}`;
    expect(validarRecado({ texto: mil, filtro: { tipo: 'todos' } })).toEqual({ texto: `${'a'.repeat(499)}\n${'b'.repeat(500)}`, filtro: { tipo: 'todos' } });
  });
  it('texto sem espaços nas pontas e sem NUL, de 1 a 1.000 caracteres (pontos de código); etiquetas de 1 a 10, sem repetidas', () => {
    expect(validarRecado({ texto: '  Fechado na sexta.\u0000 ', filtro: { tipo: 'todos' } })).toEqual({ texto: 'Fechado na sexta.', filtro: { tipo: 'todos' } });
    expect(validarRecado({ texto: '   ', filtro: { tipo: 'todos' } })).toEqual({ erro: 'vazio', mensagem: E.vazio });
    expect(validarRecado({ texto: 'a'.repeat(1001), filtro: { tipo: 'todos' } })).toEqual({ erro: 'longo', mensagem: E.longo });
    expect(validarRecado({ texto: '😀'.repeat(1000), filtro: { tipo: 'todos' } })).toMatchObject({ filtro: { tipo: 'todos' } });
    expect(validarRecado({ texto: 'Oi', filtro: { tipo: 'etiquetas', ids: [] } })).toEqual({ erro: 'sem_etiqueta', mensagem: E.semEtiqueta });
    const onze = Array.from({ length: 11 }, (_, i) => `00000000-0000-4000-8000-0000000000${String(i).padStart(2, '0')}`);
    expect(validarRecado({ texto: 'Oi', filtro: { tipo: 'etiquetas', ids: onze } })).toEqual({ erro: 'etiquetas_demais', mensagem: E.etiquetasDemais });
    expect(validarRecado({ texto: 'Oi', filtro: { tipo: 'etiquetas', ids: [onze[0], onze[0], 'abc'] } })).toEqual({ texto: 'Oi', filtro: { tipo: 'etiquetas', ids: [onze[0]] } });
    expect(validarRecado({ texto: 'Oi', filtro: { tipo: 'local', id: onze[0] } as never })).toEqual({ erro: 'sem_etiqueta', mensagem: E.semEtiqueta });
  });
});

describe('Plano 25, T10 — alcanceDoRecado (RN-462)', () => {
  it('"todos": ativos, não anonimizados, com conta; sem conta contado à parte; etiquetas: "qualquer" delas; nada de arquivado, bloqueado ou anonimizado', async () => {
    const { T, gestantes, retorno } = await cenario();
    expect(await alcanceDoRecado(T.ctx, { tipo: 'todos' }, app.db)).toEqual({ comApp: 3, semApp: 1 });
    expect(await alcanceDoRecado(T.ctx, { tipo: 'etiquetas', ids: [gestantes] }, app.db)).toEqual({ comApp: 1, semApp: 1 });
    expect(await alcanceDoRecado(T.ctx, { tipo: 'etiquetas', ids: [retorno] }, app.db)).toEqual({ comApp: 2, semApp: 0 });
    expect(await alcanceDoRecado(T.ctx, { tipo: 'etiquetas', ids: [gestantes, retorno] }, app.db)).toEqual({ comApp: 2, semApp: 1 });
  });

  it('etiqueta de outro consultório no filtro: nenhum paciente de fora entra no alcance', async () => {
    const { T, retorno } = await cenario();
    const outro = await cenario();
    expect(await alcanceDoRecado(T.ctx, { tipo: 'etiquetas', ids: [outro.gestantes] }, app.db)).toEqual({ comApp: 0, semApp: 0 });
    expect(await alcanceDoRecado(T.ctx, { tipo: 'etiquetas', ids: [retorno, outro.retorno] }, app.db)).toEqual({ comApp: 2, semApp: 0 });
  });

  it('só a sessão nutri (Error antes da transação); não grava audit_log (só contagem, RN-453)', async () => {
    const { T, ana } = await cenario();
    const s = semTransacao();
    for (const ctx of [ana.P, { tenantId: T.tenantId, role: 'worker' } as TenantContext]) await expect(alcanceDoRecado(ctx, { tipo: 'todos' }, s.db)).rejects.toThrow('mensagens: só a sessão nutri');
    expect(s.transaction).not.toHaveBeenCalled();
    const antes = (await naSessao(app.db, T.ctx, sql`select count(*)::int as n from audit_log`))[0].n;
    await alcanceDoRecado(T.ctx, { tipo: 'todos' }, app.db);
    expect((await naSessao(app.db, T.ctx, sql`select count(*)::int as n from audit_log`))[0].n).toBe(antes);
  });
});

describe('Plano 25, T10 — enviarRecado (US-448, RN-462)', () => {
  it('"todos": o recado com o rótulo, o filtro e o número; uma cópia carimbada na conversa de cada um (criada sem liberação); push `recado` sem e-mail, só a quem tem conta', async () => {
    const { T, ana, bia, caio } = await cenario();
    const r = await enviarRecado(T.ctx, { texto: ' O consultório fecha na sexta, dia 20. ', filtro: { tipo: 'todos' } }, app.db);
    expect(r).toEqual({ id: expect.any(String), destinatarios: 3 });
    const { id } = r as { id: string };
    expect(await recadosDe(T)).toEqual([
      { texto: 'O consultório fecha na sexta, dia 20.', filtro: { tipo: 'todos' }, filtro_rotulo: null, destinatarios: 3, criado_por: T.nutriId, autor_nome: CARIMBO.nome, autor_crn: CARIMBO.crn },
    ]);
    const quem = [ana.p, bia.p, caio.p].sort();
    expect(await copias(T, id)).toEqual(
      quem.map((p) => ({ patient_id: p, autor: 'nutri', autor_user_id: T.nutriId, autor_nome: CARIMBO.nome, autor_crn: CARIMBO.crn, texto: 'O consultório fecha na sexta, dia 20.' })),
    );
    // as conversas nasceram sem liberação (CH-D17)
    const conversas = await naSessao(app.db, T.ctx, sql`select patient_id, liberada_em from chat_conversas order by patient_id`);
    expect(conversas).toEqual(quem.map((p) => ({ patient_id: p, liberada_em: null })));
    // push `recado` a cada um, nenhum e-mail (CH-D16)
    expect(await avisos(T)).toEqual(quem.map((p) => ({ patient_id: p, canal: 'push', tipo: 'recado' })));
  });

  it('etiquetas: o rótulo "Etiquetas: …" pelos nomes em ordem, o filtro com os ids; etiqueta de outro consultório fica de fora; só ela → "Escolha pelo menos uma etiqueta."', async () => {
    const { T, ana, bia, gestantes, retorno } = await cenario();
    const outro = await cenario();
    const r = await enviarRecado(T.ctx, { texto: 'Retornos em dezembro.', filtro: { tipo: 'etiquetas', ids: [retorno, gestantes, outro.retorno] } }, app.db);
    expect(r).toMatchObject({ destinatarios: 2 });
    expect((await copias(T, (r as { id: string }).id)).map((c) => c.patient_id)).toEqual([ana.p, bia.p].sort());
    const [rec] = await recadosDe(T);
    expect(rec.filtro_rotulo).toBe(MSG_RECADOS.paraEtiquetas('Gestantes, Retorno trimestral'));
    expect(rec.filtro).toEqual({ tipo: 'etiquetas', ids: [gestantes, retorno].sort() });
    expect(await enviarRecado(T.ctx, { texto: 'Oi', filtro: { tipo: 'etiquetas', ids: [outro.gestantes] } }, app.db)).toEqual({ erro: 'sem_etiqueta', mensagem: E.semEtiqueta });
    expect(await recadosDe(T)).toHaveLength(1);
  });

  it('recalcula o alcance no envio: quem foi arquivado depois da revisão fica de fora, e o número devolvido é o real', async () => {
    const { T, bia } = await cenario();
    expect(await alcanceDoRecado(T.ctx, { tipo: 'todos' }, app.db)).toEqual({ comApp: 3, semApp: 1 });
    await owner.pool.query("update patients set status = 'arquivado' where id = $1", [bia.p]);
    expect(await enviarRecado(T.ctx, { texto: 'Oi', filtro: { tipo: 'todos' } }, app.db)).toMatchObject({ destinatarios: 2 });
  });

  it('ninguém no filtro → "Nenhum paciente recebe este recado com esse filtro.", nada gravado', async () => {
    const { T, gestantes } = await cenario();
    await owner.pool.query('update patients set user_id = null where tenant_id = $1', [T.tenantId]);
    expect(await enviarRecado(T.ctx, { texto: 'Oi', filtro: { tipo: 'todos' } }, app.db)).toEqual({ erro: 'ninguem', mensagem: E.ninguem });
    expect(await enviarRecado(T.ctx, { texto: 'Oi', filtro: { tipo: 'etiquetas', ids: [gestantes] } }, app.db)).toEqual({ erro: 'ninguem', mensagem: E.ninguem });
    expect(await recadosDe(T)).toEqual([]);
  });

  it('mais de 500 destinatários → "Este recado passa de 500 pacientes. Use etiquetas para dividir.", nada gravado; 500 passa', async () => {
    const T = await consultorio();
    const tag = await etiquetaDoConsultorio(app.db, T, 'Quinhentos');
    await pacientesComContaEmMassa(owner.pool, T, 500, { tagId: tag });
    await pacientesComContaEmMassa(owner.pool, T, 1);
    expect(await enviarRecado(T.ctx, { texto: 'Oi', filtro: { tipo: 'todos' } }, app.db)).toEqual({ erro: 'destinatarios_demais', mensagem: E.destinatariosDemais });
    expect(await recadosDe(T)).toEqual([]);
    expect(await naSessao(app.db, T.ctx, sql`select count(*)::int as n from chat_conversas`)).toEqual([{ n: 0 }]);
    expect(await enviarRecado(T.ctx, { texto: 'Oi', filtro: { tipo: 'etiquetas', ids: [tag] } }, app.db)).toMatchObject({ destinatarios: 500 });
  }, 60_000);

  it('10 por dia no fuso do consultório: o 11º → "Você chegou ao limite de 10 recados por dia. Tente de novo amanhã."; os de ontem (até 23:59 em São Paulo) não contam', async () => {
    const T = await consultorio();
    await pacienteDoChat(app.db, T, { liberar: false });
    const inicioDeHoje = `(date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')`;
    const gravar = (quando: string, n: number) =>
      owner.pool.query(
        `insert into recados (tenant_id, texto, filtro, filtro_rotulo, destinatarios, autor_nome, autor_crn, criado_por, criado_em)
         select $1, 'antigo', '{"tipo":"todos"}', 'Todos os pacientes com app', 1, 'x', 'x', $2, ${quando} from generate_series(1, $3::int)`,
        [T.tenantId, T.nutriId, n],
      );
    await gravar(`${inicioDeHoje} - interval '1 minute'`, 10);
    await gravar(inicioDeHoje, 9);
    expect(await enviarRecado(T.ctx, { texto: 'O 10º de hoje', filtro: { tipo: 'todos' } }, app.db)).toMatchObject({ destinatarios: 1 });
    expect(await enviarRecado(T.ctx, { texto: 'O 11º de hoje', filtro: { tipo: 'todos' } }, app.db)).toEqual({ erro: 'limite_diario', mensagem: E.limiteDiario });
    expect((await recadosDe(T)).filter((r) => String(r.texto).startsWith('O 1'))).toHaveLength(1);
  });

  it('o teto diário sob a trava `recados-tenant`: com o 10º recado de outra sessão ainda sem commit, o envio espera e recebe o limite (sem a trava, passaria do teto)', async () => {
    const T = await consultorio();
    await pacienteDoChat(app.db, T, { liberar: false });
    const inserir = (c: { query: (q: string, v: unknown[]) => Promise<unknown> }, n: number) =>
      c.query(
        `insert into recados (tenant_id, texto, filtro, filtro_rotulo, destinatarios, autor_nome, autor_crn, criado_por)
         select $1, 'outro', '{"tipo":"todos"}', 'Todos os pacientes com app', 1, 'x', 'x', $2 from generate_series(1, $3::int)`,
        [T.tenantId, T.nutriId, n],
      );
    await inserir(owner.pool, 9);
    const outra = await owner.pool.connect();
    let fechada = false;
    try {
      await outra.query('begin');
      await outra.query(`select pg_advisory_xact_lock(hashtext('recados-tenant'), hashtext($1))`, [T.tenantId]);
      await inserir(outra, 1);
      const pid = (await outra.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
      const envio = enviarRecado(T.ctx, { texto: 'Mais um', filtro: { tipo: 'todos' } }, app.db).then(
        (x) => x,
        (e: unknown) => e,
      );
      await esperarBloqueio(owner.pool, pid);
      await outra.query('commit');
      fechada = true;
      expect(await envio).toEqual({ erro: 'limite_diario', mensagem: E.limiteDiario });
    } finally {
      if (!fechada) await outra.query('rollback').catch(() => undefined);
      outra.release();
    }
    expect(await recadosDe(T)).toHaveLength(10);
  });

  it('rodada da T10 (revisor-rls R-I1): a cópia trava a conversa (FOR NO KEY UPDATE, em ordem) — com uma mensagem individual em andamento, o recado espera, e a cópia nasce depois dela (RN-447, RN-464, CH-D72)', async () => {
    const T = await consultorio();
    const ana = await pacienteDoChat(app.db, T);
    const outra = await owner.pool.connect();
    let fechada = false;
    try {
      // como enviarComoNutri/Paciente: a conversa FOR NO KEY UPDATE e a mensagem gravada, ainda sem commit
      await outra.query('begin');
      await outra.query('select 1 from chat_conversas where tenant_id = $1 and patient_id = $2 for no key update', [T.tenantId, ana.p]);
      const pid = (await outra.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
      const envio = enviarRecado(T.ctx, { texto: 'Feriado na sexta.', filtro: { tipo: 'todos' } }, app.db).then(
        (x) => x,
        (e: unknown) => e,
      );
      // o recado fica preso na trava da conversa (ou, sem a trava, já terminou)
      await Promise.race([esperarBloqueio(owner.pool, pid).catch(() => undefined), envio]); // Minors finais: o ramo perdedor não rejeita solto
      await outra.query("insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, texto) values ($1, $2, 'paciente', $3, 'Oi')", [T.tenantId, ana.p, ana.u]);
      await outra.query('commit');
      fechada = true;
      expect(await envio).toEqual({ id: expect.any(String), destinatarios: 1 });
    } finally {
      if (!fechada) await outra.query('rollback').catch(() => undefined);
      outra.release();
    }
    const [r] = (await owner.pool.query<{ copia_depois: boolean }>(
      `select (select criada_em from chat_mensagens where patient_id = $1 and recado_id is not null) > (select criada_em from chat_mensagens where patient_id = $1 and recado_id is null) as copia_depois`,
      [ana.p],
    )).rows;
    expect(r.copia_depois).toBe(true);
  });

  it('rodada da T10 (revisor-rls R-M1, R-M2, R-M3): o teto pelo relógio depois da trava; as pendentes FOR UPDATE em ordem de id; cópias, conversas e avisos por INSERT … SELECT de unnest, com o texto num parâmetro só', () => {
    const recadosTs = readFileSync('src/modules/mensagens/recados.ts', 'utf8');
    expect(recadosTs).toMatch(/date_trunc\('day', clock_timestamp\(\) at time zone t\.fuso\)/);
    expect(recadosTs).not.toMatch(/date_trunc\('day', now\(\)/);
    expect(recadosTs).toMatch(/order by patient_id for no key update/);
    expect(recadosTs).not.toMatch(/\.insert\(chatMensagens\)\.values\(\s*ids\.map/);
    expect(recadosTs.match(/unnest\(\$\{sql\.param\(ids\)\}::uuid\[\]\)/g)).toHaveLength(2); // conversas e cópias
    expect(recadosTs).toMatch(/patient_id = any\(\$\{sql\.param\(ids\)\}::uuid\[\]\)\s*order by patient_id for no key update/);
    const avisosTs = readFileSync('src/modules/mensagens/avisos.ts', 'utf8');
    const lote = avisosTs.slice(avisosTs.indexOf('export async function avisarPacientesDoRecado'));
    expect(lote.slice(0, lote.indexOf('jaAvisados'))).toMatch(/\.orderBy\(notifications\.id\)\s*\.for\('update'\)/);
    expect(lote).toMatch(/from unnest\(\$\{sql\.param\(novos\)\}::uuid\[\]\)/);
  });

  it('texto vazio ou longo, 0 ou 11 etiquetas e sessão que não é nutri → recusados antes da transação; sem carimbo → "Para enviar, preencha seu nome e seu CRN em Configurações."', async () => {
    const { T, ana } = await cenario();
    const s = semTransacao();
    expect(await enviarRecado(T.ctx, { texto: ' ', filtro: { tipo: 'todos' } }, s.db)).toEqual({ erro: 'vazio', mensagem: E.vazio });
    expect(await enviarRecado(T.ctx, { texto: 'a'.repeat(1001), filtro: { tipo: 'todos' } }, s.db)).toEqual({ erro: 'longo', mensagem: E.longo });
    expect(await enviarRecado(T.ctx, { texto: 'Oi', filtro: { tipo: 'etiquetas', ids: [] } }, s.db)).toEqual({ erro: 'sem_etiqueta', mensagem: E.semEtiqueta });
    await expect(enviarRecado(ana.P, { texto: 'Oi', filtro: { tipo: 'todos' } }, s.db)).rejects.toThrow('mensagens: só a sessão nutri');
    expect(s.transaction).not.toHaveBeenCalled();
    await owner.pool.query('update tenants set crn = null where id = $1', [T.tenantId]);
    expect(await enviarRecado(T.ctx, { texto: 'Oi', filtro: { tipo: 'todos' } }, app.db)).toEqual({ erro: 'carimbo', mensagem: E.semCarimbo });
    expect(await recadosDe(T)).toEqual([]);
  });

  it('CH-D42: a conversa criada pelo recado não aparece na caixa; a paciente vê o recado e a conversa só para leitura (não liberada)', async () => {
    const { T, ana } = await cenario();
    await enviarRecado(T.ctx, { texto: 'Feriado na sexta.', filtro: { tipo: 'todos' } }, app.db);
    expect((await caixaDeMensagens(T.ctx, { filtro: 'todas' }, app.db)).itens).toEqual([]);
    expect((await caixaDeMensagens(T.ctx, { filtro: 'nao-lidas' }, app.db)).itens).toEqual([]);
    const c = await minhaConversa(ana.P, {}, app.db);
    expect(c.mensagens.map((m) => [m.texto, m.recado])).toEqual([['Feriado na sexta.', true]]);
    expect(c.estado.liberadaEm).toBeNull();
    expect(await enviarComoPaciente(ana.P, { texto: 'Posso responder?' }, app.db)).toMatchObject({ erro: 'conversa' });
  });

  it('a cópia a titular arquivado é recusada pelo gatilho (42501), mesmo pela sessão nutri direto no banco', async () => {
    const { T, eva } = await cenario();
    const r = (await enviarRecado(T.ctx, { texto: 'Feriado.', filtro: { tipo: 'todos' } }, app.db)) as { id: string };
    const e = await naSessao(app.db, T.ctx, sql`insert into chat_conversas (tenant_id, patient_id) values (${T.tenantId}, ${eva.p}) on conflict do nothing`)
      .then(() => naSessao(app.db, T.ctx, sql`insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, autor_nome, autor_crn, texto, recado_id) values (${T.tenantId}, ${eva.p}, 'nutri', ${T.nutriId}, 'x', 'x', 'Feriado.', ${r.id})`))
      .then(
        () => null,
        (x: { code?: string; cause?: { code?: string } }) => x.cause?.code ?? x.code,
      );
    expect(e).toBe('42501');
  });

  it('recado × envios individuais e da paciente ao mesmo tempo: sem 40P01 nem erro, e cada mensagem gravada uma vez', async () => {
    const T = await consultorio();
    const ps = await Promise.all(Array.from({ length: 4 }, () => pacienteDoChat(app.db, T)));
    const r = await Promise.allSettled([
      enviarRecado(T.ctx, { texto: 'Recado 1', filtro: { tipo: 'todos' } }, app.db),
      ...ps.flatMap((c, i) => [enviarComoNutri(T.ctx, c.p, { texto: `n${i}` }, app.db), enviarComoPaciente(c.P, { texto: `p${i}` }, app.db)]),
      enviarRecado(T.ctx, { texto: 'Recado 2', filtro: { tipo: 'todos' } }, app.db),
    ]);
    expect(r.filter((x) => x.status === 'rejected')).toEqual([]);
    expect(r.map((x) => (x as PromiseFulfilledResult<unknown>).value).filter((v) => typeof v === 'object' && v && 'erro' in v)).toEqual([]);
    expect(await naSessao(app.db, T.ctx, sql`select count(*)::int as n from chat_mensagens`)).toEqual([{ n: 4 * 2 + 2 * 4 }]);
  });

  it('`recados` é só de inclusão para a equipe (UPDATE e DELETE revogados) e a paciente não lê `recados` (staff_only): só a cópia na conversa', async () => {
    const { T, ana } = await cenario();
    await enviarRecado(T.ctx, { texto: 'Feriado.', filtro: { tipo: 'todos' } }, app.db);
    const codigo = (q: ReturnType<typeof sql>) =>
      naSessao(app.db, T.ctx, q).then(
        () => null,
        (x: { code?: string; cause?: { code?: string } }) => x.cause?.code ?? x.code,
      );
    expect(await codigo(sql`update recados set texto = 'mudei'`)).toBe('42501');
    expect(await codigo(sql`delete from recados`)).toBe('42501');
    expect(await naSessao(app.db, ana.P, sql`select id from recados`)).toEqual([]);
    expect((await naSessao(app.db, ana.P, sql`select texto from chat_mensagens where recado_id is not null`)).map((x) => x.texto)).toEqual(['Feriado.']);
  });
});

describe('Plano 25, T10 — listarRecados (histórico, RN-453)', () => {
  it('os mais recentes primeiro, com data, o começo do texto, "Para" e "Lido por {l} de {n}" (a leitura da paciente conta); sem audit_log', async () => {
    const { T, ana, retorno } = await cenario();
    await enviarRecado(T.ctx, { texto: 'Primeiro recado.', filtro: { tipo: 'todos' } }, app.db);
    const longo = `Segundo recado. ${'x'.repeat(300)}`;
    await enviarRecado(T.ctx, { texto: longo, filtro: { tipo: 'etiquetas', ids: [retorno] } }, app.db);
    await minhaConversa(ana.P, {}, app.db); // a Ana abre: lê os dois
    const antes = (await naSessao(app.db, T.ctx, sql`select count(*)::int as n from audit_log`))[0].n;
    const { itens, haMais } = await listarRecados(T.ctx, {}, app.db);
    expect((await naSessao(app.db, T.ctx, sql`select count(*)::int as n from audit_log`))[0].n).toBe(antes);
    expect(haMais).toBe(false);
    expect(itens.map((i) => [i.para, i.destinatarios, i.lidos])).toEqual([
      [MSG_RECADOS.paraEtiquetas('Retorno trimestral'), 2, 1],
      [MSG_RECADOS.paraTodos, 3, 1],
    ]);
    expect(itens[0].resumo.length).toBeLessThanOrEqual(121);
    expect(itens[0].resumo.endsWith('…')).toBe(true);
    expect(itens[1].resumo).toBe('Primeiro recado.');
    expect(itens[0].criadoEm).toBeInstanceOf(Date);
  });

  it('20 por página, com "Mostrar mais" (haMais); só a sessão nutri', async () => {
    const T = await consultorio();
    await owner.pool.query(
      `insert into recados (tenant_id, texto, filtro, filtro_rotulo, destinatarios, autor_nome, autor_crn, criado_por, criado_em)
       select $1, 'r' || g, '{"tipo":"todos"}', 'Todos os pacientes com app', 1, 'x', 'x', $2, now() - g * interval '1 day' from generate_series(1, 21) g`,
      [T.tenantId, T.nutriId],
    );
    const p1 = await listarRecados(T.ctx, {}, app.db);
    expect([p1.itens.length, p1.haMais, p1.itens[0].resumo]).toEqual([20, true, 'r1']);
    const p2 = await listarRecados(T.ctx, { pagina: 2 }, app.db);
    expect([p2.itens.map((i) => i.resumo), p2.haMais]).toEqual([['r21'], false]);
    const s = semTransacao();
    await expect(listarRecados({ tenantId: T.tenantId, role: 'worker' }, {}, s.db)).rejects.toThrow('mensagens: só a sessão nutri');
  });
});
