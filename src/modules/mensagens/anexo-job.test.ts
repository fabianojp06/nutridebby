import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { closeDb } from '@/db/client';
import { stopBoss } from '@/jobs/boss';
import { COTA_BYTES, resolverCaminho } from '@/modules/plataforma/armazenamento';
import { makeDb } from '../../../test/db';
import { bloqueadoVencido, consultorioDoChat, naSessao, pacienteDoChat, type PacienteDoChat } from '../../../test/mensagens';
import type { TenantDeTeste } from '../../../test/pacientes';
import { converterAnexo } from './anexo-job';
import { caminhoDoAnexo, salvarAnexoDaNutri } from './anexos';
import { apagarConversaDoTitular } from './lgpd';

/**
 * Plano 25, T8a (RN-447, RN-454, RN-466, RN-470; CH-D7, CH-D59, CH-D60): o job `chat-anexo` — a imagem anexada vira JPEG sem
 * metadados (lado maior até 1.600 px) e o original sai por apagarArquivo + app_chat_soltar_anexo. Ordem de travas: paciente
 * (FOR SHARE) → mensagem (FOR UPDATE) → tenant (cota), no antesDaReserva; desiste se a mensagem já não está em processamento.
 */
const app = makeDb(inject('appDatabaseUrl'));
const owner = makeDb(inject('ownerDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-chat-anexo-job-'));
afterAll(async () => {
  await stopBoss();
  await closeDb();
  await app.pool.end();
  await owner.pool.end();
  rmSync(dataDir, { recursive: true, force: true });
});

const deps = { db: app.db, dataDir, ultimaTentativa: false };
/** JPEG 3000 × 2000 com EXIF e GPS — o resultado não pode levar nada disso. */
const jpegComGps = () =>
  sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#88aa44' } })
    .withExif({ IFD0: { Copyright: 'marca-exif-gps' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '23/1 33/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '46/1 38/1 0/1' } })
    .jpeg()
    .toBuffer();
/** Passa pelo detectarTipo como HEIC (caixa ftyp) — o conteúdo de verdade vem do `abrirHeic` simulado. */
const HEIC_FALSO = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.from([0, 0, 0, 0]), Buffer.from('mif1heic'), Buffer.alloc(64)]);

type Linha = { anexo_status: string; anexo_path: string | null; anexo_original_path: string | null };
const linha = async (T: TenantDeTeste, id: string) =>
  (await naSessao(app.db, T.ctx, sql`select anexo_status, anexo_path, anexo_original_path from chat_mensagens where id = ${id}`))[0] as Linha;
const arquivos = async (T: TenantDeTeste, c: PacienteDoChat) =>
  (await naSessao(app.db, T.ctx, sql`select tipo, caminho from stored_files where patient_id = ${c.p} order by tipo`)) as { tipo: string; caminho: string }[];
const noDisco = (T: TenantDeTeste, tipo: 'chat_anexo' | 'chat_anexo_original') => {
  const pasta = path.join(dataDir, T.tenantId, tipo);
  return existsSync(pasta) ? readdirSync(pasta) : [];
};
const usado = async (T: TenantDeTeste) => (await owner.pool.query<{ b: string }>('select armazenamento_bytes::text as b from tenants where id = $1', [T.tenantId])).rows[0].b;

async function imagem(foto: Buffer, nome = 'foto.jpg') {
  const T = await consultorioDoChat(app.db, owner.pool);
  const c = await pacienteDoChat(app.db, T);
  const r = await salvarAnexoDaNutri(T.ctx, c.p, { conteudo: foto, nome }, { db: app.db, dataDir });
  if ('erro' in r) throw new Error(r.erro);
  const original = (await linha(T, r.id)).anexo_original_path!;
  return { T, c, id: r.id, original, dados: { tenantId: T.tenantId, mensagemId: r.id } };
}

describe('Plano 25 — converterAnexo (job `chat-anexo`, RN-454)', () => {
  it('JPEG com EXIF/GPS → JPEG ≤ 1.600 px sem EXIF, `pronto` com o chat_anexo do paciente; o original sai do disco, do stored_files e da cota; agora servido', async () => {
    const r = await imagem(await jpegComGps());
    const antes = Number(await usado(r.T));
    expect(await converterAnexo(r.dados, deps)).toBe('pronto');
    const m = await linha(r.T, r.id);
    expect(m).toMatchObject({ anexo_status: 'pronto', anexo_original_path: null });
    expect(m.anexo_path).toMatch(new RegExp(`^${r.T.tenantId}/chat_anexo/[0-9a-f-]{36}\\.jpg$`));
    const jpeg = await sharp(resolverCaminho(dataDir, m.anexo_path!)).metadata();
    expect([jpeg.format, Math.max(jpeg.width!, jpeg.height!)]).toEqual(['jpeg', 1600]);
    expect(jpeg.exif).toBeUndefined();
    expect(existsSync(resolverCaminho(dataDir, r.original))).toBe(false);
    expect(await arquivos(r.T, r.c)).toEqual([{ tipo: 'chat_anexo', caminho: m.anexo_path }]);
    expect(Number(await usado(r.T))).toBeLessThan(antes);
    expect(await caminhoDoAnexo(r.T.ctx, { patientId: r.c.p, mensagemId: r.id }, app.db)).toBe(m.anexo_path);
    // idempotente: o job repetido não faz nada
    expect(await converterAnexo(r.dados, deps)).toBe('ignorado');
  });

  it('HEIC (decodificador simulado): convertido do mesmo jeito, só os pixels — sem metadados — e o lado maior em 1.600 px', async () => {
    const r = await imagem(HEIC_FALSO, 'IMG_0001.HEIC');
    const { data, info } = await sharp({ create: { width: 2400, height: 1800, channels: 4, background: '#123456' } }).raw().toBuffer({ resolveWithObject: true });
    let liberou = false;
    const abrirHeic = async () => ({
      width: info.width,
      height: info.height,
      decode: async () => ({ data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) }),
      liberar: () => {
        liberou = true;
      },
    });
    expect(await converterAnexo(r.dados, { ...deps, abrirHeic })).toBe('pronto');
    const m = await linha(r.T, r.id);
    const jpeg = await sharp(resolverCaminho(dataDir, m.anexo_path!)).metadata();
    expect([jpeg.format, jpeg.width, jpeg.height, jpeg.exif]).toEqual(['jpeg', 1600, 1200, undefined]);
    expect(liberou).toBe(true);
    expect(noDisco(r.T, 'chat_anexo_original')).toEqual([]);
  });

  it('imagem que não decodifica (ou acima de 40 MP) → `falhou` na hora e o original sai; nunca servida', async () => {
    const r = await imagem(HEIC_FALSO);
    const abrirHeic = async () => ({ width: 20_000, height: 20_000, decode: async () => ({ data: new Uint8ClampedArray(0) }) });
    expect(await converterAnexo(r.dados, { ...deps, abrirHeic })).toBe('falhou');
    expect(await linha(r.T, r.id)).toEqual({ anexo_status: 'falhou', anexo_path: null, anexo_original_path: null });
    expect(await arquivos(r.T, r.c)).toEqual([]);
    expect(noDisco(r.T, 'chat_anexo_original')).toEqual([]);
    expect(await caminhoDoAnexo(r.T.ctx, { patientId: r.c.p, mensagemId: r.id }, app.db)).toBeNull();
  });

  it('cota esgotada até pela diferença → `falhou` e o original sai; erro de disco antes da última tentativa → relança (o pg-boss tenta de novo), na última → `falhou`', async () => {
    const r = await imagem(await jpegComGps());
    await owner.pool.query('update tenants set armazenamento_bytes = $1 where id = $2', [COTA_BYTES * 2, r.T.tenantId]);
    expect(await converterAnexo(r.dados, deps)).toBe('falhou');
    expect(await linha(r.T, r.id)).toEqual({ anexo_status: 'falhou', anexo_path: null, anexo_original_path: null });

    const s = await imagem(await jpegComGps());
    rmSync(resolverCaminho(dataDir, s.original)); // o original sumiu do disco (ENOENT)
    await expect(converterAnexo(s.dados, deps)).rejects.toThrow();
    expect((await linha(s.T, s.id)).anexo_status).toBe('processando');
    expect(await converterAnexo(s.dados, { ...deps, ultimaTentativa: true })).toBe('falhou');
    expect(await linha(s.T, s.id)).toEqual({ anexo_status: 'falhou', anexo_path: null, anexo_original_path: null });
  });

  it('a mensagem foi a `falhou` (anonimização) durante a conversão → o job desiste no antesDaReserva: sem JPEG no disco nem em stored_files', async () => {
    const r = await imagem(await jpegComGps());
    const fim = await converterAnexo(r.dados, {
      ...deps,
      // entre a conversão e a gravação, a anonimização leva a mensagem a `falhou` (RN-466, passo 1)
      aposConverter: async () => {
        await owner.pool.query("update chat_mensagens set anexo_status = 'falhou' where id = $1", [r.id]);
      },
    });
    expect(fim).toBe('ignorado');
    expect(noDisco(r.T, 'chat_anexo')).toEqual([]);
    expect((await arquivos(r.T, r.c)).map((a) => a.tipo)).toEqual(['chat_anexo_original']); // o original fica para a anonimização
    expect(await linha(r.T, r.id)).toMatchObject({ anexo_status: 'falhou', anexo_path: null });
  });

  it('o gatilho recusa a conclusão (a mensagem já não está em processamento na hora do UPDATE) → a transação desfaz: sem JPEG no disco nem em stored_files, sem nova tentativa', async () => {
    const r = await imagem(await jpegComGps());
    const usadoAntes = await usado(r.T);
    const fim = await converterAnexo(r.dados, {
      ...deps,
      // dentro da transação do salvarArquivo (com a mensagem travada): a mensagem vai a `falhou` antes do `registrar`, e o
      // UPDATE falhou → pronto do job cai no 42501 de chat_mensagens_regras ("transição do anexo inválida")
      aposTravar: async (tx) => {
        await tx.execute(sql`update chat_mensagens set anexo_status = 'falhou' where id = ${r.id}`);
      },
    });
    expect(fim).toBe('ignorado');
    expect(noDisco(r.T, 'chat_anexo')).toEqual([]);
    expect((await arquivos(r.T, r.c)).map((a) => a.tipo)).toEqual(['chat_anexo_original']);
    expect(await linha(r.T, r.id)).toMatchObject({ anexo_status: 'processando', anexo_path: null }); // tudo desfeito
    expect(await usado(r.T)).toBe(usadoAntes);
  });

  it('`pronto` que ainda aponta para o original (o job caiu entre as duas transações, CH-D59) → só solta e apaga o original', async () => {
    const r = await imagem(await jpegComGps());
    expect(await converterAnexo(r.dados, { ...deps, naoSoltarOriginal: true })).toBe('pronto');
    expect(await linha(r.T, r.id)).toMatchObject({ anexo_status: 'pronto', anexo_original_path: r.original });
    // V7: devolve `original` (só soltou o original que sobrou); repetido, nada a soltar
    expect(await converterAnexo(r.dados, deps)).toBe('original');
    expect(await linha(r.T, r.id)).toMatchObject({ anexo_status: 'pronto', anexo_original_path: null });
    expect(existsSync(resolverCaminho(dataDir, r.original))).toBe(false);
    expect((await arquivos(r.T, r.c)).map((a) => a.tipo)).toEqual(['chat_anexo']);
    expect(await converterAnexo(r.dados, deps)).toBe('ignorado');
  });

  it('mensagem que não existe (ou de outro consultório) → nada', async () => {
    const r = await imagem(await jpegComGps());
    const outro = await consultorioDoChat(app.db, owner.pool);
    expect(await converterAnexo({ tenantId: outro.tenantId, mensagemId: r.id }, deps)).toBe('ignorado');
    expect((await linha(r.T, r.id)).anexo_status).toBe('processando');
  });
});

describe('Rodada da T8a (revisor-rls): R3 e R5', () => {
  it('R3: job × anonimização de verdade — com o job parado no antesDaReserva, apagarConversaDoTitular espera o FOR SHARE do paciente (não a mensagem); depois os dois terminam, sem 40P01, e nada sobra', async () => {
    const r = await imagem(await jpegComGps());
    await bloqueadoVencido(owner.pool, r.c.p);
    let anonimizacao!: Promise<void>;
    let presaEm = '';
    const fim = await converterAnexo(r.dados, {
      ...deps,
      aposTravar: async (tx) => {
        const [{ pid }] = (await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)).rows;
        anonimizacao = apagarConversaDoTitular({ tenantId: r.T.tenantId, role: 'worker' }, r.c.p, { db: app.db, dataDir });
        for (let i = 0; i < 500 && !presaEm; i++) {
          const q = await owner.pool.query<{ query: string }>('select query from pg_stat_activity where $1 = any(pg_blocking_pids(pid))', [pid]);
          if (q.rowCount) presaEm = q.rows[0].query;
          else await new Promise((ok) => setTimeout(ok, 10));
        }
      },
    });
    await anonimizacao;
    // a anonimização ficou presa na trava do PACIENTE (o FOR SHARE do job), não na da mensagem
    expect(presaEm).toMatch(/from patients p/);
    expect(fim).toBe('pronto');
    const sobra = await owner.pool.query("select count(*)::int as n from stored_files where patient_id = $1 and tipo like 'chat_%'", [r.c.p]);
    expect(sobra.rows[0].n).toBe(0);
    expect((await owner.pool.query('select count(*)::int as n from chat_mensagens where patient_id = $1', [r.c.p])).rows[0].n).toBe(0);
  });

  it('R5: `descartar` devolve o estado lido sob a trava — a mensagem ficou `pronto` entre a leitura e a soltura → "pronto", não "falhou"', async () => {
    const r = await imagem(await jpegComGps());
    const fim = await converterAnexo(r.dados, {
      ...deps,
      ultimaTentativa: true,
      descartar: true,
      aposLer: async () => {
        // o job concluiu no meio (o dono grava sem gatilho): um chat_anexo do paciente e `pronto`, com o original ainda preso
        const caminho = `${r.T.tenantId}/chat_anexo/${crypto.randomUUID()}.jpg`;
        await owner.pool.query("insert into stored_files (tenant_id, tipo, caminho, bytes, mime, patient_id) values ($1, 'chat_anexo', $2, 10, 'image/jpeg', $3)", [r.T.tenantId, caminho, r.c.p]);
        await owner.pool.query("update chat_mensagens set anexo_status = 'pronto', anexo_path = $2 where id = $1", [r.id, caminho]);
      },
    });
    expect(fim).toBe('pronto');
    expect(await linha(r.T, r.id)).toMatchObject({ anexo_status: 'pronto', anexo_original_path: null });
  });
});
