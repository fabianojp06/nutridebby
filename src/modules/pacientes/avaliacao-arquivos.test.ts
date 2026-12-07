import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inject } from 'vitest';
import { anthropometry, anthropometryFiles, auditLog, patients, storedFiles, tenants } from '@/db/schema';
import { TenantContextError, withTenant } from '@/db/tenant';
import { COTA_BYTES, CotaEsgotadaError, resolverCaminho } from '@/modules/plataforma/armazenamento';
import { makeDb } from '../../../test/db';
import { relatorioPendente, arquivoExiste } from '../../../test/bia';
import { tarefaNoBanco } from '../../../test/ia';
import { ctxPaciente, novoPaciente, novoTenant, type TenantDeTeste } from '../../../test/pacientes';
import { AvaliacaoNaoEncontradaError, entradaDoFormulario, registrarAntropometria } from './antropometria';
import { MSG_ANTROPO } from './antropometria-constantes';
import {
  arquivosDaAvaliacao,
  arquivosPorAvaliacao,
  AvaliacaoArquivoError,
  compararFotos,
  excluirArquivoDaAvaliacao,
  fotosDaAvaliacao,
  apagarLaudosSemDono,
  incluirArquivoDaAvaliacao,
  urlDoAnexo,
} from './avaliacao-arquivos';
import { carregarPacienteParaEscrita, PacienteBloqueadoError } from './base';

// I1 (revisão da T6): o erro de banco dentro da retrava sobe — o teste troca uma chamada por uma falha genérica
vi.mock('./base', async (orig) => {
  const real = await orig<typeof import('./base')>();
  return { ...real, carregarPacienteParaEscrita: vi.fn(real.carregarPacienteParaEscrita) };
});

// Plano 21 (T6, US-338, US-339, RN-347 a RN-350): fotos e anexos da avaliação com o banco e o disco de verdade. Só imagens
// sintéticas geradas pelo sharp (C-338): nenhuma foto de gente.
const app = makeDb(inject('appDatabaseUrl'));
const dataDir = mkdtempSync(path.join(tmpdir(), 'nd-avaliacao-arquivos-'));
const deps = { db: app.db, dataDir };
const now = new Date('2026-11-17T15:00:00Z');
afterAll(async () => {
  rmSync(dataDir, { recursive: true, force: true });
  await app.pool.end();
});

const MB = 1024 * 1024;
const PDF = (n = 1000) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(n)]);
/** PNG de ruído sem compressão (o tamanho é o do conteúdo cru). */
const pngRuidoso = (largura: number, altura: number) =>
  sharp(randomBytes(largura * altura * 3), { raw: { width: largura, height: altura, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
const jpegLiso = (largura = 300, altura = 200) => sharp({ create: { width: largura, height: altura, channels: 3, background: '#88aa44' } }).jpeg().toBuffer();
// a entrada em que o metadado é confiável (C-338): JPEG com EXIF e GPS
const EXIF = {
  IFD0: { Copyright: 'Sintetico', Make: 'CameraDeTeste' },
  IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '23/1 33/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '46/1 38/1 0/1' },
};
const jpegComExif = () => sharp({ create: { width: 320, height: 240, channels: 3, background: '#4466aa' } }).jpeg().withExif(EXIF).toBuffer();
/** HEIC: o cabeçalho com a caixa `ftyp` de marca `heic` (o sharp pré-compilado não codifica HEIC; o `detectarTipo` lê o cabeçalho). */
const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.from([0, 0, 0, 0]), Buffer.from('mif1heic'), Buffer.alloc(200)]);
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(500)]);

async function cenario(T?: TenantDeTeste) {
  const t = T ?? (await novoTenant(app.db));
  const p = await novoPaciente(app.db, t.ctx);
  const nova = async (data = '2026-09-01') =>
    (await registrarAntropometria(t.ctx, t.tenant, p.id, entradaDoFormulario({ data, pesoKg: '70', alturaCm: '170', fase: 'adulto', metodo: 'nenhum' }), { db: app.db, now })).id;
  return { T: t, p, nova };
}
const foto = (T: TenantDeTeste, patientId: string, avaliacaoId: string, posicao: string, conteudo: Buffer | Promise<Buffer>, concordou: unknown = 'on') =>
  Promise.resolve(conteudo).then((c) => incluirArquivoDaAvaliacao(T.ctx, patientId, avaliacaoId, { tipo: 'foto', posicao, concordou, conteudo: c }, deps));
const anexo = (T: TenantDeTeste, patientId: string, avaliacaoId: string, conteudo: Buffer, tipo: 'anexo' | 'laudo_equipamento' = 'anexo') =>
  incluirArquivoDaAvaliacao(T.ctx, patientId, avaliacaoId, { tipo, conteudo }, deps);
const erros = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  if (e instanceof AvaliacaoArquivoError) return e.erros;
  throw e ?? new Error('esperava AvaliacaoArquivoError');
};
const linhas = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.select().from(anthropometryFiles).where(eq(anthropometryFiles.patientId, patientId)), app.db);
const guardados = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.select().from(storedFiles).where(eq(storedFiles.patientId, patientId)), app.db);
const leituras = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.select().from(auditLog).where(and(eq(auditLog.acao, 'ler'), eq(auditLog.entidade, 'antropometria_arquivos'), eq(auditLog.patientId, patientId))), app.db);
const usoDoTenant = async (T: TenantDeTeste) => (await app.db.select({ b: tenants.armazenamentoBytes }).from(tenants).where(eq(tenants.id, T.tenantId)))[0].b;
const arquivosNoDisco = (T: TenantDeTeste) =>
  ['avaliacao_foto', 'avaliacao_anexo', 'avaliacao_laudo'].flatMap((tipo) => {
    const pasta = path.join(dataDir, T.tenantId, tipo);
    return existsSync(pasta) ? readdirSync(pasta) : [];
  });
const bloquear = (T: TenantDeTeste, patientId: string) =>
  withTenant(T.ctx, (tx) => tx.update(patients).set({ status: 'bloqueado', anonimizarApos: '2046-09-30' }).where(eq(patients.id, patientId)), app.db);

describe('incluirArquivoDaAvaliacao (US-338, RN-347, RN-348)', () => {
  it('PNG de 3 MB vira JPEG de no máximo 2.000 px; concordância e autoria pelo banco; a cota conta os bytes convertidos', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    const png = await pngRuidoso(2500, 430);
    expect(png.length).toBeGreaterThan(3 * MB - 1);
    const antes = await usoDoTenant(T);
    const { id } = await foto(T, p.id, av, 'frente', png);
    const [l] = await linhas(T, p.id);
    expect(l).toMatchObject({ id, anthropometryId: av, tipo: 'foto', posicao: 'frente', formato: 'jpg', concordanciaPor: T.nutriId, criadoPor: T.nutriId });
    expect(l.concordanciaEm).toBeInstanceOf(Date);
    const gravado = readFileSync(resolverCaminho(dataDir, l.arquivoPath));
    const meta = await sharp(gravado).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 2000 });
    expect(l.bytes).toBe(gravado.length);
    expect(l.bytes).not.toBe(png.length);
    expect((await usoDoTenant(T)) - antes).toBe(l.bytes);
    const [s] = await guardados(T, p.id);
    expect(s).toMatchObject({ tipo: 'avaliacao_foto', bytes: l.bytes, mime: 'image/jpeg', caminho: l.arquivoPath });
    expect(l.arquivoPath).toMatch(new RegExp(`^${T.tenantId}/avaliacao_foto/[0-9a-f-]{36}\\.jpg$`));
  });

  it('JPEG com EXIF e GPS: a foto e o anexo saem sem metadado; o PNG de anexo continua PNG, regravado (AF-D66); o PDF fica como veio', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    const comExif = await jpegComExif();
    const entrada = await sharp(comExif).metadata();
    expect(entrada.exif, 'controle: a entrada tem EXIF').toBeDefined();
    await foto(T, p.id, av, 'costas', comExif);
    await anexo(T, p.id, av, comExif);
    const png = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.5 } } }).png().toBuffer();
    await anexo(T, p.id, av, png);
    const pdf = PDF(2000);
    await anexo(T, p.id, av, pdf, 'laudo_equipamento');
    const ls = await linhas(T, p.id);
    for (const l of ls.filter((x) => x.formato !== 'pdf')) {
      const meta = await sharp(readFileSync(resolverCaminho(dataDir, l.arquivoPath))).metadata();
      expect(meta.exif, `${l.tipo} ${l.formato}`).toBeUndefined();
      expect(meta.icc, `${l.tipo} ${l.formato}`).toBeUndefined();
    }
    expect(ls.map((l) => [l.tipo, l.formato]).sort()).toEqual([['anexo', 'jpg'], ['anexo', 'png'], ['foto', 'jpg'], ['laudo_equipamento', 'pdf']]);
    const laudo = ls.find((l) => l.tipo === 'laudo_equipamento')!;
    expect(readFileSync(resolverCaminho(dataDir, laudo.arquivoPath)).equals(pdf)).toBe(true);
    expect(ls.filter((l) => l.tipo !== 'foto').every((l) => l.concordanciaEm === null && l.concordanciaPor === null && l.posicao === null)).toBe(true);
  });

  it('sem a concordância (ou sem posição): o texto da spec e nada gravado — nem stored_files, nem arquivo no disco', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    const jpeg = await jpegLiso();
    // sem o campo (o `foto()` do teste põe "on" quando o argumento falta)
    expect(await erros(incluirArquivoDaAvaliacao(T.ctx, p.id, av, { tipo: 'foto', posicao: 'frente', conteudo: jpeg }, deps))).toEqual({ concordou: MSG_ANTROPO.confirmeConcordancia });
    for (const concordou of [null, '', 'off', false, 'true ']) {
      expect(await erros(foto(T, p.id, av, 'frente', jpeg, concordou))).toEqual({ concordou: MSG_ANTROPO.confirmeConcordancia });
    }
    expect(await erros(incluirArquivoDaAvaliacao(T.ctx, p.id, av, { tipo: 'foto', concordou: 'on', conteudo: jpeg }, deps))).toEqual({ posicao: MSG_ANTROPO.escolhaPosicao });
    expect(await erros(foto(T, p.id, av, 'cabeca', jpeg))).toEqual({ posicao: MSG_ANTROPO.escolhaPosicao });
    expect(await linhas(T, p.id)).toEqual([]);
    expect(await guardados(T, p.id)).toEqual([]);
    expect(arquivosNoDisco(T)).toEqual([]);
  });

  it('tipos pelo conteúdo: WEBP e HEIC como foto → "Envie uma foto em JPEG ou PNG."; DOCX como anexo → "Envie o anexo em PDF, JPEG ou PNG."; imagem corrompida → "Não foi possível ler a imagem."', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    const webp = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#ff0000' } }).webp().toBuffer();
    expect(await erros(foto(T, p.id, av, 'frente', webp))).toEqual({ arquivo: MSG_ANTROPO.fotoTipo });
    expect(await erros(foto(T, p.id, av, 'frente', HEIC))).toEqual({ arquivo: MSG_ANTROPO.fotoTipo });
    expect(await erros(foto(T, p.id, av, 'frente', PDF()))).toEqual({ arquivo: MSG_ANTROPO.fotoTipo });
    expect(await erros(foto(T, p.id, av, 'frente', Buffer.alloc(0)))).toEqual({ arquivo: MSG_ANTROPO.fotoTipo });
    expect(await erros(anexo(T, p.id, av, DOCX))).toEqual({ arquivo: MSG_ANTROPO.anexoTipo });
    expect(await erros(anexo(T, p.id, av, webp))).toEqual({ arquivo: MSG_ANTROPO.anexoTipo });
    const corrompido = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 7)]);
    expect(await erros(foto(T, p.id, av, 'frente', corrompido))).toEqual({ arquivo: MSG_ANTROPO.imagemIlegivel });
    expect(await erros(incluirArquivoDaAvaliacao(T.ctx, p.id, av, { tipo: 'outro' as never, conteudo: PDF() }, deps))).toEqual({ geral: MSG_ANTROPO.formulario });
    expect(await linhas(T, p.id)).toEqual([]);
    expect(arquivosNoDisco(T)).toEqual([]);
  });

  it('tetos sob a trava: posição ocupada, 6º anexo, segundo laudo e 7,5 MB + 0,8 MB, com os textos exatos', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    await foto(T, p.id, av, 'frente', jpegLiso());
    expect(await erros(foto(T, p.id, av, 'frente', jpegLiso()))).toEqual({ posicao: MSG_ANTROPO.posicaoOcupada });
    await anexo(T, p.id, av, PDF(), 'laudo_equipamento');
    expect(await erros(anexo(T, p.id, av, PDF(), 'laudo_equipamento'))).toEqual({ arquivo: MSG_ANTROPO.laudoDuplicado });
    for (let i = 0; i < 4; i++) await anexo(T, p.id, av, PDF());
    expect(await erros(anexo(T, p.id, av, PDF()))).toEqual({ arquivo: MSG_ANTROPO.anexosNoMaximo });
    expect((await linhas(T, p.id)).filter((l) => l.tipo !== 'foto')).toHaveLength(5);

    const av2 = await nova('2026-10-01');
    await anexo(T, p.id, av2, PDF(7.5 * MB - 10));
    expect(await erros(anexo(T, p.id, av2, PDF(0.8 * MB)))).toEqual({ arquivo: MSG_ANTROPO.passariaDe8Mb });
    // o que cabe ainda entra (8 MB somados, depois da conversão)
    await anexo(T, p.id, av2, PDF(0.4 * MB));
    expect(await erros(foto(T, p.id, av2, 'livre', pngRuidoso(800, 600)))).toEqual({ arquivo: MSG_ANTROPO.passariaDe8Mb });
    expect(await erros(incluirArquivoDaAvaliacao(T.ctx, p.id, av2, { tipo: 'anexo', conteudo: PDF(15 * MB + 1) }, deps))).toEqual({ arquivo: MSG_ANTROPO.passaDe15Mb });
  });

  it('duas transações pela última vaga ao mesmo tempo: só uma grava, a outra recebe o texto do teto (posição e 5º anexo)', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    for (const pos of ['frente', 'direita', 'esquerda', 'costas']) await foto(T, p.id, av, pos, jpegLiso());
    for (let i = 0; i < 4; i++) await anexo(T, p.id, av, PDF());
    const jpeg = await jpegLiso();

    // segura a avaliação numa terceira transação: as duas inclusões ficam na fila da mesma trava e se sobrepõem de verdade
    let soltar!: () => void;
    let travou!: () => void;
    const travada = new Promise<void>((r) => (travou = r));
    const segura = withTenant(
      T.ctx,
      async (tx) => {
        await tx.select({ id: anthropometry.id }).from(anthropometry).where(eq(anthropometry.id, av)).for('update');
        travou();
        await new Promise<void>((r) => (soltar = r));
      },
      app.db,
    );
    await travada;
    const disputa = [foto(T, p.id, av, 'livre', jpeg), foto(T, p.id, av, 'livre', jpeg), anexo(T, p.id, av, PDF()), anexo(T, p.id, av, PDF())];
    await new Promise((r) => setTimeout(r, 400));
    soltar();
    await segura;
    const r = await Promise.allSettled(disputa);
    const recusas = r.filter((x): x is PromiseRejectedResult => x.status === 'rejected').map((x) => (x.reason instanceof AvaliacaoArquivoError ? x.reason.erros : x.reason));
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(2);
    expect(recusas).toEqual(expect.arrayContaining([{ posicao: MSG_ANTROPO.posicaoOcupada }, { arquivo: MSG_ANTROPO.anexosNoMaximo }]));
    const ls = await linhas(T, p.id);
    expect(ls.filter((l) => l.tipo === 'foto')).toHaveLength(5);
    expect(ls.filter((l) => l.tipo !== 'foto')).toHaveLength(5);
    expect(await guardados(T, p.id)).toHaveLength(10);
    expect(arquivosNoDisco(T)).toHaveLength(10);
  });

  it('cota do consultório (RN-18): esgotada → CotaEsgotadaError e nada gravado', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    await app.db.update(tenants).set({ armazenamentoBytes: COTA_BYTES - 100 }).where(eq(tenants.id, T.tenantId));
    await expect(foto(T, p.id, av, 'frente', jpegLiso())).rejects.toBeInstanceOf(CotaEsgotadaError);
    expect(await linhas(T, p.id)).toEqual([]);
    expect(await guardados(T, p.id)).toEqual([]);
  });

  it('paciente bloqueado → PacienteBloqueadoError; avaliação de outro paciente do consultório → não encontrada; sessão de paciente → erro do assert', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    const outro = await novoPaciente(app.db, T.ctx);
    await expect(foto(T, outro.id, av, 'frente', jpegLiso())).rejects.toBeInstanceOf(AvaliacaoNaoEncontradaError);
    await expect(incluirArquivoDaAvaliacao(ctxPaciente(T.tenantId, p.id), p.id, av, { tipo: 'anexo', conteudo: PDF() }, deps)).rejects.toBeInstanceOf(TenantContextError);
    await bloquear(T, p.id);
    await expect(foto(T, p.id, av, 'frente', jpegLiso())).rejects.toBeInstanceOf(PacienteBloqueadoError);
    expect(await linhas(T, p.id)).toEqual([]);
    expect(await guardados(T, p.id)).toEqual([]);
  });
});

describe('leitura: lista do detalhe, coluna "Fotos", ver, comparar e abrir (RN-349)', () => {
  it('arquivosDaAvaliacao (fotos na ordem das posições, depois laudo e anexos) e arquivosPorAvaliacao (uma consulta) sem auditRead próprio', async () => {
    const { T, p, nova } = await cenario();
    const a1 = await nova('2026-08-01');
    const a2 = await nova('2026-09-01');
    await foto(T, p.id, a1, 'costas', jpegLiso());
    await anexo(T, p.id, a1, PDF());
    await foto(T, p.id, a1, 'frente', jpegLiso());
    await anexo(T, p.id, a1, PDF(), 'laudo_equipamento');
    const lista = await withTenant(T.ctx, (tx) => arquivosDaAvaliacao(tx, p.id, a1), app.db);
    expect(lista.map((a) => [a.tipo, a.posicao, a.formato])).toEqual([
      ['foto', 'frente', 'jpg'],
      ['foto', 'costas', 'jpg'],
      ['laudo_equipamento', null, 'pdf'],
      ['anexo', null, 'pdf'],
    ]);
    expect(Object.keys(lista[0]).sort()).toEqual(['bytes', 'criadoEm', 'formato', 'id', 'posicao', 'tipo']);
    const mapa = await withTenant(T.ctx, (tx) => arquivosPorAvaliacao(tx, p.id), app.db);
    expect(mapa.get(a1)).toEqual({ fotos: 2, anexos: 2 });
    expect(mapa.has(a2)).toBe(false);
    // a avaliação de outro paciente não entra
    const outro = await novoPaciente(app.db, T.ctx);
    expect(await withTenant(T.ctx, (tx) => arquivosDaAvaliacao(tx, outro.id, a1), app.db)).toEqual([]);
    expect(await leituras(T, p.id)).toEqual([]);
  });

  it('fotosDaAvaliacao: URLs de signFileUrl na ordem das posições e um `ler` de antropometria_arquivos; de outro paciente → null e nenhum `ler`', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    await foto(T, p.id, av, 'esquerda', jpegLiso());
    await foto(T, p.id, av, 'frente', jpegLiso());
    await anexo(T, p.id, av, PDF());
    const outro = await novoPaciente(app.db, T.ctx);
    expect(await fotosDaAvaliacao(T.ctx, outro.id, av, app.db)).toBeNull();
    expect(await fotosDaAvaliacao(T.ctx, p.id, 'nao-e-uuid', app.db)).toBeNull();
    expect(await leituras(T, outro.id)).toEqual([]);
    expect(await leituras(T, p.id)).toEqual([]);
    const r = await fotosDaAvaliacao(T.ctx, p.id, av, app.db);
    expect(r).toMatchObject({ data: '2026-09-01', fase: 'adulto' });
    expect(r!.fotos.map((f) => f.posicao)).toEqual(['frente', 'esquerda']);
    for (const f of r!.fotos) expect(f.url).toMatch(/^\/api\/arquivos\?c=[^&]+%2Favaliacao_foto%2F[^&]+\.jpg&e=\d+&s=/);
    expect(await leituras(T, p.id)).toEqual([expect.objectContaining({ entidadeId: av, actorUserId: T.nutriId })]);
    await expect(fotosDaAvaliacao(ctxPaciente(T.tenantId, p.id), p.id, av, app.db)).rejects.toBeInstanceOf(TenantContextError);
  });

  it('compararFotos: padrão = a primeira e a última com foto em "Frente"; mesma avaliação → erro sem foto; id de outro paciente → null sem `ler`', async () => {
    const { T, p, nova } = await cenario();
    const a1 = await nova('2026-06-01');
    const a2 = await nova('2026-07-01');
    const a3 = await nova('2026-08-01');
    const sem = await nova('2026-09-01');
    await foto(T, p.id, a1, 'frente', jpegLiso());
    await foto(T, p.id, a2, 'costas', jpegLiso());
    await foto(T, p.id, a3, 'frente', jpegLiso());
    const outro = await cenario(T);
    const deOutro = await outro.nova();
    await foto(T, outro.p.id, deOutro, 'frente', jpegLiso());

    const r = await compararFotos(T.ctx, p.id, {}, app.db);
    expect(r!.posicao).toBe('frente');
    expect(r!.opcoes.map((o) => o.id)).toEqual([a1, a2, a3]);
    expect(r!.opcoes[0].rotulo).toBe('01/06/2026 · Adulto · Nenhum');
    expect(r!.a).toMatchObject({ data: '2026-06-01', fase: 'adulto', url: expect.stringMatching(/^\/api\/arquivos\?/) });
    expect(r!.b).toMatchObject({ data: '2026-08-01', fase: 'adulto' });
    expect(r!.erro).toBeNull();
    // um `ler` por avaliação mostrada
    expect((await leituras(T, p.id)).map((l) => l.entidadeId).sort()).toEqual([a1, a3].sort());

    const mesma = await compararFotos(T.ctx, p.id, { a: a1, b: a1 }, app.db);
    expect(mesma).toMatchObject({ erro: MSG_ANTROPO.duasDiferentes, a: null, b: null });
    // nenhuma avaliação com foto na posição: nada mostrado, nenhum `ler`
    const vazia = await compararFotos(T.ctx, p.id, { posicao: 'livre' }, app.db);
    expect(vazia).toMatchObject({ posicao: 'livre', a: null, b: null, erro: null });
    // a escolhida sem foto na posição fica vazia; a outra aparece
    expect(await compararFotos(T.ctx, p.id, { a: sem, b: a3 }, app.db)).toMatchObject({ a: null, b: { data: '2026-08-01' } });
    // posição fora da lista volta ao padrão
    expect((await compararFotos(T.ctx, p.id, { posicao: 'cabeca' }, app.db))!.posicao).toBe('frente');
    expect(await leituras(T, p.id)).toHaveLength(5);

    expect(await compararFotos(T.ctx, p.id, { a: deOutro, b: a3 }, app.db)).toBeNull();
    expect(await compararFotos(T.ctx, p.id, { a: a1, b: 'nao-e-uuid' }, app.db)).toBeNull();
    expect(await compararFotos(T.ctx, outro.p.id, { a: a1 }, app.db)).toBeNull();
    expect(await leituras(T, p.id)).toHaveLength(5);
    expect(await leituras(T, outro.p.id)).toEqual([]);
    await expect(compararFotos(ctxPaciente(T.tenantId, p.id), p.id, {}, app.db)).rejects.toBeInstanceOf(TenantContextError);
  });

  it('urlDoAnexo: anexo e laudo com `ler`; foto, arquivo de outra avaliação ou de outro paciente → null sem `ler`', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    const av2 = await nova('2026-10-01');
    const { id: anexoId } = await anexo(T, p.id, av, PDF());
    const { id: fotoId } = await foto(T, p.id, av, 'frente', jpegLiso());
    const outro = await novoPaciente(app.db, T.ctx);
    expect(await urlDoAnexo(T.ctx, outro.id, av, anexoId, app.db)).toBeNull();
    expect(await urlDoAnexo(T.ctx, p.id, av2, anexoId, app.db)).toBeNull();
    expect(await urlDoAnexo(T.ctx, p.id, av, fotoId, app.db)).toBeNull();
    expect(await leituras(T, p.id)).toEqual([]);
    expect(await urlDoAnexo(T.ctx, p.id, av, anexoId, app.db)).toMatch(/^\/api\/arquivos\?c=[^&]+%2Favaliacao_anexo%2F[^&]+\.pdf&/);
    expect(await leituras(T, p.id)).toHaveLength(1);
    await expect(urlDoAnexo(ctxPaciente(T.tenantId, p.id), p.id, av, anexoId, app.db)).rejects.toBeInstanceOf(TenantContextError);
  });
});

describe('excluirArquivoDaAvaliacao (RN-350)', () => {
  it('apaga a linha, o stored_files e o arquivo do disco, e devolve a cota', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    const { id } = await foto(T, p.id, av, 'frente', jpegLiso());
    const [l] = await linhas(T, p.id);
    const antes = await usoDoTenant(T);
    expect(await excluirArquivoDaAvaliacao(T.ctx, p.id, av, id, deps)).toBe(true);
    expect(await linhas(T, p.id)).toEqual([]);
    expect(await guardados(T, p.id)).toEqual([]);
    expect(existsSync(resolverCaminho(dataDir, l.arquivoPath))).toBe(false);
    expect(antes - (await usoDoTenant(T))).toBe(l.bytes);
    expect(await excluirArquivoDaAvaliacao(T.ctx, p.id, av, id, deps)).toBe(false);
  });

  it('paciente bloqueado no meio → PacienteBloqueadoError e nada apagado; avaliação de outro paciente → false; sessão de paciente → erro do assert', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    const { id } = await anexo(T, p.id, av, PDF());
    const [l] = await linhas(T, p.id);
    const outro = await novoPaciente(app.db, T.ctx);
    const avOutro = await registrarAntropometria(T.ctx, T.tenant, outro.id, entradaDoFormulario({ data: '2026-09-01', pesoKg: '60', alturaCm: '160', fase: 'adulto', metodo: 'nenhum' }), { db: app.db, now });
    expect(await excluirArquivoDaAvaliacao(T.ctx, outro.id, av, id, deps)).toBe(false);
    expect(await excluirArquivoDaAvaliacao(T.ctx, p.id, avOutro.id, id, deps)).toBe(false);
    expect(await excluirArquivoDaAvaliacao(T.ctx, p.id, av, 'nao-e-uuid', deps)).toBe(false);
    await expect(excluirArquivoDaAvaliacao(ctxPaciente(T.tenantId, p.id), p.id, av, id, deps)).rejects.toBeInstanceOf(TenantContextError);
    await bloquear(T, p.id);
    await expect(excluirArquivoDaAvaliacao(T.ctx, p.id, av, id, deps)).rejects.toBeInstanceOf(PacienteBloqueadoError);
    expect(await linhas(T, p.id)).toHaveLength(1);
    expect(await guardados(T, p.id)).toHaveLength(1);
    expect(existsSync(resolverCaminho(dataDir, l.arquivoPath))).toBe(true);
  });

  it('erro de banco na retrava do paciente (deadlock, conexão) sobe: não vira `false`, nada apagado (I1)', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    const { id } = await anexo(T, p.id, av, PDF());
    const [l] = await linhas(T, p.id);
    vi.mocked(carregarPacienteParaEscrita).mockRejectedValueOnce(Object.assign(new Error('deadlock detectado'), { code: '40P01' }));
    await expect(excluirArquivoDaAvaliacao(T.ctx, p.id, av, id, deps)).rejects.toThrow('deadlock detectado');
    expect(await linhas(T, p.id)).toHaveLength(1);
    expect(await guardados(T, p.id)).toHaveLength(1);
    expect(existsSync(resolverCaminho(dataDir, l.arquivoPath))).toBe(true);
    // a avaliação de outro paciente continua sendo `false` (sem erro)
    expect(await excluirArquivoDaAvaliacao(T.ctx, (await novoPaciente(app.db, T.ctx)).id, av, id, deps)).toBe(false);
  });
});

describe('Plano 21B (T3): o laudo do equipamento é um `avaliacao_laudo` e a rede apaga o relatório sem dono (RN-667, I-1)', () => {
  const owner = makeDb(inject('ownerDatabaseUrl'));
  afterAll(() => owner.pool.end());
  const worker = (T: TenantDeTeste) => ({ tenantId: T.tenantId, role: 'worker' as const });
  const envelhecer = (caminho: string, dias: number) =>
    owner.pool.query(`update stored_files set created_at = now() - ($2 || ' days')::interval where caminho = $1`, [caminho, String(dias)]);

  it('incluirArquivoDaAvaliacao: o laudo grava `avaliacao_laudo`; a foto e o anexo comum continuam como antes', async () => {
    const { T, p, nova } = await cenario();
    const av = await nova();
    await incluirArquivoDaAvaliacao(T.ctx, p.id, av, { tipo: 'laudo_equipamento', conteudo: PDF() }, deps);
    await incluirArquivoDaAvaliacao(T.ctx, p.id, av, { tipo: 'anexo', conteudo: PDF() }, deps);
    await foto(T, p.id, av, 'frente', await jpegLiso());
    expect((await guardados(T, p.id)).map((g) => g.tipo).sort()).toEqual(['avaliacao_anexo', 'avaliacao_foto', 'avaliacao_laudo']);
  });

  it('apagarLaudosSemDono: apaga o sem dono de bloqueado ou com mais de 7 dias; não toca o que tem dono (tarefa ou avaliação), o recente nem o anexo', async () => {
    const { T, p, nova } = await cenario();
    const semDonoVelho = await relatorioPendente(app.db, T.ctx, p.id, { dataDir, status: 'falhou', extra: { erro: 'x' } });
    // tira o dono: solta o ponteiro pelo dono do banco (como a varredura de 7 dias faria)
    await owner.pool.query('update ia_tarefas set laudo_path = null where id = $1', [semDonoVelho.tarefaId]);
    await envelhecer(semDonoVelho.caminho, 8);
    const recente = await relatorioPendente(app.db, T.ctx, (await novoPaciente(app.db, T.ctx)).id, { dataDir, status: 'falhou', extra: { erro: 'x' } });
    await owner.pool.query('update ia_tarefas set laudo_path = null where id = $1', [recente.tarefaId]);
    const comTarefa = await relatorioPendente(app.db, T.ctx, (await novoPaciente(app.db, T.ctx)).id, { dataDir });
    await envelhecer(comTarefa.caminho, 30);
    const av = await nova();
    await incluirArquivoDaAvaliacao(T.ctx, p.id, av, { tipo: 'laudo_equipamento', conteudo: PDF() }, deps);
    await incluirArquivoDaAvaliacao(T.ctx, p.id, av, { tipo: 'anexo', conteudo: PDF() }, deps);
    for (const g of await guardados(T, p.id)) await envelhecer(g.caminho, 30);
    expect(await apagarLaudosSemDono(worker(T), { db: app.db, dataDir })).toBe(1);
    expect(await arquivoExiste(app.db, T.ctx, semDonoVelho.caminho)).toBe(false);
    expect(existsSync(resolverCaminho(dataDir, semDonoVelho.caminho))).toBe(false);
    expect(await arquivoExiste(app.db, T.ctx, recente.caminho)).toBe(true);
    expect(await arquivoExiste(app.db, T.ctx, comTarefa.caminho)).toBe(true);
    expect((await guardados(T, p.id)).map((g) => g.tipo).sort()).toEqual(['avaliacao_anexo', 'avaliacao_laudo']);
  });

  it('o sem dono de titular bloqueado sai já (mesmo recente)', async () => {
    const { T, p } = await cenario();
    const r = await relatorioPendente(app.db, T.ctx, p.id, { dataDir, status: 'falhou', extra: { erro: 'x' } });
    await owner.pool.query('update ia_tarefas set laudo_path = null where id = $1', [r.tarefaId]);
    await bloquear(T, p.id);
    expect(await apagarLaudosSemDono(worker(T), { db: app.db, dataDir })).toBe(1);
    expect(await arquivoExiste(app.db, T.ctx, r.caminho)).toBe(false);
  });

  it('um dono que aparece entre a seleção e a transação → nada apagado (a conferência é refeita com o paciente travado)', async () => {
    const { T, p } = await cenario();
    const r = await relatorioPendente(app.db, T.ctx, p.id, { dataDir, status: 'falhou', extra: { erro: 'x' } });
    await owner.pool.query('update ia_tarefas set laudo_path = null where id = $1', [r.tarefaId]);
    await envelhecer(r.caminho, 8);
    // o dono (uma tarefa nova com o mesmo relatório, como o "Tentar de novo") aparece depois da seleção
    const apareceu = async () => {
      await tarefaNoBanco(app.db, T.ctx, p.id, null, { tipo: 'leitura_bioimpedancia', status: 'na_fila', laudoPath: r.caminho } as never);
    };
    expect(await apagarLaudosSemDono(worker(T), { db: app.db, dataDir, depoisDaLista: apareceu })).toBe(0);
    expect(await arquivoExiste(app.db, T.ctx, r.caminho)).toBe(true);
  });

  it('só o contexto worker', async () => {
    const { T } = await cenario();
    await expect(apagarLaudosSemDono(T.ctx, { db: app.db, dataDir })).rejects.toThrow(/worker/);
  });
});
