import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { makeDb } from '../../../test/db';
import { bancoProprioParaDdl } from '../../../test/ddl';
import { novoPaciente, novoTenant } from '../../../test/pacientes';
import type { Db, Tx } from '@/db/client';
import * as schema from '@/db/schema';
import { assinaturaAvisos, patients, tenants, user } from '@/db/schema';
import type { EmailMessage } from '@/email/types';
import { hojeNoFuso } from '@/modules/pacientes/datas';
import { definirAssinatura, retomarCiclo } from '@/modules/plataforma/assinatura';
import { FUSO_DA_COBRANCA } from './maquina';
import { rodarMotor } from './motor';
import { enviarResumo } from './resumo';

/**
 * E2-09: a simulação ponta a ponta da máquina de estados. O relógio passado ao motor é 08:00 de Brasília de cada dia; a
 * cobrança liga no dia 0 e `bloqueio_ligado = true` é gravado pelo helper do teste (a tela só liga na Entrega 3). Banco
 * clonado: o motor varre todas as contas e a chave da cobrança é global (molde do motor.test.ts).
 */
const banco = bancoProprioParaDdl();
let app: { pool: Pool; db: Db };
let dono: Db;
beforeAll(() => {
  app = makeDb(banco.appUrl);
  dono = drizzle({ client: banco.pool, schema }) as unknown as Db;
});
afterAll(async () => {
  await app.pool.end();
});
afterEach(async () => {
  await dono.execute(sql`update cobranca_config set ligada_em = null, bloqueio_ligado = false`);
  await dono.execute(sql`delete from assinatura_resumos`);
  await dono.execute(sql`delete from assinatura_historico`);
  await dono.execute(sql`update tenants set assinatura_estado = 'isenta', assinatura_pausa_de = null, assinatura_pausa_dias = null, status = 'ativa'`);
});

const APP = 'https://app.teste.dev';
const DIA0 = Date.parse('2027-03-01T11:00:00Z'); // 08:00 de Brasília
const dia = (n: number) => new Date(DIA0 + n * 86_400_000);
const dataDoDia = (n: number) => hojeNoFuso(FUSO_DA_COBRANCA, dia(n));
const SECRETO = 'Zuleica Nomesecreto';
const ADMIN = `admin-${randomUUID().slice(0, 8)}@teste.dev`;
const ADMIN_ID = randomUUID();

async function admin() {
  await app.db.insert(user).values({ id: ADMIN_ID, name: 'Admin', email: ADMIN, appRole: 'admin' }).onConflictDoNothing();
}
const ligar = (bloqueio: boolean) => dono.execute(sql`update cobranca_config set ligada_em = ${dia(0).toISOString()}, bloqueio_ligado = ${bloqueio}`);

type Conta = { tenantId: string; nome: string };
async function conta(c: { estado: 'teste' | 'ativa'; periodoFim?: number }): Promise<Conta> {
  const nome = `Consultório ${randomUUID().slice(0, 6)}`;
  const T = await novoTenant(app.db, nome);
  await novoPaciente(app.db, T.ctx, { nome: SECRETO });
  await dono
    .update(tenants)
    .set({
      assinaturaEstado: c.estado,
      assinaturaEstadoEm: dia(0),
      assinaturaCicloRef: dataDoDia(0),
      plano: c.estado === 'ativa' ? 'consultorio' : null,
      assinaturaPeriodoFim: c.periodoFim === undefined ? null : dataDoDia(c.periodoFim),
    })
    .where(eq(tenants.id, T.tenantId));
  return { tenantId: T.tenantId, nome };
}

const estadoDe = async (c: Conta) => (await dono.select().from(tenants).where(eq(tenants.id, c.tenantId)))[0].assinaturaEstado;

/** Os e-mails do dia por consultório, e o que foi enfileirado, para as conferências de cada dia. */
type Dia = { n: number; estado: string; avisos: string[]; resumo?: Extract<EmailMessage, { tipo: 'resumo_assinaturas' }> };
function relogio(contas: Record<string, Conta>) {
  const todos: EmailMessage[] = [];
  const enfileirar = async (msg: EmailMessage, tx: Tx) => {
    expect(tx).toBeDefined();
    todos.push(msg);
  };
  async function rodarDia(n: number, o: { motor?: boolean; resumo?: boolean } = {}): Promise<Record<string, Dia>> {
    const antes = todos.length;
    if (o.motor !== false) await rodarMotor(app.db, dia(n), { enfileirar, appUrl: APP });
    const motor = todos.slice(antes);
    const antesResumo = todos.length;
    if (o.resumo) await enviarResumo(app.db, new Date(dia(n).getTime() + 30 * 60_000), { enfileirar, appUrl: APP });
    const resumo = todos.slice(antesResumo).find((m) => m.tipo === 'resumo_assinaturas') as Dia['resumo'];
    const saida: Record<string, Dia> = {};
    for (const [k, c] of Object.entries(contas)) {
      // um aviso por e-mail da nutricionista; cada conta tem uma só, então um e-mail por aviso
      const avisos = motor.flatMap((m) => (m.tipo === 'assinatura_aviso' && m.consultorio === c.nome ? [m.aviso] : m.tipo === 'eliminacao_pendente' && m.consultorio === c.nome ? ['eliminacao_pendente'] : []));
      saida[k] = { n, estado: await estadoDe(c), avisos, resumo };
    }
    return saida;
  }
  return { todos, rodarDia };
}

/** Nenhum aviso duplicado (a chave única) e nenhum nome de paciente nos e-mails (Em todos os dias). */
async function confereGeral(todos: EmailMessage[]) {
  const linhas = await dono.select().from(assinaturaAvisos);
  const chaves = linhas.map((l) => `${l.tenantId}|${l.tipo}|${l.referencia}`);
  expect(new Set(chaves).size).toBe(chaves.length);
  expect(JSON.stringify(todos)).not.toContain(SECRETO);
  expect(JSON.stringify(todos)).not.toContain('Nomesecreto');
}

describe('Simulação ponta a ponta (E2-09)', () => {
  it('conta A em teste: avisos nos dias 20, 27 e 30; só exportar no 31; encerrada no 61; nada apagado até o dia 150', async () => {
    await admin();
    await ligar(true);
    const A = await conta({ estado: 'teste' });
    const r = relogio({ A });
    const linha: Record<number, Dia> = {};
    for (let n = 0; n <= 150; n++) linha[n] = (await r.rodarDia(n)).A;

    const porDia = (n: number) => linha[n].avisos;
    const comAviso = Object.keys(linha).map(Number).filter((n) => porDia(n).length);
    expect(comAviso).toEqual([20, 27, 30, 31, 54, 60, 61]);
    expect(porDia(20)).toEqual(['teste_20']);
    expect(porDia(27)).toEqual(['teste_27']);
    expect(porDia(30)).toEqual(['teste_30']);
    expect(porDia(31)).toEqual(['exportar_0']);
    expect(porDia(54)).toEqual(['exportar_23']);
    expect(porDia(60)).toEqual(['exportar_29']);
    expect(porDia(61).sort()).toEqual(['eliminacao_pendente', 'encerrada_0']);

    expect(linha[30].estado).toBe('teste');
    expect(linha[31].estado).toBe('so_exportar');
    expect(linha[60].estado).toBe('so_exportar');
    expect(linha[61].estado).toBe('encerrada');
    expect(linha[150].estado).toBe('encerrada');

    // até o dia 150 nada é apagado (a eliminação é de uma entrega própria)
    const [t] = await dono.select().from(tenants).where(eq(tenants.id, A.tenantId));
    expect(t.dadosEliminadosEm).toBeNull();
    expect(t.eliminacaoAvisadaEm).not.toBeNull();
    expect(await dono.select().from(patients).where(eq(patients.tenantId, A.tenantId))).toHaveLength(1);
    // o aviso da eliminação foi uma vez só, ao admin
    expect(r.todos.filter((m) => m.tipo === 'eliminacao_pendente').map((m) => m.para)).toEqual([ADMIN]);
    await confereGeral(r.todos);
  }, 120_000);

  it('conta B: ativa com o vencimento no dia 10 vai a em_atraso no dia 11, avisa nos dias 11, 13 e 16 e vai a só exportar no 18', async () => {
    await ligar(true);
    const B = await conta({ estado: 'ativa', periodoFim: 10 });
    const r = relogio({ B });
    const linha: Record<number, Dia> = {};
    for (let n = 0; n <= 30; n++) linha[n] = (await r.rodarDia(n)).B;
    expect(linha[10].estado).toBe('ativa');
    expect(linha[11].estado).toBe('em_atraso');
    expect(linha[11].avisos).toEqual(['atraso_1']);
    expect(linha[13].avisos).toEqual(['atraso_3']);
    expect(linha[16].avisos).toEqual(['atraso_6']);
    expect(linha[17].estado).toBe('em_atraso');
    expect(linha[18].estado).toBe('so_exportar');
    expect(linha[18].avisos).toEqual(['exportar_0']);
    await confereGeral(r.todos);
  }, 60_000);

  it('conta C: pausada no dia 15 do teste e retomada no dia 25; as datas dos avisos andam 10 dias', async () => {
    await ligar(true);
    const C = await conta({ estado: 'teste' });
    const r = relogio({ C });
    const linha: Record<number, Dia> = {};
    for (let n = 0; n <= 60; n++) {
      if (n === 15) expect(await definirAssinatura(app.db, { adminUserId: ADMIN_ID, tenantId: C.tenantId, estado: 'pausada', plano: null, agora: dia(n) })).toEqual({ ok: true });
      if (n === 25) expect(await retomarCiclo(app.db, { adminUserId: ADMIN_ID, tenantId: C.tenantId, agora: dia(n) })).toEqual({ ok: true });
      linha[n] = (await r.rodarDia(n)).C;
    }
    expect(linha[16].estado).toBe('pausada');
    expect(linha[24].estado).toBe('pausada');
    const comAviso = Object.keys(linha).map(Number).filter((n) => linha[n].avisos.length);
    expect(comAviso).toEqual([30, 37, 40, 41]);
    expect(linha[30].avisos).toEqual(['teste_20']);
    expect(linha[37].avisos).toEqual(['teste_27']);
    expect(linha[40].avisos).toEqual(['teste_30']);
    expect(linha[40].estado).toBe('teste');
    expect(linha[41].estado).toBe('so_exportar');
    await confereGeral(r.todos);
  }, 60_000);

  it('conta C2: pausada no dia 22 (já com teste_20) e retomada 5 dias depois; teste_20 não sai de novo', async () => {
    await ligar(true);
    const C2 = await conta({ estado: 'teste' });
    const r = relogio({ C2 });
    const linha: Record<number, Dia> = {};
    for (let n = 0; n <= 50; n++) {
      if (n === 22) expect(await definirAssinatura(app.db, { adminUserId: ADMIN_ID, tenantId: C2.tenantId, estado: 'pausada', plano: null, agora: dia(n) })).toEqual({ ok: true });
      if (n === 27) expect(await retomarCiclo(app.db, { adminUserId: ADMIN_ID, tenantId: C2.tenantId, agora: dia(n) })).toEqual({ ok: true });
      linha[n] = (await r.rodarDia(n)).C2;
    }
    const comAviso = Object.keys(linha).map(Number).filter((n) => linha[n].avisos.length);
    expect(comAviso).toEqual([20, 32, 35, 36]);
    expect(linha[20].avisos).toEqual(['teste_20']);
    expect(linha[32].avisos).toEqual(['teste_27']);
    expect(linha[35].avisos).toEqual(['teste_30']);
    expect(linha[36].estado).toBe('so_exportar');
    expect(r.todos.filter((m) => m.tipo === 'assinatura_aviso' && m.aviso === 'teste_20')).toHaveLength(1);
    await confereGeral(r.todos);
  }, 60_000);

  it('conta D: o motor fica parado do dia 18 ao 27; no dia 28 sai só teste_27 (teste_20 fica pulado) e no dia 31 a conta vira', async () => {
    await ligar(true);
    const D = await conta({ estado: 'teste' });
    const r = relogio({ D });
    const linha: Record<number, Dia> = {};
    for (let n = 0; n <= 40; n++) linha[n] = (await r.rodarDia(n, { motor: n < 18 || n >= 28 })).D;
    expect(linha[28].avisos).toEqual(['teste_27']);
    expect(linha[30].avisos).toEqual(['teste_30']);
    expect(linha[30].estado).toBe('teste');
    expect(linha[31].estado).toBe('so_exportar');
    expect(linha[31].avisos).toEqual(['exportar_0']);
    const avisos = (await dono.select().from(assinaturaAvisos).where(eq(assinaturaAvisos.tenantId, D.tenantId))).map((a) => `${a.tipo}:${a.situacao}`).sort();
    expect(avisos).toEqual(['exportar_0:enviado', 'teste_20:pulado', 'teste_27:enviado', 'teste_30:enviado']);
    await confereGeral(r.todos);
  }, 60_000);

  it('com o bloqueio desligado nenhuma das quatro chega a só exportar, e o resumo de cada dia lista as seguradas', async () => {
    await admin();
    await ligar(false);
    const A = await conta({ estado: 'teste' });
    const B = await conta({ estado: 'ativa', periodoFim: 10 });
    const C = await conta({ estado: 'teste' });
    const D = await conta({ estado: 'teste' });
    const r = relogio({ A, B, C, D });
    const linhas: Record<number, Record<string, Dia>> = {};
    for (let n = 0; n <= 70; n++) {
      if (n === 15) await definirAssinatura(app.db, { adminUserId: ADMIN_ID, tenantId: C.tenantId, estado: 'pausada', plano: null, agora: dia(n) });
      if (n === 25) await retomarCiclo(app.db, { adminUserId: ADMIN_ID, tenantId: C.tenantId, agora: dia(n) });
      linhas[n] = await r.rodarDia(n, { motor: !(n >= 18 && n < 28), resumo: true });
      for (const k of ['A', 'B', 'C', 'D']) expect(linhas[n][k].estado).not.toMatch(/^(so_exportar|encerrada)$/);
    }
    expect(await estadoDe(A)).toBe('teste');
    expect(await estadoDe(B)).toBe('em_atraso');
    expect(await estadoDe(C)).toBe('teste');
    expect(await estadoDe(D)).toBe('teste');
    // o resumo do dia lista as seguradas: A e D desde o dia 31, B desde o dia 28 (o motor voltou), C desde o dia 41
    const seguradasNoDia = (n: number) => (linhas[n].A.resumo?.seguradas ?? []).map((s) => s.nome);
    const nomes = { A: A.nome, B: B.nome, C: C.nome, D: D.nome };
    expect(seguradasNoDia(17)).toEqual([]);
    expect(seguradasNoDia(20)).toEqual([]); // motor parado: nada gravado
    expect(seguradasNoDia(28)).toEqual([nomes.B]);
    expect(seguradasNoDia(31).sort()).toEqual([nomes.A, nomes.B, nomes.D].sort());
    expect(seguradasNoDia(41).sort()).toEqual([nomes.A, nomes.B, nomes.C, nomes.D].sort());
    expect(seguradasNoDia(70).sort()).toEqual([nomes.A, nomes.B, nomes.C, nomes.D].sort());
    for (const s of linhas[70].A.resumo?.seguradas ?? []) expect(s.para).toBe('so_exportar');
    expect(linhas[70].A.resumo?.modo).toBe('so_avisa');
    expect(linhas[3].A.resumo?.modo).toBe('so_avisa');
    await confereGeral(r.todos);
  }, 120_000);
});
