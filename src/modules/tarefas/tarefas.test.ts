import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, inject, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { Pool, type PoolClient } from 'pg';
import { makeDb } from '../../../test/db';
import { novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import type { Db } from '@/db/client';
import * as schema from '@/db/schema';
import { withTenant, type TenantContext } from '@/db/tenant';
import { logger } from '@/lib/logger';
import { MSG_TAREFAS, POR_PAGINA } from './constantes';
import {
  abrirTarefa,
  atualizarTarefa,
  concluirTarefa,
  contarTarefasDoDia,
  criarTarefa,
  excluirTarefa,
  listarTarefas,
  reabrirTarefa,
  TarefaError,
  tarefasDoInicio,
  tarefasDoInicioNaTransacao,
  tarefasDoPaciente,
} from './tarefas';

/**
 * Plano 29, Task 2 (RN-600 a RN-609, RN-611, TN-D42, TN-D72): o módulo de tarefas. Relógio injetado às 23h30 de 17/11/2026
 * em São Paulo — o servidor (UTC) já está no dia 18 —, para provar que "hoje" é o do fuso do consultório.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
afterAll(async () => {
  await app.pool.end();
  await owner.pool.end();
  await soLeitura.end();
});
afterEach(() => vi.restoreAllMocks());

const agora = new Date('2026-11-18T02:30:00Z'); // 17/11/2026 23:30 BRT
const deps = { db: app.db, agora };
const HOJE = '2026-11-17';
const ONTEM = '2026-11-16';
const AMANHA = '2026-11-18'; // o "hoje" do servidor em UTC
const M = MSG_TAREFAS;

const worker = (T: TenantDeTeste): TenantContext => ({ tenantId: T.tenantId, role: 'worker' });
const bloquear = (T: TenantDeTeste, p: string) =>
  withTenant(worker(T), (tx) => tx.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = ${p}`), app.db);
const anonimizar = (T: TenantDeTeste, p: string) =>
  withTenant(
    worker(T),
    (tx) => tx.execute(sql`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01', anonimizado_em = now() where id = ${p}`),
    app.db,
  );
const ler = async (id: string) => (await owner.pool.query('select * from tarefas where id = $1', [id])).rows[0] as Record<string, unknown> | undefined;
const auditoria = async (T: TenantDeTeste, id: string) =>
  (
    await owner.pool.query<{ acao: string; patient_id: string | null; actor_user_id: string | null }>(
      `select acao, patient_id, actor_user_id from audit_log where tenant_id = $1 and entidade = 'tarefas' and entidade_id = $2 order by criado_em, id`,
      [T.tenantId, id],
    )
  ).rows;

async function errosDe(p: Promise<unknown>): Promise<Record<string, string>> {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(TarefaError);
  return (e as TarefaError).erros;
}
const criar = (T: TenantDeTeste, input: Record<string, unknown>) => criarTarefa(T.ctx, input, deps);

describe('criarTarefa: validação (RN-601, RN-604)', () => {
  it('título vazio, só espaços, longo; detalhes longos; prazo fora de ano − 5 a ano + 5 no fuso; todos os erros de uma vez', async () => {
    const T = await novoTenant(app.db);
    expect(await errosDe(criar(T, {}))).toEqual({ titulo: M.semTitulo });
    expect(await errosDe(criar(T, { titulo: '   \n ' }))).toEqual({ titulo: M.semTitulo });
    expect(await errosDe(criar(T, { titulo: 'x'.repeat(201) }))).toEqual({ titulo: M.tituloLongo });
    // a contagem é por caractere, não por unidade UTF-16
    await expect(criar(T, { titulo: '😀'.repeat(200) })).resolves.toMatchObject({ id: expect.any(String) });
    expect(await errosDe(criar(T, { titulo: 'Ok', detalhes: 'x'.repeat(2001) }))).toEqual({ detalhes: M.detalhesLongos });
    await expect(criar(T, { titulo: 'Ok', detalhes: 'x'.repeat(2000) })).resolves.toMatchObject({ id: expect.any(String) });
    const prazo = M.prazoInvalido(2021, 2031);
    expect(prazo).toBe('Informe uma data entre 2021 e 2031.');
    for (const p of ['2040-01-01', '2020-12-31', '2032-01-01', '2026-02-30', '17/11/2026', 'amanhã']) {
      expect(await errosDe(criar(T, { titulo: 'Ok', prazo: p })), p).toEqual({ prazo });
    }
    for (const p of ['2021-01-01', '2031-12-31', AMANHA]) await expect(criar(T, { titulo: 'Ok', prazo: p }), p).resolves.toBeTruthy();
    expect(await errosDe(criar(T, { titulo: '', detalhes: 'x'.repeat(2001), prazo: '2040-01-01', paciente: 'lixo' }))).toEqual({
      titulo: M.semTitulo,
      detalhes: M.detalhesLongos,
      prazo,
      paciente: M.pacienteInvalido,
    });
    expect(await owner.pool.query('select count(*)::int as n from tarefas where tenant_id = $1', [T.tenantId]).then((r) => r.rows[0].n)).toBe(5);
  });

  it('detalhes com quebras CRLF (o envio do formulário): normalizadas para LF antes do limite — 2000 caracteres na tela passam e gravam sem \\r (T4, Minor)', async () => {
    const T = await novoTenant(app.db);
    // 1000 linhas: 2000 caracteres com LF (a tela), 3000 com CRLF (o que o navegador envia)
    const naTela = 'x\n'.repeat(999) + 'xy';
    expect([...naTela].length).toBe(2000);
    const { id } = await criar(T, { titulo: 'Ok', detalhes: naTela.replace(/\n/g, '\r\n') });
    expect((await ler(id))!.detalhes).toBe(naTela);
    // um \r sozinho também vira LF; o limite continua valendo depois da troca
    const { id: outro } = await criar(T, { titulo: 'Ok', detalhes: 'a\rb' });
    expect((await ler(outro))!.detalhes).toBe('a\nb');
    expect(await errosDe(criar(T, { titulo: 'Ok', detalhes: 'x\r\n'.repeat(1000) + 'x' }))).toEqual({ detalhes: M.detalhesLongos });
  });

  it('paciente bloqueado, anonimizado, de outro consultório ou inexistente → "Escolha um paciente ativo."; arquivado vale', async () => {
    const T = await novoTenant(app.db);
    const outro = await novoTenant(app.db);
    const bloqueado = (await novoPaciente(app.db, T.ctx)).id;
    const anonimizado = (await novoPaciente(app.db, T.ctx)).id;
    const deOutro = (await novoPaciente(app.db, outro.ctx)).id;
    const arquivado = (await novoPaciente(app.db, T.ctx, { status: 'arquivado' })).id;
    await bloquear(T, bloqueado);
    await anonimizar(T, anonimizado);
    for (const p of [bloqueado, anonimizado, deOutro, randomUUID()]) {
      expect(await errosDe(criar(T, { titulo: 'Ligar', paciente: p })), p).toEqual({ paciente: M.pacienteInvalido });
    }
    const { id } = await criar(T, { titulo: 'Ligar', paciente: arquivado });
    expect(await ler(id)).toMatchObject({ patient_id: arquivado, criada_por: T.nutriId });
  });

  it('título com espaços repetidos e nas pontas é gravado normalizado; detalhes vazios viram nulo (RN-601)', async () => {
    const T = await novoTenant(app.db);
    const { id } = await criar(T, { titulo: '  Renovar   o\talvará \n', detalhes: '   ', prazo: '' });
    expect(await ler(id)).toMatchObject({ titulo: 'Renovar o alvará', detalhes: null, prazo: null, patient_id: null });
    const outra = await criar(T, { titulo: 'Ligar', detalhes: '  Linha 1\nLinha 2  ' });
    expect(await ler(outra.id)).toMatchObject({ detalhes: 'Linha 1\nLinha 2' });
  });
});

describe('só a sessão nutri (RN-600)', () => {
  it('paciente, worker, público e recepção (simulada) → erro antes de abrir a transação', async () => {
    const transaction = vi.fn();
    const falso = { transaction, execute: vi.fn(), select: vi.fn() } as unknown as Db;
    const d = { db: falso, agora };
    const tenantId = randomUUID();
    const ctxs: TenantContext[] = [
      { tenantId, role: 'paciente', patientId: randomUUID(), actorUserId: randomUUID() },
      { tenantId, role: 'worker' },
      { tenantId, role: 'publico' },
      { tenantId, role: 'recepcao' as TenantContext['role'], actorUserId: randomUUID() },
    ];
    const id = randomUUID();
    for (const ctx of ctxs) {
      const chamadas: Promise<unknown>[] = [
        listarTarefas(ctx, { filtro: 'abertas', pagina: 1 }, d),
        contarTarefasDoDia(ctx, d),
        tarefasDoInicio(ctx, d),
        abrirTarefa(ctx, id, d),
        criarTarefa(ctx, { titulo: 'x' }, d),
        atualizarTarefa(ctx, id, { titulo: 'x' }, d),
        concluirTarefa(ctx, id, d),
        reabrirTarefa(ctx, id, d),
        excluirTarefa(ctx, id, d),
      ];
      for (const c of chamadas) await expect(c, ctx.role).rejects.toThrow('tarefas: só a sessão nutri');
    }
    expect(transaction).not.toHaveBeenCalled();
  });
});

describe('listas e contador (RN-604 a RN-606, RN-609)', () => {
  /** Ontem (sem paciente), hoje (paciente ativo), amanhã, sem prazo, uma concluída, e duas de titular bloqueado/anonimizado. */
  async function cenario() {
    const T = await novoTenant(app.db);
    const carla = await novoPaciente(app.db, T.ctx, { nome: 'Carla Souza' });
    const bia = (await novoPaciente(app.db, T.ctx, { nome: 'Bia Lima' })).id;
    const ana = (await novoPaciente(app.db, T.ctx, { nome: 'Ana Reis' })).id;
    const ontem = (await criar(T, { titulo: 'Renovar o alvará', prazo: ONTEM })).id;
    const hoje = (await criar(T, { titulo: 'Ligar para a Carla', prazo: HOJE, paciente: carla.id })).id;
    const amanha = (await criar(T, { titulo: 'Pedir material', prazo: AMANHA })).id;
    const semPrazo = (await criar(T, { titulo: 'Ler o artigo' })).id;
    const feita = (await criar(T, { titulo: 'Pagar o contador', prazo: ONTEM })).id;
    await concluirTarefa(T.ctx, feita, deps);
    await criar(T, { titulo: 'Da Bia', prazo: ONTEM, paciente: bia });
    await criar(T, { titulo: 'Da Ana', prazo: HOJE, paciente: ana });
    await bloquear(T, bia);
    await anonimizar(T, ana);
    return { T, carla, ontem, hoje, amanha, semPrazo, feita };
  }

  it('filtros no fuso do consultório (servidor em UTC já no dia seguinte); ordem; situação; titular bloqueado ou anonimizado fora', async () => {
    const c = await cenario();
    const lista = (filtro: 'abertas' | 'hoje' | 'atrasadas' | 'concluidas') => listarTarefas(c.T.ctx, { filtro, pagina: 1 }, deps);
    const abertas = await lista('abertas');
    expect(abertas.itens.map((i) => [i.id, i.situacao])).toEqual([
      [c.ontem, 'atrasada'],
      [c.hoje, 'hoje'],
      [c.amanha, 'aberta'],
      [c.semPrazo, 'aberta'],
    ]);
    expect(abertas).toMatchObject({ total: 4, pagina: 1, totalPaginas: 1, paciente: null });
    expect(abertas.itens[1]).toEqual({
      id: c.hoje,
      titulo: 'Ligar para a Carla',
      prazo: HOJE,
      situacao: 'hoje',
      concluidaEm: null,
      paciente: { id: c.carla.id, nome: 'Carla Souza' },
    });
    expect(abertas.itens[0].paciente).toBeNull();
    expect((await lista('hoje')).itens.map((i) => i.id)).toEqual([c.hoje]);
    expect((await lista('atrasadas')).itens.map((i) => i.id)).toEqual([c.ontem]);
    const concluidas = await lista('concluidas');
    expect(concluidas.itens.map((i) => [i.id, i.situacao])).toEqual([[c.feita, 'concluida']]);
    expect(Date.parse(concluidas.itens[0].concluidaEm!)).not.toBeNaN();
    // "Concluídas": concluida_em descendente
    await concluirTarefa(c.T.ctx, c.semPrazo, deps);
    expect((await lista('concluidas')).itens.map((i) => i.id)).toEqual([c.semPrazo, c.feita]);
  });

  it('contarTarefasDoDia = atrasadas + hoje, sem concluídas, sem titular bloqueado ou anonimizado, com as sem paciente; sem auditRead', async () => {
    const c = await cenario();
    expect(await contarTarefasDoDia(c.T.ctx, deps)).toBe(2);
    await concluirTarefa(c.T.ctx, c.ontem, deps);
    expect(await contarTarefasDoDia(c.T.ctx, deps)).toBe(1);
    const leituras = await owner.pool.query(`select count(*)::int as n from audit_log where tenant_id = $1 and acao = 'ler'`, [c.T.tenantId]);
    expect(leituras.rows[0].n).toBe(0);
  });

  it('tarefasDoInicio: contagens separadas, até 5 itens com o nome do paciente quando há, mesma visibilidade; a variante na transação devolve o mesmo', async () => {
    const c = await cenario();
    for (let i = 0; i < 4; i++) await criar(c.T, { titulo: `Extra ${i}`, prazo: '2026-12-0' + (i + 1) });
    const inicio = await tarefasDoInicio(c.T.ctx, deps);
    expect(inicio.atrasadas).toBe(1);
    expect(inicio.hoje).toBe(1);
    expect(inicio.itens).toHaveLength(5);
    expect(inicio.itens.slice(0, 3).map((i) => i.id)).toEqual([c.ontem, c.hoje, c.amanha]);
    expect(inicio.itens[0]).toEqual({ id: c.ontem, titulo: 'Renovar o alvará', prazo: ONTEM, situacao: 'atrasada' });
    expect(inicio.itens[1]).toEqual({ id: c.hoje, titulo: 'Ligar para a Carla', prazo: HOJE, situacao: 'hoje', paciente: 'Carla Souza' });
    const naTransacao = await withTenant(c.T.ctx, (tx) => tarefasDoInicioNaTransacao(tx, 'America/Sao_Paulo', agora), app.db);
    expect(naTransacao).toEqual(inicio);
  });

  it('paginação de 50: 51 tarefas → 2 páginas; página fora da faixa vai para a mais próxima', async () => {
    const T = await novoTenant(app.db);
    await owner.pool.query(
      `insert into tarefas (tenant_id, titulo, prazo, criada_por) select $1, 'T' || g, date '2026-12-01' + g, $2 from generate_series(1, 51) g`,
      [T.tenantId, T.nutriId],
    );
    const p1 = await listarTarefas(T.ctx, { filtro: 'abertas', pagina: 1 }, deps);
    expect(p1).toMatchObject({ total: 51, pagina: 1, totalPaginas: 2 });
    expect(p1.itens).toHaveLength(POR_PAGINA);
    expect(p1.itens[0].titulo).toBe('T1');
    const p2 = await listarTarefas(T.ctx, { filtro: 'abertas', pagina: 2 }, deps);
    expect(p2.itens.map((i) => i.titulo)).toEqual(['T51']);
    expect(await listarTarefas(T.ctx, { filtro: 'abertas', pagina: 99 }, deps)).toMatchObject({ pagina: 2, itens: [{ titulo: 'T51' }] });
    expect(await listarTarefas(T.ctx, { filtro: 'abertas', pagina: 0 }, deps)).toMatchObject({ pagina: 1 });
    const vazia = await listarTarefas(T.ctx, { filtro: 'concluidas', pagina: 3 }, deps);
    expect(vazia).toEqual({ itens: [], total: 0, pagina: 1, totalPaginas: 1, paciente: null });
  });

  it('filtro por paciente traz o nome; paciente de outro tenant, bloqueado ou id inválido → lista sem filtro e paciente null', async () => {
    const c = await cenario();
    const outro = await novoTenant(app.db);
    const deOutro = (await novoPaciente(app.db, outro.ctx)).id;
    const doPaciente = await listarTarefas(c.T.ctx, { filtro: 'abertas', pacienteId: c.carla.id, pagina: 1 }, deps);
    expect(doPaciente.itens.map((i) => i.id)).toEqual([c.hoje]);
    expect(doPaciente.paciente).toEqual({ id: c.carla.id, nome: 'Carla Souza' });
    const [bloqueado] = (await owner.pool.query(`select id from patients where tenant_id = $1 and status = 'bloqueado' limit 1`, [c.T.tenantId])).rows;
    for (const pacienteId of [deOutro, bloqueado.id as string, 'lixo', randomUUID()]) {
      const l = await listarTarefas(c.T.ctx, { filtro: 'abertas', pacienteId, pagina: 1 }, deps);
      expect(l.paciente, pacienteId).toBeNull();
      expect(l.total, pacienteId).toBe(4);
    }
  });

  it('tarefasDoPaciente (seção da ficha): abertas do paciente, até 3, prazo ascendente, data = prazo ou criação no fuso; bloqueado → nada', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const q = (await novoPaciente(app.db, T.ctx)).id;
    const semPrazo = (await criar(T, { titulo: 'a', paciente: p })).id;
    const amanha = (await criar(T, { titulo: 'b', prazo: AMANHA, paciente: p })).id;
    const ontem = (await criar(T, { titulo: 'c', prazo: ONTEM, paciente: p })).id;
    const hoje = (await criar(T, { titulo: 'd', prazo: HOJE, paciente: p })).id;
    await concluirTarefa(T.ctx, (await criar(T, { titulo: 'e', paciente: p })).id, deps);
    await criar(T, { titulo: 'f', paciente: q, prazo: ONTEM });
    const r = await withTenant(T.ctx, (tx) => tarefasDoPaciente(tx, p, 'America/Sao_Paulo', agora), app.db);
    expect(r.total).toBe(4);
    expect(r.ultimos).toEqual([
      { id: ontem, data: ONTEM, situacao: 'Atrasada' },
      { id: hoje, data: HOJE, situacao: 'Para hoje' },
      { id: amanha, data: AMANHA, situacao: 'Aberta' },
    ]);
    expect(semPrazo).toBeTruthy();
    await bloquear(T, p);
    expect(await withTenant(T.ctx, (tx) => tarefasDoPaciente(tx, p, 'America/Sao_Paulo', agora), app.db)).toEqual({ total: 0, ultimos: [] });
  });
});

describe('abrirTarefa (RN-607, TN-D42)', () => {
  it('com paciente grava um ler (entidade tarefas) na mesma transação; sem paciente, nenhum; titular bloqueado, outro tenant ou id inválido → null', async () => {
    const T = await novoTenant(app.db);
    const outro = await novoTenant(app.db);
    const p = await novoPaciente(app.db, T.ctx, { nome: 'Carla Souza' });
    const com = (await criar(T, { titulo: 'Ligar', detalhes: 'Confirmar o horário', prazo: HOJE, paciente: p.id })).id;
    const sem = (await criar(T, { titulo: 'Alvará' })).id;
    const t = await abrirTarefa(T.ctx, com, deps);
    expect(t).toEqual({
      id: com,
      titulo: 'Ligar',
      detalhes: 'Confirmar o horário',
      prazo: HOJE,
      situacao: 'hoje',
      concluidaEm: null,
      criadaEm: expect.any(String),
      paciente: { id: p.id, nome: 'Carla Souza' },
    });
    expect(Date.parse(t!.criadaEm)).not.toBeNaN();
    expect((await auditoria(T, com)).filter((a) => a.acao === 'ler')).toEqual([{ acao: 'ler', patient_id: p.id, actor_user_id: T.nutriId }]);
    expect(await abrirTarefa(T.ctx, sem, deps)).toMatchObject({ id: sem, paciente: null, detalhes: null });
    expect((await auditoria(T, sem)).filter((a) => a.acao === 'ler')).toEqual([]);
    expect(await abrirTarefa(outro.ctx, com, deps)).toBeNull();
    expect(await abrirTarefa(T.ctx, 'lixo', deps)).toBeNull();
    expect(await abrirTarefa(T.ctx, randomUUID(), deps)).toBeNull();
    await bloquear(T, p.id);
    expect(await abrirTarefa(T.ctx, com, deps)).toBeNull();
    expect((await auditoria(T, com)).filter((a) => a.acao === 'ler')).toHaveLength(1);
  });
});

describe('escritas (RN-602 a RN-604, TN-D72)', () => {
  it('trocar o paciente de A para B: o alterar do gatilho com B e o recordAudit com A; tirar o paciente: o alterar com A', async () => {
    const T = await novoTenant(app.db);
    const a = (await novoPaciente(app.db, T.ctx)).id;
    const b = (await novoPaciente(app.db, T.ctx)).id;
    const { id } = await criar(T, { titulo: 'Ligar', paciente: a });
    await atualizarTarefa(T.ctx, id, { titulo: 'Ligar de novo', paciente: b }, deps);
    expect(await ler(id)).toMatchObject({ titulo: 'Ligar de novo', patient_id: b });
    const depoisDaTroca = await auditoria(T, id);
    expect(depoisDaTroca).toEqual(
      expect.arrayContaining([
        { acao: 'criar', patient_id: a, actor_user_id: T.nutriId },
        { acao: 'alterar', patient_id: b, actor_user_id: T.nutriId },
        { acao: 'alterar', patient_id: a, actor_user_id: T.nutriId },
      ]),
    );
    expect(depoisDaTroca).toHaveLength(3);
    await atualizarTarefa(T.ctx, id, { titulo: 'Ligar de novo', paciente: '' }, deps);
    expect(await ler(id)).toMatchObject({ patient_id: null });
    const depoisDeTirar = (await auditoria(T, id)).slice(3);
    expect(depoisDeTirar).toEqual(expect.arrayContaining([{ acao: 'alterar', patient_id: b, actor_user_id: T.nutriId }]));
    expect(depoisDeTirar).toHaveLength(2); // o alterar do gatilho (sem paciente) e o recordAudit no titular antigo (B)
    // sem troca de paciente, só o alterar do gatilho
    const { id: outra } = await criar(T, { titulo: 'X', paciente: a });
    await atualizarTarefa(T.ctx, outra, { titulo: 'Y', paciente: a }, deps);
    expect(await auditoria(T, outra)).toEqual([
      { acao: 'criar', patient_id: a, actor_user_id: T.nutriId },
      { acao: 'alterar', patient_id: a, actor_user_id: T.nutriId },
    ]);
  });

  it('atualizar valida como o criar e não troca para paciente bloqueado; outro tenant ou id inválido → não encontrada', async () => {
    const T = await novoTenant(app.db);
    const outro = await novoTenant(app.db);
    const bloqueado = (await novoPaciente(app.db, T.ctx)).id;
    await bloquear(T, bloqueado);
    const { id } = await criar(T, { titulo: 'Ligar' });
    expect(await errosDe(atualizarTarefa(T.ctx, id, { titulo: ' ', prazo: '2040-01-01' }, deps))).toEqual({
      titulo: M.semTitulo,
      prazo: M.prazoInvalido(2021, 2031),
    });
    expect(await errosDe(atualizarTarefa(T.ctx, id, { titulo: 'Ligar', paciente: bloqueado }, deps))).toEqual({ paciente: M.pacienteInvalido });
    expect(await ler(id)).toMatchObject({ titulo: 'Ligar', patient_id: null });
    for (const x of [randomUUID(), 'lixo']) {
      expect(await errosDe(atualizarTarefa(T.ctx, x, { titulo: 'Z' }, deps))).toEqual({ geral: M.naoEncontrada });
    }
    expect(await errosDe(atualizarTarefa(outro.ctx, id, { titulo: 'Z' }, deps))).toEqual({ geral: M.naoEncontrada });
    expect(await errosDe(excluirTarefa(outro.ctx, id, deps))).toEqual({ geral: M.naoEncontrada });
    expect(await ler(id)).toMatchObject({ titulo: 'Ligar' });
  });

  it('concluir duas vezes não muda a data da primeira; reabrir anula; excluir apaga e audita com o paciente', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const { id } = await criar(T, { titulo: 'Ligar', paciente: p });
    await concluirTarefa(T.ctx, id, deps);
    const primeira = await ler(id);
    expect(primeira).toMatchObject({ concluida_por: T.nutriId });
    expect(primeira!.concluida_em).toBeInstanceOf(Date);
    await concluirTarefa(T.ctx, id, deps);
    expect((await ler(id))!.concluida_em).toEqual(primeira!.concluida_em);
    await reabrirTarefa(T.ctx, id, deps);
    expect(await ler(id)).toMatchObject({ concluida_em: null, concluida_por: null });
    await reabrirTarefa(T.ctx, id, deps); // reabrir a aberta não faz nada
    expect(await ler(id)).toMatchObject({ concluida_em: null });
    await excluirTarefa(T.ctx, id, deps);
    expect(await ler(id)).toBeUndefined();
    expect((await auditoria(T, id)).at(-1)).toEqual({ acao: 'excluir', patient_id: p, actor_user_id: T.nutriId });
  });

  it('atualizar aceita o prazo já gravado fora da faixa de hoje (tarefa antiga, só o título muda); outro prazo antigo segue recusado', async () => {
    const T = await novoTenant(app.db);
    const { id } = await criar(T, { titulo: 'Ligar', prazo: '2022-03-01' });
    const depois = { ...deps, agora: new Date(agora.getTime() + 8 * 365 * 24 * 3600 * 1000) };
    const ano = depois.agora.getUTCFullYear();
    await atualizarTarefa(T.ctx, id, { titulo: 'Ligar de novo', prazo: '2022-03-01' }, depois);
    expect(await ler(id)).toMatchObject({ titulo: 'Ligar de novo', prazo: new Date('2022-03-01T00:00:00Z') });
    expect(await errosDe(atualizarTarefa(T.ctx, id, { titulo: 'Ligar', prazo: '2022-03-02' }, depois))).toEqual({
      prazo: M.prazoInvalido(ano - 5, ano + 5),
    });
    expect(await ler(id)).toMatchObject({ titulo: 'Ligar de novo', prazo: new Date('2022-03-01T00:00:00Z') });
  });

  it('tarefa de titular bloqueado ou anonimizado: excluir, concluir, reabrir e atualizar (também tirando o paciente) → não encontrada, linha intacta (TN-D72)', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const q = (await novoPaciente(app.db, T.ctx)).id;
    const aberta = (await criar(T, { titulo: 'Aberta', paciente: p })).id;
    const feita = (await criar(T, { titulo: 'Feita', paciente: p })).id;
    const daAnonimizada = (await criar(T, { titulo: 'Da Q', paciente: q })).id;
    await concluirTarefa(T.ctx, feita, deps);
    const antes = { aberta: await ler(aberta), feita: await ler(feita), daAnonimizada: await ler(daAnonimizada) };
    await bloquear(T, p);
    await anonimizar(T, q);
    const tentativas: [string, () => Promise<unknown>][] = [
      ['excluir', () => excluirTarefa(T.ctx, aberta, deps)],
      ['concluir', () => concluirTarefa(T.ctx, aberta, deps)],
      ['reabrir', () => reabrirTarefa(T.ctx, feita, deps)],
      ['atualizar', () => atualizarTarefa(T.ctx, aberta, { titulo: 'Outro', paciente: p }, deps)],
      ['tirar o paciente', () => atualizarTarefa(T.ctx, aberta, { titulo: 'Aberta' }, deps)],
      ['excluir (anonimizado)', () => excluirTarefa(T.ctx, daAnonimizada, deps)],
      ['tirar o paciente (anonimizado)', () => atualizarTarefa(T.ctx, daAnonimizada, { titulo: 'Da Q' }, deps)],
    ];
    for (const [nome, f] of tentativas) expect(await errosDe(f()), nome).toEqual({ geral: M.naoEncontrada });
    expect({ aberta: await ler(aberta), feita: await ler(feita), daAnonimizada: await ler(daAnonimizada) }).toEqual(antes);
  });
});

describe('ordem de travas: paciente antes da tarefa (anonimização e bloqueio em andamento)', () => {
  /** Espera alguma sessão ficar bloqueada pela sessão `pid` (até 10 s). */
  async function esperarBloqueadoPor(pid: number): Promise<void> {
    for (let i = 0; i < 200; i++) {
      const r = await owner.pool.query<{ n: number }>('select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))', [pid]);
      if (r.rows[0].n > 0) return;
      await new Promise((ok) => setTimeout(ok, 50));
    }
    throw new Error('a escrita não chegou a esperar o paciente');
  }

  /**
   * Uma transação `worker` trava o paciente FOR UPDATE (como a anonimização e o pedido de exclusão); a escrita da nutri
   * começa e espera; o worker então apaga as tarefas do paciente — se a escrita já tivesse travado a linha da tarefa, o
   * DELETE esperaria por ela e o Postgres desfaria uma das duas (40P01). Com a ordem certa, o DELETE passa direto.
   */
  async function comPacienteTravado(T: TenantDeTeste, p: string, acao: () => Promise<unknown>, noWorker: (c: PoolClient) => Promise<unknown>) {
    const c = await app.pool.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true), set_config('app.role', 'worker', true)`, [T.tenantId]);
      await c.query(`select set_config('lock_timeout', '5s', true)`);
      await c.query('select id from patients where id = $1 for update', [p]);
      const pid = (await c.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
      const resultado = acao().then(
        () => null,
        (e: unknown) => e,
      );
      await esperarBloqueadoPor(pid);
      await noWorker(c);
      await c.query('commit');
      return await resultado;
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  const anonimizacao = (p: string) => async (c: PoolClient) => {
    await c.query('delete from tarefas where patient_id = $1', [p]);
    await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2026-01-01', anonimizado_em = now() where id = $1`, [p]);
  };
  const bloqueio = (p: string) => async (c: PoolClient) => {
    await c.query(`update patients set status = 'bloqueado', bloqueado_em = now(), anonimizar_apos = '2046-01-01' where id = $1`, [p]);
  };

  it('anonimização em andamento: excluir, editar, concluir, reabrir e trocar o paciente esperam o paciente sem travar a tarefa; o DELETE do worker passa e a escrita vira "não encontrada"', async () => {
    const T = await novoTenant(app.db);
    const casos: [string, (id: string, p: string, outro: string) => Promise<unknown>, boolean][] = [
      ['excluir', (id) => excluirTarefa(T.ctx, id, deps), false],
      ['editar', (id, p) => atualizarTarefa(T.ctx, id, { titulo: 'Novo', paciente: p }, deps), false],
      ['concluir', (id) => concluirTarefa(T.ctx, id, deps), false],
      ['reabrir', (id) => reabrirTarefa(T.ctx, id, deps), true],
      ['trocar o paciente', (id, _p, outro) => atualizarTarefa(T.ctx, id, { titulo: 'Novo', paciente: outro }, deps), false],
      ['tirar o paciente', (id) => atualizarTarefa(T.ctx, id, { titulo: 'Novo', paciente: '' }, deps), false],
    ];
    for (const [nome, f, concluida] of casos) {
      const p = (await novoPaciente(app.db, T.ctx)).id;
      const outro = (await novoPaciente(app.db, T.ctx)).id;
      const { id } = await criar(T, { titulo: 'Ligar', paciente: p });
      if (concluida) await concluirTarefa(T.ctx, id, deps);
      const e = await comPacienteTravado(T, p, () => f(id, p, outro), anonimizacao(p));
      expect(e, nome).toBeInstanceOf(TarefaError);
      expect((e as TarefaError).erros, nome).toEqual({ geral: M.naoEncontrada });
      expect(await ler(id), nome).toBeUndefined();
    }
  });

  it('pedido de exclusão (bloqueio) em andamento: a escrita espera e, depois do commit, vira "não encontrada" com a linha intacta', async () => {
    const T = await novoTenant(app.db);
    const p = (await novoPaciente(app.db, T.ctx)).id;
    const { id } = await criar(T, { titulo: 'Ligar', paciente: p });
    const antes = await ler(id);
    const e = await comPacienteTravado(T, p, () => concluirTarefa(T.ctx, id, deps), bloqueio(p));
    expect((e as TarefaError).erros).toEqual({ geral: M.naoEncontrada });
    expect(await ler(id)).toEqual(antes);
  });
});

/** Banco que deixa ler e travar, mas recusa a escrita (molde src/modules/financeiro/log.test.ts). */
const soLeitura = new Pool({ connectionString: inject('appDatabaseUrl'), max: 2 });
const conectar = soLeitura.connect.bind(soLeitura) as () => Promise<PoolClient>;
const marcados = new WeakSet<PoolClient>();
soLeitura.connect = (async () => {
  const c = await conectar();
  if (!marcados.has(c)) {
    marcados.add(c);
    const consultar = c.query.bind(c) as (cfg: unknown, valores?: unknown) => Promise<unknown>;
    c.query = (async (cfg: unknown, valores?: unknown) => {
      const texto = typeof cfg === 'string' ? cfg : ((cfg as { text?: string } | null)?.text ?? '');
      if (/^\s*(insert|update|delete)\b/i.test(texto)) await consultar('set local transaction_read_only = on');
      return consultar(cfg, valores);
    }) as unknown as PoolClient['query'];
  }
  return c;
}) as unknown as Pool['connect'];
const dbSoLeitura = drizzle({ client: soLeitura, schema }) as unknown as Db;

describe('regra 3: título e detalhes nunca no log nem na mensagem de erro', () => {
  it('erros de validação e do banco em criar e atualizar; nenhuma chamada ao logger leva o texto', async () => {
    const espioes = (['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const).map((n) => vi.spyOn(logger, n));
    const T = await novoTenant(app.db);
    const MARCAS = { titulo: 'MARCA-TITULO-4R', detalhes: 'MARCA-DETALHES-8T' };
    const { id } = await criar(T, { titulo: MARCAS.titulo, detalhes: MARCAS.detalhes });
    const ruim = { db: dbSoLeitura, agora };
    const pegar = (p: Promise<unknown>) =>
      p.then(
        () => {
          throw new Error('devia falhar');
        },
        (e: unknown) => e,
      );
    const erros = [
      await pegar(criarTarefa(T.ctx, { titulo: MARCAS.titulo.repeat(30), detalhes: MARCAS.detalhes.repeat(200) }, deps)),
      await pegar(atualizarTarefa(T.ctx, id, { titulo: MARCAS.titulo.repeat(30), detalhes: MARCAS.detalhes, prazo: MARCAS.titulo }, deps)),
      await pegar(criarTarefa(T.ctx, { titulo: MARCAS.titulo, detalhes: MARCAS.detalhes }, ruim)),
      await pegar(atualizarTarefa(T.ctx, id, { titulo: `${MARCAS.titulo} 2`, detalhes: MARCAS.detalhes }, ruim)),
    ];
    const tudo = (e: unknown) => {
      const partes: unknown[] = [];
      for (let x: unknown = e, i = 0; x && i < 6; x = (x as { cause?: unknown }).cause, i++) {
        const o = x as { name?: unknown; message?: unknown; stack?: unknown; erros?: unknown };
        partes.push(o.name, o.message, o.stack, o.erros);
      }
      return JSON.stringify(partes);
    };
    for (const e of erros) for (const m of Object.values(MARCAS)) expect(tudo(e)).not.toContain(m);
    const chamadas = JSON.stringify(espioes.flatMap((s) => s.mock.calls));
    for (const m of Object.values(MARCAS)) expect(chamadas).not.toContain(m);
  });
});
