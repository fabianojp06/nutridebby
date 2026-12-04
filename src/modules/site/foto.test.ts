import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { makeDb } from '../../../test/db';
import { novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { siteProfissional, storedFiles, tenants } from '@/db/schema';
import { withTenant } from '@/db/tenant';
import { getEnv } from '@/env';
import { logger } from '@/lib/logger';
import { COTA_BYTES, CotaEsgotadaError, resolverCaminho, TipoNaoPermitidoError } from '@/modules/plataforma/armazenamento';
import { FOTO_MAX_BYTES } from './constantes';
import { FotoGrandeError, processarFotoDoSite, removerFotoDoSite, trocarFotoDoSite } from './foto';

/**
 * Plano 28 (US-561, RN-568, regra 9, SP-D65): a foto do site — JPG ou PNG até 10 MB, tipo pelo conteúdo, convertida para
 * JPEG ≤ 800 px sem EXIF; gravada só por `salvarArquivo` (ponteiro no `registrar`, a linha criada e travada no
 * `antesDaReserva`) e apagada só por `apagarArquivo` (ponteiro limpo no `naMesmaTransacao`).
 */
// M1 (revisão de banco da T5): a limpeza da foto anterior pode falhar depois do commit da troca
const falha = vi.hoisted(() => ({ apagar: false }));
vi.mock('@/modules/plataforma/armazenamento', async (orig) => {
  const m = await orig<typeof import('@/modules/plataforma/armazenamento')>();
  return { ...m, apagarArquivo: (...a: Parameters<typeof m.apagarArquivo>) => (falha.apagar ? Promise.reject(new Error('disco')) : m.apagarArquivo(...a)) };
});

const app = makeDb(inject('appDatabaseUrl'));
afterAll(() => app.pool.end());
const deps = { db: app.db };

let grande: Buffer; // JPG de câmera, ~4 MB, 2400 px, com EXIF
let png: Buffer;
beforeAll(async () => {
  const lado = 1800;
  grande = await sharp(randomBytes(lado * lado * 3), { raw: { width: lado, height: lado, channels: 3 } })
    .jpeg({ quality: 100 })
    .withExif({ IFD0: { Copyright: 'Fotógrafa', Artist: 'Teste' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '23/1 32/1 0/1' } })
    .toBuffer();
  png = await sharp({ create: { width: 1200, height: 600, channels: 4, background: { r: 0, g: 128, b: 0, alpha: 0.5 } } }).png().toBuffer();
});
const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2000)]);
/** Caixa ftyp de um HEIC (marca heic), o resto vazio: o tipo pelo conteúdo já recusa. */
const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.from([0, 0, 0, 0]), Buffer.from('mif1heic'), Buffer.alloc(1000)]);

const linha = (T: TenantDeTeste) => withTenant(T.ctx, (tx) => tx.select().from(siteProfissional).where(eq(siteProfissional.tenantId, T.tenantId)), app.db).then((r) => r[0]);
const arquivos = (T: TenantDeTeste) =>
  withTenant(T.ctx, (tx) => tx.select({ tipo: storedFiles.tipo, caminho: storedFiles.caminho, bytes: storedFiles.bytes, patientId: storedFiles.patientId }).from(storedFiles), app.db);
const usoDoTenant = (T: TenantDeTeste) => app.db.select({ b: tenants.armazenamentoBytes }).from(tenants).where(eq(tenants.id, T.tenantId)).then((r) => Number(r[0].b));
const noDisco = (caminho: string) => existsSync(resolverCaminho(getEnv().DATA_DIR, caminho));

describe('foto do site (RN-568, regra 9)', () => {
  it('JPG de 4 MB vira JPEG de até 800 px, sem EXIF; PNG também', async () => {
    expect(grande.length).toBeGreaterThan(3 * 1024 * 1024);
    expect((await sharp(grande).metadata()).exif).toBeDefined(); // controle: a entrada tem EXIF
    const jpeg = await processarFotoDoSite(grande);
    const m = await sharp(jpeg).metadata();
    expect(m.format).toBe('jpeg');
    expect(Math.max(m.width!, m.height!)).toBeLessThanOrEqual(800);
    expect(m.exif).toBeUndefined();
    const dePng = await sharp(await processarFotoDoSite(png)).metadata();
    expect([dePng.format, dePng.width, dePng.height]).toEqual(['jpeg', 800, 400]);
  });

  it('PDF, HEIC e WebP → TipoNaoPermitidoError (a rota mostra a mensagem do iPhone); mais de 10 MB → FotoGrandeError', async () => {
    const webp = await sharp(png).webp().toBuffer();
    for (const b of [pdf, heic, webp, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')]) await expect(processarFotoDoSite(b)).rejects.toBeInstanceOf(TipoNaoPermitidoError);
    const T = await novoTenant(app.db);
    await expect(trocarFotoDoSite(T.ctx, Buffer.alloc(FOTO_MAX_BYTES + 1), deps)).rejects.toBeInstanceOf(FotoGrandeError);
    await expect(trocarFotoDoSite(T.ctx, pdf, deps)).rejects.toBeInstanceOf(TipoNaoPermitidoError);
    expect(await linha(T)).toBeUndefined();
    expect(await arquivos(T)).toEqual([]);
  });

  it('só a sessão nutri (antes de abrir a transação)', async () => {
    const T = await novoTenant(app.db);
    const worker = { tenantId: T.tenantId, role: 'worker' as const };
    const paciente = { tenantId: T.tenantId, role: 'paciente' as const, patientId: randomUUID(), actorUserId: randomUUID() };
    for (const ctx of [worker, paciente]) {
      await expect(trocarFotoDoSite(ctx, png, deps)).rejects.toThrow('site: só a sessão nutri');
      await expect(removerFotoDoSite(ctx, deps)).rejects.toThrow('site: só a sessão nutri');
    }
  });

  it('foto antes do primeiro "Salvar" (SP-D65): cria a linha com os padrões; a troca apaga a anterior; remover limpa o ponteiro e o arquivo', async () => {
    const T = await novoTenant(app.db);
    const primeira = await trocarFotoDoSite(T.ctx, png, deps);
    expect(primeira).toMatch(new RegExp(`^${T.tenantId}/site_foto/.+\\.jpg$`));
    expect(await linha(T)).toMatchObject({ fotoPath: primeira, publicadoEm: null, estilo: 'claro', chamada: null, areasAtuacao: [], opinioesAtivas: false });
    expect(await arquivos(T)).toEqual([{ tipo: 'site_foto', caminho: primeira, bytes: expect.any(Number), patientId: null }]);
    const segunda = await trocarFotoDoSite(T.ctx, grande, deps);
    expect((await linha(T)).fotoPath).toBe(segunda);
    const depois = await arquivos(T);
    expect(depois.map((a) => a.caminho)).toEqual([segunda]);
    expect(await usoDoTenant(T)).toBe(Number(depois[0].bytes));
    expect(noDisco(primeira)).toBe(false);
    expect(noDisco(segunda)).toBe(true);
    expect(await removerFotoDoSite(T.ctx, deps)).toBe(true);
    expect((await linha(T)).fotoPath).toBeNull();
    expect(await arquivos(T)).toEqual([]);
    expect(await usoDoTenant(T)).toBe(0);
    expect(noDisco(segunda)).toBe(false);
    expect(await removerFotoDoSite(T.ctx, deps)).toBe(false);
    // sem linha nenhuma: nada a remover
    const U = await novoTenant(app.db);
    expect(await removerFotoDoSite(U.ctx, deps)).toBe(false);
  });

  it('M1: a falha ao apagar a foto anterior (depois do commit) não desfaz a troca — a foto nova fica e o log leva só o nome do erro e o consultório', async () => {
    const T = await novoTenant(app.db);
    const primeira = await trocarFotoDoSite(T.ctx, png, deps);
    const aviso = vi.spyOn(logger, 'warn').mockImplementation(() => undefined as never);
    falha.apagar = true;
    try {
      const segunda = await trocarFotoDoSite(T.ctx, png, deps);
      expect((await linha(T)).fotoPath).toBe(segunda);
      expect(noDisco(primeira)).toBe(true); // sobra para a varredura de site_foto órfã (backlog)
      expect(aviso).toHaveBeenCalledWith({ tenantId: T.tenantId, erro: 'Error' }, 'foto anterior do site não apagada');
      expect(JSON.stringify(aviso.mock.calls)).not.toContain(primeira);
    } finally {
      falha.apagar = false;
      aviso.mockRestore();
    }
  });

  it('cota esgotada: CotaEsgotadaError, nada gravado (nem a linha nascida no antesDaReserva)', async () => {
    const T = await novoTenant(app.db);
    await app.db.update(tenants).set({ armazenamentoBytes: COTA_BYTES }).where(eq(tenants.id, T.tenantId));
    await expect(trocarFotoDoSite(T.ctx, png, deps)).rejects.toBeInstanceOf(CotaEsgotadaError);
    expect(await linha(T)).toBeUndefined();
    expect(await arquivos(T)).toEqual([]);
  });

  it('dois envios ao mesmo tempo sem linha (SP-D65): um espera o outro, sobra um site_foto só e a cota conta só ele', async () => {
    const T = await novoTenant(app.db);
    const [a, b] = await Promise.all([trocarFotoDoSite(T.ctx, png, deps), trocarFotoDoSite(T.ctx, grande, deps)]);
    expect(a).not.toBe(b);
    const restantes = await arquivos(T);
    expect(restantes).toHaveLength(1);
    expect([a, b]).toContain(restantes[0].caminho);
    expect((await linha(T)).fotoPath).toBe(restantes[0].caminho);
    expect(await usoDoTenant(T)).toBe(Number(restantes[0].bytes));
  });
});
