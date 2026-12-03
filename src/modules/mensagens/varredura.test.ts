import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it, vi } from 'vitest';
import { closeDb } from '@/db/client';
import { getBoss, stopBoss } from '@/jobs/boss';
import { makeDb } from '../../../test/db';
import { anexoDoDono, consultorioDoChat, naSessao, pacienteDoChat } from '../../../test/mensagens';
import type { TenantDeTeste } from '../../../test/pacientes';
import { varreduraSo } from '../../../test/varredura';
import { converterAnexo } from './anexo-job';
import { salvarFotoDoPaciente } from './anexos';
import { varrerAnexosDoChat } from './varredura';

// SUS-105: a varredura passa só pelos tenants do próprio teste (varreduraSo; implementação real por baixo)
vi.mock('@/modules/plataforma/tenant-status', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/modules/plataforma/tenant-status')>();
  return { ...real, listarTenantsParaVarredura: vi.fn(real.listarTenantsParaVarredura) };
});

/**
 * Plano 25, T8b (RN-474; CH-D59): a varredura `expirar-chat-anexo` — a mensagem presa em `processando` (inclusive depois de
 * um 42501 no job), o original que sobrou numa mensagem `pronto`/`falhou` e o arquivo `chat_*` sem mensagem. O `anexo_path`
 * nunca sai aqui (só na anonimização, RN-466).
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-chat-varredura-'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});

const jpeg = () => sharp({ create: { width: 800, height: 600, channels: 3, background: '#88aa44' } }).jpeg().toBuffer();
type Linha = { anexo_status: string; anexo_path: string | null; anexo_original_path: string | null };
const linha = async (T: TenantDeTeste, id: string) =>
  (await naSessao(app.db, T.ctx, sql`select anexo_status, anexo_path, anexo_original_path from chat_mensagens where id = ${id}`))[0] as Linha;
const tipos = async (T: TenantDeTeste) => ((await naSessao(app.db, T.ctx, sql`select tipo from stored_files where tenant_id = ${T.tenantId} order by tipo`)) as { tipo: string }[]).map((x) => x.tipo);
const envelhecer = (id: string) => owner.pool.query("update chat_mensagens set criada_em = now() - interval '2 hours' where id = $1", [id]);
const varrer = async (T: TenantDeTeste) => {
  varreduraSo(T);
  return varrerAnexosDoChat({ db: app.db, dataDir, boss: await getBoss() }, new Date());
};
/** Arquivo `chat_*` gravado pelo dono, sem mensagem que aponte para ele, com a idade escolhida. */
async function orfao(T: TenantDeTeste, p: string, tipo: 'chat_anexo' | 'chat_anexo_original', idade: string) {
  const caminho = `${T.tenantId}/${tipo}/${randomUUID()}.jpg`;
  mkdirSync(path.join(dataDir, T.tenantId, tipo), { recursive: true });
  writeFileSync(path.join(dataDir, caminho), Buffer.alloc(64, 1));
  await owner.pool.query(`insert into stored_files (tenant_id, tipo, caminho, bytes, mime, patient_id, created_at) values ($1, $2, $3, 64, 'image/jpeg', $4, now() - $5::interval)`, [T.tenantId, tipo, caminho, p, idade]);
  return caminho;
}

describe('Plano 25 — varrerAnexosDoChat (RN-474)', () => {
  it('presa em `processando` há mais de 1 h, sem job vivo → `falhou` e o original sai; com job na fila ou recente → espera', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    const parada = await anexoDoDono(owner.pool, dataDir, T, c, 'processando');
    await envelhecer(parada.id);
    const comJob = await anexoDoDono(owner.pool, dataDir, T, c, 'processando');
    await envelhecer(comJob.id);
    await (await getBoss()).send('chat-anexo', { tenantId: T.tenantId, mensagemId: comJob.id });
    const recente = await anexoDoDono(owner.pool, dataDir, T, c, 'processando');
    const r = await varrer(T);
    expect(r.falhas).toBe(1);
    expect(await linha(T, parada.id)).toEqual({ anexo_status: 'falhou', anexo_path: null, anexo_original_path: null });
    expect(existsSync(path.join(dataDir, parada.caminhos[0]))).toBe(false);
    expect((await linha(T, comJob.id)).anexo_status).toBe('processando');
    expect((await linha(T, recente.id)).anexo_status).toBe('processando');
  });

  it('presa em `processando` depois de um 42501 no job (a conclusão desfeita) → a varredura a leva a `falhou` e solta o original', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    const r = (await salvarFotoDoPaciente(c.P, { conteudo: await jpeg() }, { db: app.db, dataDir })) as { id: string };
    const fim = await converterAnexo({ tenantId: T.tenantId, mensagemId: r.id }, {
      db: app.db,
      dataDir,
      ultimaTentativa: false,
      aposTravar: async (tx) => {
        await tx.execute(sql`update chat_mensagens set anexo_status = 'falhou' where id = ${r.id}`);
      },
    });
    expect(fim).toBe('ignorado');
    expect((await linha(T, r.id)).anexo_status).toBe('processando');
    // o job da fila (enviado no envio) já não conta como vivo para esta mensagem
    const boss = await getBoss();
    for (const j of await boss.findJobs('chat-anexo', { data: { mensagemId: r.id } })) await boss.cancel('chat-anexo', j.id);
    await envelhecer(r.id);
    expect((await varrer(T)).falhas).toBe(1);
    expect(await linha(T, r.id)).toEqual({ anexo_status: 'falhou', anexo_path: null, anexo_original_path: null });
    expect(await tipos(T)).toEqual([]);
  });

  it('original que sobrou numa mensagem `pronto` (a soltura falhou na última tentativa) e numa `falhou` → só o original sai; o anexo servido fica', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    const pronto = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto_com_original');
    const falhou = await anexoDoDono(owner.pool, dataDir, T, c, 'falhou_com_original');
    const antes = await linha(T, pronto.id);
    // V7: conta as solturas efetivas — duas agora, nenhuma na rodada seguinte
    expect((await varrer(T)).originais).toBe(2);
    expect((await varrer(T)).originais).toBe(0);
    expect(await linha(T, pronto.id)).toEqual({ anexo_status: 'pronto', anexo_path: antes.anexo_path, anexo_original_path: null });
    expect(existsSync(path.join(dataDir, antes.anexo_path!))).toBe(true);
    expect(existsSync(path.join(dataDir, antes.anexo_original_path!))).toBe(false);
    expect(await linha(T, falhou.id)).toEqual({ anexo_status: 'falhou', anexo_path: null, anexo_original_path: null });
    expect(await tipos(T)).toEqual(['chat_anexo']);
  });

  it('arquivo `chat_*` sem mensagem há mais de 1 h → apagado do disco e de stored_files; o recente e o apontado ficam', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    const velhoAnexo = await orfao(T, c.p, 'chat_anexo', '2 hours');
    const velhoOriginal = await orfao(T, c.p, 'chat_anexo_original', '2 hours');
    const novo = await orfao(T, c.p, 'chat_anexo', '5 minutes');
    const apontado = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto');
    await owner.pool.query("update stored_files set created_at = now() - interval '2 hours' where caminho = $1", [apontado.caminhos[0]]);
    const r = await varrer(T);
    expect(r.orfaos).toBe(2);
    for (const x of [velhoAnexo, velhoOriginal]) expect(existsSync(path.join(dataDir, x))).toBe(false);
    for (const x of [novo, apontado.caminhos[0]]) expect(existsSync(path.join(dataDir, x))).toBe(true);
    expect(await tipos(T)).toEqual(['chat_anexo', 'chat_anexo']);
  });
});

describe('Revisão da T8b (revisor-rls): V1 e V2', () => {
  it('V1: só a mensagem `processando` consulta a fila (a `sem_anexo` e a `pronto` velhas, não); job `retry` ou `active` → espera', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    const semAnexo = (await owner.pool.query<{ id: string }>(
      "insert into chat_mensagens (tenant_id, patient_id, autor, autor_user_id, texto, criada_em) values ($1, $2, 'paciente', $3, 'Oi', now() - interval '2 hours') returning id",
      [T.tenantId, c.p, c.u],
    )).rows[0].id;
    const pronto = await anexoDoDono(owner.pool, dataDir, T, c, 'pronto');
    await envelhecer(pronto.id);
    const comRetry = await anexoDoDono(owner.pool, dataDir, T, c, 'processando');
    const comActive = await anexoDoDono(owner.pool, dataDir, T, c, 'processando');
    for (const [m, estado] of [[comRetry, 'retry'], [comActive, 'active']] as const) {
      await envelhecer(m.id);
      const id = await (await getBoss()).send('chat-anexo', { tenantId: T.tenantId, mensagemId: m.id });
      await owner.pool.query('update pgboss.job set state = $2 where id = $1', [id, estado]);
    }
    const boss = await getBoss();
    const findJobs = vi.spyOn(boss, 'findJobs');
    varreduraSo(T);
    const r = await varrerAnexosDoChat({ db: app.db, dataDir, boss }, new Date());
    const consultadas = findJobs.mock.calls.map((x) => (x[1] as { data: { mensagemId: string } }).data.mensagemId).sort();
    findJobs.mockRestore();
    expect(consultadas).toEqual([comRetry.id, comActive.id].sort());
    expect(consultadas).not.toContain(semAnexo);
    expect(consultadas).not.toContain(pronto.id);
    expect(r.falhas).toBe(0);
    for (const m of [comRetry, comActive]) expect((await linha(T, m.id)).anexo_status).toBe('processando');
  });

  it('V2 (CH-D81): job `created` há mais de 1 h sem consumidor (o worker antigo na volta atrás) conta como morto → `falhou`; o `created` recente, não', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    const esquecido = await anexoDoDono(owner.pool, dataDir, T, c, 'processando');
    const naFila = await anexoDoDono(owner.pool, dataDir, T, c, 'processando');
    for (const m of [esquecido, naFila]) await envelhecer(m.id);
    const boss = await getBoss();
    const velho = await boss.send('chat-anexo', { tenantId: T.tenantId, mensagemId: esquecido.id });
    await owner.pool.query("update pgboss.job set created_on = now() - interval '2 hours' where id = $1", [velho]);
    await boss.send('chat-anexo', { tenantId: T.tenantId, mensagemId: naFila.id });
    // o worker de pé há 2 h: teve tempo de consumir o `created` velho (rodada da T9, CH-D81)
    varreduraSo(T);
    expect((await varrerAnexosDoChat({ db: app.db, dataDir, boss, uptimeMs: 2 * 3600_000 }, new Date())).falhas).toBe(1);
    expect((await linha(T, esquecido.id)).anexo_status).toBe('falhou');
    expect((await linha(T, naFila.id)).anexo_status).toBe('processando');
  });

  it('rodada da T9 (CH-D81): com o worker de pé há menos de 1 h (voltou de uma queda longa), o `created` velho ainda é fila → espera', async () => {
    const T = await consultorioDoChat(app.db, owner.pool);
    const c = await pacienteDoChat(app.db, T);
    const naFila = await anexoDoDono(owner.pool, dataDir, T, c, 'processando');
    await envelhecer(naFila.id);
    const boss = await getBoss();
    const velho = await boss.send('chat-anexo', { tenantId: T.tenantId, mensagemId: naFila.id });
    await owner.pool.query("update pgboss.job set created_on = now() - interval '3 hours' where id = $1", [velho]);
    varreduraSo(T);
    expect((await varrerAnexosDoChat({ db: app.db, dataDir, boss, uptimeMs: 10 * 60_000 }, new Date())).falhas).toBe(0);
    expect((await linha(T, naFila.id)).anexo_status).toBe('processando');
  });
});
