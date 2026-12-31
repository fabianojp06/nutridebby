import { afterAll, describe, expect, inject, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { consultaDireta } from '../../../test/agenda';
import { makeDb } from '../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { pacienteComConta } from '../../../test/portal';
import { conexaoCom, envioDireto, esperarTravaDe, leiturasDo, lerEnvio, MOTIVO, NOME_MARCADOR, PERGUNTAS, RESPOSTAS_OK, SNAPSHOT } from '../../../test/questionarios';
import { closeDb } from '@/db/client';
import type { Pergunta } from '@/modules/pacientes/anamnese-tipos';
import { validarRespostas } from '@/modules/pacientes/anamnese-tipos';
import { stopBoss } from '@/jobs/boss';
import { listAccessHistory, rotuloDaAcao } from '@/modules/plataforma/audit';
import { withTenant, type TenantContext } from '@/db/tenant';
import { faixaDeHoje } from '@/modules/portal/hoje';
import { LIMITE_BYTES_RESPOSTAS, MSG_RESPOSTA } from './constantes';
import { cancelarEnvio } from './envios';
import {
  abrirParaResponder,
  contarQuestionariosDoPaciente,
  meusQuestionarios,
  questionariosAbertosDoPaciente,
  questionariosAbertosNaTransacao,
  responderQuestionario,
  suasRespostas,
} from './paciente';

/**
 * Plano 27, Tarefa 4 (US-523, RN-529, RN-530, RN-538, RN-559): o questionário no app — abertura e "Suas respostas"
 * auditadas, card/lista/contagem sem auditoria, a resposta pela sessão do paciente (validação, teto de bytes, auditoria,
 * Histórico) e as corridas (duas respostas; resposta × cancelamento).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
});

const DIA = 86_400_000;
let seq = 0;
const consulta = (T: TenantDeTeste, patientId: string, dias = 3) => consultaDireta(app.db, T.ctx, patientId, new Date(Date.now() + dias * DIA + ++seq * 2 * 3_600_000), 60);
const respostasNoBanco = async (envioId: string) => (await owner.db.execute<{ n: number }>(sql`select count(*)::int as n from audit_log where entidade = 'questionario_resposta' and entidade_id = ${envioId}`)).rows[0].n;

async function cenario() {
  const T = await novoTenant(app.db);
  const { paciente: p, userId } = await pacienteComConta(app.db, T);
  const ctx: TenantContext = { tenantId: T.tenantId, role: 'paciente', patientId: p.id, actorUserId: userId, ip: '198.51.100.9' };
  return { T, p, userId, ctx };
}

describe('leituras sem auditRead (RN-530, RN-538)', () => {
  it('card de Hoje, lista "Meus questionários" e contagem da Jornada: só id, datas e situação; expirado e cancelado fora; nenhum auditRead', async () => {
    const C = await cenario();
    const c1 = await consulta(C.T, C.p.id, 2);
    const aberto = await envioDireto(app.db, C.T, C.p.id, { appointmentId: c1 });
    const avulso = await envioDireto(app.db, C.T, C.p.id);
    const respondido = await envioDireto(app.db, C.T, C.p.id);
    expect(await responderQuestionario(C.ctx, respondido, RESPOSTAS_OK, { db: app.db })).toEqual({ ok: true });
    const cancelado = await envioDireto(app.db, C.T, C.p.id);
    await cancelarEnvio(C.T.ctx, C.p.id, cancelado, { db: app.db, appUrl: 'https://x' });
    const expirado = await envioDireto(app.db, C.T, C.p.id, { expiraEm: new Date(Date.now() + 60_000) });
    const depois = new Date(Date.now() + 2 * 60_000); // o "expirado" já venceu; os outros não
    const leiturasAntes = (await leiturasDo(owner.db, C.p.id)).length;

    const abertos = await questionariosAbertosDoPaciente(C.ctx, { db: app.db, agora: depois });
    expect(abertos.map((a) => a.id).sort()).toEqual([aberto, avulso].sort());
    for (const a of abertos) expect(Object.keys(a).sort()).toEqual(['consultaInicio', 'expiraEm', 'id']);

    const lista = await meusQuestionarios(C.ctx, { db: app.db, agora: depois });
    expect(lista.map((l) => [l.id, l.situacao])).toEqual(expect.arrayContaining([[aberto, 'enviado'], [avulso, 'enviado'], [respondido, 'respondido']]));
    expect(lista.map((l) => l.id)).not.toContain(cancelado);
    expect(lista.map((l) => l.id)).not.toContain(expirado);
    expect(lista).toHaveLength(3);
    for (const l of lista) expect(Object.keys(l).sort()).toEqual(['consultaInicio', 'expiraEm', 'id', 'respondidoEm', 'situacao']);
    expect(JSON.stringify(lista)).not.toContain(NOME_MARCADOR);
    expect(lista.at(-1)?.situacao).toBe('respondido'); // abertos primeiro

    expect(await contarQuestionariosDoPaciente(C.ctx, { db: app.db, agora: depois })).toBe(3);
    // Hoje: a mesma leitura, na transação da faixa
    const t = { fuso: 'America/Sao_Paulo', examesPacienteAtivadoEm: null } as never;
    const faixa = await faixaDeHoje(C.ctx, t, depois, '2026-11-24', app.db);
    expect(faixa.questionarios.map((q) => q.id).sort()).toEqual([aberto, avulso].sort());
    expect(await withTenant(C.ctx, (tx) => questionariosAbertosNaTransacao(tx, C.p.id, depois), app.db)).toHaveLength(2);

    // nenhuma leitura gravada por card, lista ou contagem (só a faixa, que já gravava a da mini-jornada)
    const novas = (await leiturasDo(owner.db, C.p.id)).slice(leiturasAntes);
    expect(novas.filter((l) => l.entidade === 'questionario')).toEqual([]);
  });

  it('só a sessão do paciente', async () => {
    const C = await cenario();
    await expect(meusQuestionarios(C.T.ctx, { db: app.db })).rejects.toThrow('questionarios: só a sessão do paciente');
    await expect(responderQuestionario(C.T.ctx, C.p.id, {}, { db: app.db })).rejects.toThrow('questionarios: só a sessão do paciente');
  });
});

describe('abrirParaResponder e suasRespostas (US-523, RN-530)', () => {
  it('aberto: o formulário (nome do snapshot, abertura, perguntas) e um auditRead com o id do envio e o ator', async () => {
    const C = await cenario();
    const id = await envioDireto(app.db, C.T, C.p.id);
    const a = await abrirParaResponder(C.ctx, id, { db: app.db });
    expect(a?.estado).toBe('aberto');
    if (a?.estado !== 'aberto') return;
    expect(a.formulario).toMatchObject({ nome: NOME_MARCADOR, introducao: SNAPSHOT.introducao, perguntas: PERGUNTAS, consultaInicio: null });
    expect(await leiturasDo(owner.db, C.p.id)).toEqual([{ entidade: 'questionario', entidade_id: id, ator: C.userId, ip: '198.51.100.9' }]);
  });

  it('E2-05: consultório em "só exportar" → fechado, como o suspenso (RN-527); a resposta é recusada e nada grava', async () => {
    const C = await cenario();
    const id = await envioDireto(app.db, C.T, C.p.id);
    await owner.db.execute(sql`update tenants set assinatura_estado = 'so_exportar' where id = ${C.T.tenantId}`);
    expect(await abrirParaResponder(C.ctx, id, { db: app.db })).toEqual({ estado: 'fechado' });
    expect(await responderQuestionario(C.ctx, id, RESPOSTAS_OK, { db: app.db })).toEqual({ ok: false, estado: 'fechado' });
    expect(await respostasNoBanco(id)).toBe(0);
  });

  it('respondido: abrirParaResponder só diz o estado (sem leitura); "Suas respostas" devolve e grava um auditRead com o id', async () => {
    const C = await cenario();
    const id = await envioDireto(app.db, C.T, C.p.id);
    await responderQuestionario(C.ctx, id, RESPOSTAS_OK, { db: app.db });
    expect(await abrirParaResponder(C.ctx, id, { db: app.db })).toEqual({ estado: 'respondido' });
    expect(await leiturasDo(owner.db, C.p.id)).toEqual([]);
    const r = await suasRespostas(C.ctx, id, { db: app.db });
    expect(r).toMatchObject({ nome: NOME_MARCADOR, respostas: { [MOTIVO]: 'Emagrecer com saúde' } });
    expect(await leiturasDo(owner.db, C.p.id)).toEqual([{ entidade: 'questionario', entidade_id: id, ator: C.userId, ip: '198.51.100.9' }]);
    // aberto ainda não tem "Suas respostas"
    const outro = await envioDireto(app.db, C.T, C.p.id);
    expect(await suasRespostas(C.ctx, outro, { db: app.db })).toBeNull();
  });

  it('envio de outro paciente (P2 tentando o de P1) ou id inválido → null (404), sem leitura', async () => {
    const C = await cenario();
    const id = await envioDireto(app.db, C.T, C.p.id);
    const { paciente: p2, userId: u2 } = await pacienteComConta(app.db, C.T);
    const ctx2: TenantContext = { tenantId: C.T.tenantId, role: 'paciente', patientId: p2.id, actorUserId: u2 };
    expect(await abrirParaResponder(ctx2, id, { db: app.db })).toBeNull();
    expect(await suasRespostas(ctx2, id, { db: app.db })).toBeNull();
    expect(await responderQuestionario(ctx2, id, RESPOSTAS_OK, { db: app.db })).toEqual({ ok: false, estado: 'invalido' });
    expect(await abrirParaResponder(C.ctx, 'nao-e-uuid', { db: app.db })).toBeNull();
    expect((await lerEnvio(owner.db, id)).situacao).toBe('enviado');
    expect(await leiturasDo(owner.db, p2.id)).toEqual([]);
  });
});

describe('responderQuestionario no app (RN-529)', () => {
  it('resposta válida: respondido pelo app, um criar de questionario_resposta com o ator; o Histórico mostra só "Respondeu questionário"', async () => {
    const C = await cenario();
    const id = await envioDireto(app.db, C.T, C.p.id);
    expect(await responderQuestionario(C.ctx, id, RESPOSTAS_OK, { db: app.db })).toEqual({ ok: true });
    expect(await lerEnvio(owner.db, id)).toMatchObject({ situacao: 'respondido', respondidoVia: 'app' });
    const { rows } = await owner.db.execute<{ acao: string; entidade: string; ator: string | null }>(
      sql`select acao, entidade, actor_user_id as ator from audit_log where entidade_id = ${id} and acao <> 'ler' order by criado_em`,
    );
    expect(rows).toEqual([
      { acao: 'criar', entidade: 'questionario', ator: C.T.nutriId },
      { acao: 'alterar', entidade: 'questionario', ator: C.userId },
      { acao: 'criar', entidade: 'questionario_resposta', ator: C.userId },
    ]);
    const h = await listAccessHistory(C.T.ctx, C.p.id, 1, app.db);
    expect(h.itens.filter((i) => i.entidadeId === id).map((i) => rotuloDaAcao(i))).toEqual(['Respondeu questionário', 'Enviou questionário']);
  });

  it('obrigatória em branco → erro por campo e nada grava; o que veio além das perguntas é ignorado', async () => {
    const C = await cenario();
    const id = await envioDireto(app.db, C.T, C.p.id);
    expect(await responderQuestionario(C.ctx, id, { lixo: 'x' }, { db: app.db })).toEqual({ ok: false, erros: { [MOTIVO]: 'Responda: Qual é o principal motivo da consulta?' } });
    expect(await responderQuestionario(C.ctx, id, 'não é objeto', { db: app.db })).toMatchObject({ ok: false, erros: { [MOTIVO]: expect.any(String) } });
    expect((await lerEnvio(owner.db, id)).situacao).toBe('enviado');
    expect(await respostasNoBanco(id)).toBe(0);
  });

  it('U+0000 e metade de par substituto não derrubam o UPDATE (nenhum 22P05/22P02 com trecho da resposta no log): gravam limpos', async () => {
    const C = await cenario();
    const id = await envioDireto(app.db, C.T, C.p.id);
    expect(await responderQuestionario(C.ctx, id, { [MOTIVO]: 'antes\u0000depois \uD800 fim' }, { db: app.db })).toEqual({ ok: true });
    expect((await lerEnvio(owner.db, id)).respostas?.[MOTIVO]).toBe('antesdepois � fim');
  });
});

/** Snapshot com muitas perguntas e respostas cheias de escapes, no tamanho exato pedido (`JSON.stringify` das respostas validadas). */
function respostasDoTamanho(alvo: number): { perguntas: Pergunta[]; bruto: Record<string, string> } {
  const perguntas: Pergunta[] = [];
  const bruto: Record<string, string> = {};
  // escapes: \u0001 vira 6 bytes, '"' vira 2, 'é' tem 2 bytes em UTF-8
  const cheia = '\u0001'.repeat(800) + '"'.repeat(200) + 'é'.repeat(4000);
  const tamanho = () => {
    const v = validarRespostas(perguntas, bruto);
    if (!v.ok) throw new Error('respostas inválidas no teste');
    return Buffer.byteLength(JSON.stringify(v.respostas), 'utf8');
  };
  const nova = (i: number) => {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    perguntas.push({ id, tipo: 'texto_longo', rotulo: `P${i}`, obrigatoria: false });
    return id;
  };
  // muitas chaves: 200 respostas curtas (o jsonb::text põe espaço depois de cada ':' e ',')
  for (let i = 0; i < 200; i++) bruto[nova(i)] = 'ok';
  let i = 200;
  while (tamanho() + 13_300 < alvo) bruto[nova(i++)] = cheia;
  // a última completa o tamanho exato: k × \u0001 (6 bytes) + m × 'a'
  const ultima = nova(i);
  bruto[ultima] = 'a';
  const conteudo = 1 + alvo - tamanho(); // bytes do texto da última (sem as aspas)
  const k = Math.floor(conteudo / 6);
  bruto[ultima] = '\u0001'.repeat(k) + 'a'.repeat(conteudo - 6 * k);
  if (tamanho() !== alvo) throw new Error(`tamanho ${tamanho()} ≠ ${alvo}`);
  return { perguntas, bruto };
}

describe('teto de bytes (QP-D58)', () => {
  it(`${(LIMITE_BYTES_RESPOSTAS - 1).toLocaleString('pt-BR')} bytes (escapes, multibyte e muitas chaves) gravam sem 23514; o jsonb::text fica no CHECK`, async () => {
    const C = await cenario();
    const { perguntas, bruto } = respostasDoTamanho(LIMITE_BYTES_RESPOSTAS - 1);
    const id = await envioDireto(app.db, C.T, C.p.id, { snapshot: { nome: 'Grande', perguntas } });
    expect(await responderQuestionario(C.ctx, id, bruto, { db: app.db })).toEqual({ ok: true });
    const { rows } = await owner.db.execute<{ n: number; situacao: string }>(sql`select octet_length(respostas::text)::int as n, situacao from questionario_envios where id = ${id}`);
    expect(rows[0].situacao).toBe('respondido');
    expect(rows[0].n).toBeLessThanOrEqual(2_000_000);
    expect(rows[0].n).toBeGreaterThan(LIMITE_BYTES_RESPOSTAS - 1); // o jsonb::text mede mais: o motivo da margem
  }, 60_000);

  it('acima do teto → erro antes do banco ("Respostas grandes demais…"), nada grava, nenhum 23514', async () => {
    const C = await cenario();
    const { perguntas, bruto } = respostasDoTamanho(LIMITE_BYTES_RESPOSTAS + 1);
    const id = await envioDireto(app.db, C.T, C.p.id, { snapshot: { nome: 'Grande', perguntas } });
    expect(await responderQuestionario(C.ctx, id, bruto, { db: app.db })).toEqual({ ok: false, erros: { geral: MSG_RESPOSTA.grande } });
    expect((await lerEnvio(owner.db, id)).situacao).toBe('enviado');
    expect(await respostasNoBanco(id)).toBe(0);
  }, 60_000);
});

describe('concorrência (RN-559, duas conexões)', () => {
  it('duas respostas ao mesmo envio: uma ganha; a outra recebe "não está mais aberto"', async () => {
    const C = await cenario();
    const id = await envioDireto(app.db, C.T, C.p.id);
    const primeira = await conexaoCom(app.pool, C.ctx);
    let r: unknown;
    try {
      await primeira.query('select 1 from patients where id = $1 for key share', [C.p.id]);
      await primeira.query(`update questionario_envios set situacao = 'respondido', respostas = '{"x":"primeira"}'::jsonb, respondido_via = 'app' where id = $1`, [id]);
      const segunda = responderQuestionario(C.ctx, id, RESPOSTAS_OK, { db: app.db }).then((x) => x, (e: unknown) => e);
      await esperarTravaDe(owner.pool, 'update "questionario_envios"%');
      await primeira.query('commit');
      r = await segunda;
    } finally {
      await primeira.query('rollback').catch(() => undefined);
      primeira.release();
    }
    expect(r).toEqual({ ok: false, estado: 'fechado' });
    expect((await lerEnvio(owner.db, id)).respostas).toEqual({ x: 'primeira' });
    expect(await respostasNoBanco(id)).toBe(0); // a perdedora não grava o criar de questionario_resposta
  });

  it('resposta × cancelamento pela nutricionista: o cancelamento trava primeiro; a resposta relê e recebe "não está mais aberto"', async () => {
    const C = await cenario();
    const id = await envioDireto(app.db, C.T, C.p.id);
    const equipe = await conexaoCom(app.pool, C.T.ctx);
    let r: unknown;
    try {
      // cancelarEnvio: carregarPacienteParaEscrita (FOR UPDATE) e o UPDATE para cancelado
      await equipe.query('select 1 from patients where id = $1 for update', [C.p.id]);
      await equipe.query(`update questionario_envios set situacao = 'cancelado', cancelado_em = now(), cancelado_por = $2, cancelado_motivo = 'nutri' where id = $1`, [id, C.T.nutriId]);
      const resposta = responderQuestionario(C.ctx, id, RESPOSTAS_OK, { db: app.db }).then((x) => x, (e: unknown) => e);
      await esperarTravaDe(owner.pool, '%from "patients"%for key share%');
      await equipe.query('commit');
      r = await resposta;
    } finally {
      await equipe.query('rollback').catch(() => undefined);
      equipe.release();
    }
    expect(r).toEqual({ ok: false, estado: 'fechado' });
    expect(await lerEnvio(owner.db, id)).toMatchObject({ situacao: 'cancelado', respostas: null });
  });
});
