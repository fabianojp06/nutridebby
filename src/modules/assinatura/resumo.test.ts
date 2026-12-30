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
import { assinaturaHistorico, assinaturaResumos, tenants, user } from '@/db/schema';
import { renderEmail } from '@/email/templates';
import type { EmailMessage } from '@/email/types';
import { enviarResumo } from './resumo';

/**
 * E2-04: o resumo diário aos admins, montado do que o motor gravou (`assinatura_historico`). Banco clonado: o resumo varre
 * todas as contas e todos os admins, e a chave global da cobrança é compartilhada (test/ddl.ts).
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
  await dono.execute(sql`update tenants set assinatura_estado = 'isenta', eliminacao_avisada_em = null`);
});

const APP = 'https://app.teste.dev';
const AGORA = new Date('2027-03-10T11:30:00Z'); // 08:30 de Brasília
const HOJE = '2027-03-10';
const LIGADA = new Date('2027-03-01T12:00:00Z');

const ligar = (bloqueio = false) => dono.execute(sql`update cobranca_config set ligada_em = ${LIGADA.toISOString()}, bloqueio_ligado = ${bloqueio}`);
async function admin(): Promise<string> {
  const email = `admin-${randomUUID().slice(0, 8)}@teste.dev`;
  await app.db.insert(user).values({ id: randomUUID(), name: 'Admin', email, appRole: 'admin' });
  return email;
}
async function consultorio(nome: string, estado = 'teste'): Promise<string> {
  const T = await novoTenant(app.db, nome);
  await dono.update(tenants).set({ assinaturaEstado: estado }).where(eq(tenants.id, T.tenantId));
  return T.tenantId;
}
const marca = (tenantId: string, tipo: 'mudou' | 'segurada' | 'falhou', de: string | null, para: string | null, dia = HOJE) =>
  dono.insert(assinaturaHistorico).values({ tenantId, dia, tipo, de, para });
const admins = async () => (await dono.select({ email: user.email }).from(user).where(eq(user.appRole, 'admin'))).map((u) => u.email).sort();

function caixa(falharPara?: string) {
  const enviados: EmailMessage[] = [];
  return {
    enviados,
    enfileirar: async (msg: EmailMessage, tx: Tx) => {
      expect(tx).toBeDefined();
      if (msg.para === falharPara) throw new Error(`fila fora para ${msg.para}`);
      enviados.push(msg);
    },
  };
}
const rodar = (cx: ReturnType<typeof caixa>, agora = AGORA) => enviarResumo(app.db, agora, { enfileirar: cx.enfileirar, appUrl: APP });
const resumosGravados = async () => (await dono.select().from(assinaturaResumos)).map((r) => r.dia);
type Resumo = Extract<EmailMessage, { tipo: 'resumo_assinaturas' }>;

describe('enviarResumo (E2-04)', () => {
  it('com as quatro listas: só o nome do consultório, um e-mail por admin, modo só avisa', async () => {
    await ligar();
    await admin();
    await admin();
    const a = await consultorio('Consultório Aurora');
    const b = await consultorio('Consultório Brisa');
    const c = await consultorio('Consultório Cedro');
    const d = await consultorio('Consultório Dália', 'encerrada');
    await marca(a, 'mudou', 'teste', 'so_exportar');
    await marca(b, 'segurada', 'teste', 'so_exportar');
    await marca(c, 'falhou', 'teste', null);
    await dono.update(tenants).set({ eliminacaoAvisadaEm: AGORA }).where(eq(tenants.id, d));
    const cx = caixa();
    const n = await rodar(cx);
    const todos = await admins();
    expect(n).toBe(todos.length);
    expect(cx.enviados.map((m) => m.para).sort()).toEqual(todos);
    for (const m of cx.enviados as Resumo[]) {
      expect(m).toEqual({
        tipo: 'resumo_assinaturas',
        para: m.para,
        data: '10/03/2027',
        modo: 'so_avisa',
        mudaram: [{ nome: 'Consultório Aurora', de: 'teste', para: 'so_exportar' }],
        seguradas: [{ nome: 'Consultório Brisa', para: 'so_exportar' }],
        aguardandoEliminacao: [{ nome: 'Consultório Dália' }],
        falhas: [{ nome: 'Consultório Cedro' }],
        pagaram: [],
        falhasDaCobranca: [],
        painelUrl: `${APP}/admin`,
      });
    }
    const r = renderEmail(cx.enviados[0]);
    expect(r.subject).toBe('NutriDeby: resumo das assinaturas de 10/03/2027');
    expect(r.text).toContain('Consultório Aurora: em teste → só exportar');
    expect(r.text).toContain('Consultório Brisa: iria para só exportar');
    expect(r.text).toContain('Consultório Cedro: o motor não conseguiu processar; tenta de novo amanhã');
    expect(r.text).toContain('Modo: só avisa');
    expect(await resumosGravados()).toEqual([HOJE]);
  });

  it('só olha o dia de hoje em Brasília e mostra o modo "bloqueio automático ligado"', async () => {
    await ligar(true);
    await admin();
    const a = await consultorio('Consultório Aurora');
    await marca(a, 'mudou', 'teste', 'so_exportar', '2027-03-09');
    const cx = caixa();
    await rodar(cx);
    const m = cx.enviados[0] as Resumo;
    expect(m.modo).toBe('bloqueio');
    expect(m.mudaram).toEqual([]);
    expect(renderEmail(m).text).toContain('Nada mudou hoje.');
    expect(renderEmail(m).text).toContain('Modo: bloqueio automático ligado');
  });

  it('sem nada: "Nada mudou hoje." (o dono vê que o motor rodou)', async () => {
    await ligar();
    await admin();
    const cx = caixa();
    await rodar(cx);
    const r = renderEmail(cx.enviados[0]);
    expect(r.text).toContain('Nada mudou hoje.');
    expect(r.text).toContain('Modo: só avisa');
  });

  it('com a cobrança desligada: nenhum envio e o dia não é marcado', async () => {
    await admin();
    const cx = caixa();
    expect(await rodar(cx)).toBe(0);
    expect(cx.enviados).toEqual([]);
    expect(await resumosGravados()).toEqual([]);
  });

  it('o envio que falha desfaz a marca do dia; a nova tentativa sai uma vez só, com as mudanças do dia', async () => {
    await ligar();
    const ultimo = await admin();
    await admin();
    const a = await consultorio('Consultório Aurora');
    await marca(a, 'mudou', 'teste', 'so_exportar');
    const todos = await admins();
    const falha = todos[todos.length - 1];
    expect(falha).toBeDefined();
    await expect(rodar(caixa(falha))).rejects.toThrow('fila fora');
    expect(await resumosGravados()).toEqual([]);
    const cx = caixa();
    expect(await rodar(cx)).toBe(todos.length);
    expect(cx.enviados).toHaveLength(todos.length);
    expect((cx.enviados[0] as Resumo).mudaram).toEqual([{ nome: 'Consultório Aurora', de: 'teste', para: 'so_exportar' }]);
    expect(todos).toContain(ultimo);
    expect(await resumosGravados()).toEqual([HOJE]);
  });

  it('a segunda execução no mesmo dia não manda nada', async () => {
    await ligar();
    await admin();
    const cx = caixa();
    expect(await rodar(cx)).toBeGreaterThan(0);
    const antes = cx.enviados.length;
    expect(await rodar(cx)).toBe(0);
    expect(cx.enviados).toHaveLength(antes);
  });

  it('nenhum nome de paciente no corpo', async () => {
    await ligar();
    await admin();
    const T = await novoTenant(app.db, 'Consultório Eva');
    await dono.update(tenants).set({ assinaturaEstado: 'encerrada', eliminacaoAvisadaEm: AGORA }).where(eq(tenants.id, T.tenantId));
    await novoPaciente(app.db, T.ctx, { nome: 'Maria Teste' });
    await marca(T.tenantId, 'mudou', 'so_exportar', 'encerrada');
    const cx = caixa();
    await rodar(cx);
    const r = renderEmail(cx.enviados[0]);
    expect(r.text).toContain('Consultório Eva');
    expect(r.text).not.toContain('Maria');
    expect(r.html).not.toContain('Maria');
    expect(JSON.stringify(cx.enviados)).not.toContain('Maria');
  });
});
